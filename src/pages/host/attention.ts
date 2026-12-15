// What needs attention on a host: the rows of the band under the header (spec section 4).
import type { Alert, ProbeResult } from '../../data/model';
import { inMaintenance, type HostInput } from './production';

export const ALERT_ROWS = 3;

export type AttentionRow =
  | { kind: 'stale'; pack: 'supervision' | 'operation' | 'slurm'; since: number | null }
  | { kind: 'latched'; checks: ProbeResult[]; at: number | null; output: string | null }
  | { kind: 'failing'; checks: ProbeResult[]; output: string }
  | { kind: 'drained'; by: string | null; reason: string; at: number | null }
  | { kind: 'down'; reason: string; at: number | null }
  | { kind: 'maintenance'; since: number; by: string; reason: string }
  | { kind: 'bmc' }
  | { kind: 'alert'; alert: Alert }
  | { kind: 'moreAlerts'; count: number };

export type RowAction = 'ack' | 'maintStop' | 'resume' | 'alertmanager' | 'alerts';

/** Slurm stores a drain reason as `[<user>] <reason>`; one with no brackets has no author. */
export function slurmReasonParts(reason: string): { by: string | null } {
  return { by: /^\[([^\]]+)\]/.exec(reason)?.[1] ?? null };
}

const SEVERITY = { critical: 0, warning: 1, info: 2 } as const;

export function attentionRows({ detail, alerts, events, sources }: HostInput): AttentionRow[] {
  const { host, supervision } = detail;
  const rows: AttentionRow[] = [];
  // A pack that answers has `unknown` for a stale host; one that never answered has no summary,
  // so no key on the host and a tile with asOf 0. A host with no Slurm summary is not a node.
  const stale = (pack: 'supervision' | 'operation' | 'slurm') =>
    host.packs[pack] === 'unknown' || (pack === 'operation' && sources.operation.asOf === 0);

  // A stale pack's row replaces every row that pack would give.
  if (stale('supervision')) {
    rows.push({ kind: 'stale', pack: 'supervision', since: supervision.lastProbe });
  }
  if (stale('operation')) {
    rows.push({ kind: 'stale', pack: 'operation', since: sources.operation.asOf || null });
  }
  if (host.slurm !== null && stale('slurm')) {
    rows.push({ kind: 'stale', pack: 'slurm', since: sources.slurm.asOf || null });
  }

  if (!stale('supervision')) {
    const checks = supervision.probes.filter((p) => p.ok === false);
    const output = checks[0]?.output ?? null;
    if (host.latched) {
      const errors = events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
      const at = errors.length === 0 ? null : Math.max(...errors.map((e) => e.ts));
      rows.push({ kind: 'latched', checks, at, output });
    } else if (inMaintenance(host) && supervision.maintenance !== null && output !== null) {
      rows.push({ kind: 'failing', checks, output });
    }
  }

  if (host.slurm !== null && !stale('slurm')) {
    if (host.slurm === 'drain') {
      rows.push({
        kind: 'drained',
        by: slurmReasonParts(host.slurmReason).by,
        reason: host.slurmReason,
        at: host.slurmReasonAt,
      });
    } else if (host.slurm === 'down') {
      rows.push({ kind: 'down', reason: host.slurmReason, at: host.slurmReasonAt });
    }
  }

  if (!stale('supervision') && inMaintenance(host) && supervision.maintenance !== null) {
    rows.push({ kind: 'maintenance', ...supervision.maintenance });
  }

  if (!stale('operation') && host.power === 'bmc') rows.push({ kind: 'bmc' });

  const firing = alerts
    .filter((a) => a.state === 'firing')
    .sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity] || b.since - a.since);
  for (const alert of firing.slice(0, ALERT_ROWS)) rows.push({ kind: 'alert', alert });
  if (firing.length > ALERT_ROWS) rows.push({ kind: 'moreAlerts', count: firing.length - ALERT_ROWS });
  return rows;
}

export function rowAction(row: AttentionRow): RowAction | null {
  switch (row.kind) {
    case 'latched':
      return 'ack';
    case 'drained':
    case 'down':
      return 'resume';
    case 'maintenance':
      return 'maintStop';
    case 'alert':
      return 'alertmanager';
    case 'moreAlerts':
      return 'alerts';
    default:
      return null;
  }
}

/** The rows `toHandle` counts. */
export function counted(row: AttentionRow): boolean {
  return (
    row.kind === 'latched' ||
    row.kind === 'drained' ||
    row.kind === 'down' ||
    row.kind === 'maintenance'
  );
}

export function rowId(row: AttentionRow): string {
  switch (row.kind) {
    case 'stale':
      return `stale:${row.pack}`;
    case 'alert':
      return `alert:${row.alert.fp}`;
    default:
      return row.kind;
  }
}

/**
 * Where the focus goes when the row `gone` leaves: the row that took its place, else the one
 * before it, else null (the page's `h1`).
 */
export function focusAfterRowGone(before: string[], gone: string, now: string[]): string | null {
  const i = before.indexOf(gone);
  if (i === -1) return null;
  const still = (id: string) => now.includes(id);
  return (
    before.slice(i + 1).find(still) ?? before.slice(0, i).reverse().find(still) ?? null
  );
}

