// What needs attention on a host: the rows of the band under the header (spec section 4).
import type { Alert, ClusterEvent, ProbeResult } from '../../data/model';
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
export function slurmReasonParts(reason: string): { by: string | null; reason: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/s.exec(reason);
  return match === null ? { by: null, reason } : { by: match[1]!, reason: match[2]! };
}

export const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** How long an alert has fired: "3 h", "12 min". */
export function firingFor(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/**
 * A pack says nothing fresh of the host: it answers `unknown` for it, or it never answered, and
 * has no summary, so no key on the host and a tile with asOf 0.
 */
export function isStale(
  { detail, sources }: Pick<HostInput, 'detail' | 'sources'>,
  pack: 'supervision' | 'operation' | 'slurm'
): boolean {
  return detail.host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
}

/** When the host's latched error was written: its newest Supervision error, null when none is left. */
export function latchedAt(events: ClusterEvent[]): number | null {
  const errors = events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
  return errors.length === 0 ? null : Math.max(...errors.map((e) => e.ts));
}

export function attentionRows(input: HostInput): AttentionRow[] {
  const { detail, alerts, events, sources } = input;
  const { host, supervision } = detail;
  const rows: AttentionRow[] = [];
  const stale = (pack: 'supervision' | 'operation' | 'slurm') => isStale(input, pack);

  // A stale pack's row replaces every row that pack would give.
  if (stale('supervision')) {
    rows.push({ kind: 'stale', pack: 'supervision', since: supervision.lastProbe });
  }
  if (stale('operation')) {
    rows.push({ kind: 'stale', pack: 'operation', since: sources.operation.asOf || null });
  }
  if (stale('slurm')) {
    rows.push({ kind: 'stale', pack: 'slurm', since: sources.slurm.asOf || null });
  }

  if (!stale('supervision')) {
    const checks = supervision.probes.filter((p) => p.ok === false);
    const output = checks[0]?.output ?? null;
    if (host.latched) {
      rows.push({ kind: 'latched', checks, at: latchedAt(events), output });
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
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.since - a.since);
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

