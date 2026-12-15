// A node's production state, from what its packs say, and the one rule for a pack that says
// nothing fresh of it.
import type { Alert, ClusterEvent, Host, HostDetail, Snapshot } from '../../data/model';

/** What the host page reads about one host: its own alerts and events only. */
export interface HostInput {
  detail: HostDetail;
  alerts: Alert[];
  events: ClusterEvent[];
  sources: Snapshot['sources'];
}

/** What the packs say of the host: its detail, and the time of each pack's data. */
export type PackInput = Pick<HostInput, 'detail' | 'sources'>;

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
export function isStale({ detail, sources }: PackInput, pack: Pack): boolean {
  return detail.host.packs[pack] === 'unknown' || sources[pack].asOf === 0;
}

/** Supervision says maintenance: the one test of it, for the pill's count and the band's row. */
export function inMaintenance(host: Host): boolean {
  return host.packs.supervision === 'maintenance';
}

/**
 * The states that have an item in the Actions menu: a latched error, a Slurm drain or down, a
 * maintenance. A pack with no fresh data counts nothing: its state is unknown.
 */
export function toHandle(input: PackInput): number {
  const { host } = input.detail;
  let n = 0;
  if (!isStale(input, 'supervision')) {
    if (host.latched) n++;
    if (inMaintenance(host)) n++;
  }
  if (!isStale(input, 'slurm') && (host.slurm === 'drain' || host.slurm === 'down')) n++;
  return n;
}

/** Operation is not part of it: a host powered off fails its SSH check, so Supervision says it. */
export function productionOf(input: PackInput): Production {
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
