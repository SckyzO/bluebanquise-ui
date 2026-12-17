// What needs attention on a host: the rows of the band under the header (spec section 4).
import type { Alert, ProbeResult } from '../../data/model';
import {
  dataAt,
  inMaintenance,
  isStale,
  latchedAt,
  noFreshData,
  slurmReasonParts,
  type HostInput,
  type Pack,
} from './production';

export const ALERT_ROWS = 3;

export type AttentionRow =
  | { kind: 'stale'; pack: Pack; since: number | null }
  | { kind: 'latched'; checks: ProbeResult[]; at: number | null; output: string | null }
  | { kind: 'failing'; checks: ProbeResult[]; output: string }
  | { kind: 'drained'; by: string | null; reason: string; at: number | null }
  | { kind: 'down'; reason: string; at: number | null }
  | { kind: 'maintenance'; since: number; by: string; reason: string }
  | { kind: 'bmc' }
  | { kind: 'alert'; alert: Alert }
  | { kind: 'moreAlerts'; count: number };

export type RowAction = 'ack' | 'maintStop' | 'resume' | 'alertmanager' | 'alerts';

export const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

/** How long an alert has fired: "3 h", "12 min". */
export function firingFor(since: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

export function attentionRows(input: HostInput): AttentionRow[] {
  const { detail, alerts, events } = input;
  const { host, supervision } = detail;
  const rows: AttentionRow[] = [];
  const stale = (pack: Pack) => isStale(input, pack);

  // A stale pack's row replaces every row that pack would give.
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    if (stale(pack)) rows.push({ kind: 'stale', pack, since: dataAt(input, pack) });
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

/** The checks by label and id: "Kernel errors (dmesg), BMC (ipmi)". */
const checksText = (checks: ProbeResult[]): string =>
  checks.map((c) => `${c.label} (${c.id})`).join(', ');

/**
 * The title of a row as one line of text, the prefill of a reason on the host page (spec §7): the
 * band's title, less its relative times ("15 min ago", "firing for 3 h"), which a reason kept in
 * the journal would outlive. Its absolute times stay, in `when`'s words.
 */
export function attentionText(row: AttentionRow, when: (t: number) => string): string {
  switch (row.kind) {
    case 'stale':
      return noFreshData(row.pack, row.since, when, 'title');
    case 'latched': {
      const failed = row.checks.length > 0;
      const what = failed ? `${checksText(row.checks)} failed` : 'error latched';
      return row.at === null
        ? `Supervision: ${what}${failed ? ', latched' : ''}, not acknowledged`
        : `Supervision: ${what}`;
    }
    case 'failing':
      return `Supervision: ${checksText(row.checks)} fails under maintenance`;
    case 'drained':
      return `Slurm: drained${row.by === null ? '' : ` by ${row.by}`}`;
    case 'down':
      return row.at === null ? 'Slurm: down' : `Slurm: down since ${when(row.at)}`;
    case 'maintenance':
      return `Supervision: in maintenance since ${when(row.since)} by ${row.by}`;
    case 'bmc':
      return 'Operation: the BMC does not answer';
    case 'alert':
      return `Alert ${row.alert.name}`;
    case 'moreAlerts':
      return `${row.count} more firing ${row.count === 1 ? 'alert' : 'alerts'}`;
  }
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

