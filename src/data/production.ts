// A node's production state, from what its packs say, and the one rule for a pack that says
// nothing fresh of it; and when the host left production. The host page reads them for its steps
// back, the actions for what they record.
import type { Alert, ClusterEvent, Host, HostDetail, Snapshot } from './model';

/** What the host page reads about one host: its own alerts and events only. */
export interface HostInput {
  detail: HostDetail;
  alerts: Alert[];
  events: ClusterEvent[];
  sources: Snapshot['sources'];
}

/**
 * What the production rules read of a host: its summary, and the time of each pack's data. Narrow
 * on purpose, so a page that holds a `Host` and no detail (Now) can ask them too.
 */
export type ProductionInput = { detail: Pick<HostDetail, 'host'>; sources: Snapshot['sources'] };

export type Pack = 'supervision' | 'operation' | 'slurm';

export type Production =
  | { state: 'in' }
  | { state: 'out'; toHandle: number }
  | { state: 'unknown'; pack: 'supervision' | 'slurm' };

/**
 * A pack says nothing fresh of the host: it answers `unknown` for it (its data is older than three
 * refresh periods), or it never answered and has no summary, so no key on the host and a tile with
 * asOf 0. A Slurm that never answered is stale on every host: nothing tells its nodes apart.
 */
export function isStale({ detail, sources }: ProductionInput, pack: Pack): boolean {
  return detail.host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
}

/** When the host's latched error was written: its newest Supervision error, null when none is left. */
export function latchedAt(events: ClusterEvent[]): number | null {
  const errors = events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
  return errors.length === 0 ? null : Math.max(...errors.map((e) => e.ts));
}

/** Slurm holds the node out: draining, or down. */
export function slurmOut(host: Host): boolean {
  return host.slurm === 'drain' || host.slurm === 'down';
}

/** Slurm stores a drain reason as `[<user>] <reason>`; one with no brackets has no author. */
export function slurmReasonParts(reason: string): { by: string | null; reason: string } {
  const match = /^\[([^\]]+)\]\s*(.*)$/s.exec(reason);
  return match === null ? { by: null, reason } : { by: match[1]!, reason: match[2]! };
}

/** Supervision says maintenance: the one test of it, for the pill's count and the band's row. */
export function inMaintenance(host: Host): boolean {
  return host.packs.supervision === 'maintenance';
}

/**
 * The states that have an item in the Actions menu: a latched error, a Slurm drain or down, a
 * maintenance. A pack with no fresh data counts nothing: its state is unknown.
 */
export function toHandle(input: ProductionInput): number {
  const { host } = input.detail;
  let n = 0;
  if (!isStale(input, 'supervision')) {
    if (host.latched) n++;
    if (inMaintenance(host)) n++;
  }
  if (!isStale(input, 'slurm') && slurmOut(host)) n++;
  return n;
}

/** Operation is not part of it: a host powered off fails its SSH check, so Supervision says it. */
export function productionOf(input: ProductionInput): Production {
  const { packs } = input.detail.host;
  const out = (pack: 'supervision' | 'slurm') =>
    !isStale(input, pack) && (packs[pack] === 'maintenance' || packs[pack] === 'error');
  if (out('supervision') || out('slurm')) return { state: 'out', toHandle: toHandle(input) };
  // Supervision vouches for every host: stale, or silent on this one, the state is unknown.
  if (isStale(input, 'supervision') || packs.supervision !== 'ok') {
    return { state: 'unknown', pack: 'supervision' };
  }
  // A host that fresh Slurm data does not list is not a Slurm node.
  if (isStale(input, 'slurm')) return { state: 'unknown', pack: 'slurm' };
  return { state: 'in' };
}

/**
 * When the host left production: the earliest of the maintenance's `since`, `slurmReasonAt` of a
 * drain or a down, and the newest Supervision `Error` event while the host is out of production,
 * acknowledged or not: acknowledging must not move the start. A new error later moves it forward.
 * A pack with no fresh data says nothing. null when none is known.
 */
export function leftProductionAt(input: HostInput): number | null {
  const { host, supervision } = input.detail;
  const marks: number[] = [];
  if (!isStale(input, 'supervision')) {
    if (inMaintenance(host) && supervision.maintenance !== null) {
      marks.push(supervision.maintenance.since);
    }
    const errorAt = productionOf(input).state === 'out' ? latchedAt(input.events) : null;
    if (errorAt !== null) marks.push(errorAt);
  }
  const drained = slurmOut(host);
  if (drained && !isStale(input, 'slurm') && host.slurmReasonAt !== null) {
    marks.push(host.slurmReasonAt);
  }
  return marks.length === 0 ? null : Math.min(...marks);
}
