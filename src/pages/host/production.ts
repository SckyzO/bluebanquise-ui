// A node's production state, from what its packs say (`host.packs`, already `unknown` when stale).
import type { Alert, ClusterEvent, Host, HostDetail, Snapshot } from '../../data/model';

/** What the host page reads about one host: its own alerts and events only. */
export interface HostInput {
  detail: HostDetail;
  alerts: Alert[];
  events: ClusterEvent[];
  sources: Snapshot['sources'];
}

export type Production =
  | { state: 'in' }
  | { state: 'out'; toHandle: number }
  | { state: 'unknown'; pack: 'supervision' | 'slurm' };

/** Supervision says maintenance: the one test of it, for the pill's count and the band's row. */
export function inMaintenance(host: Host): boolean {
  return host.packs.supervision === 'maintenance';
}

/**
 * The states that have an item in the Actions menu: a latched error, a Slurm drain or down, a
 * maintenance. A pack with no fresh data counts nothing: its state is unknown.
 */
export function toHandle(host: Host): number {
  const { supervision, slurm } = host.packs;
  let n = 0;
  if (supervision !== 'unknown') {
    if (host.latched) n++;
    if (inMaintenance(host)) n++;
  }
  if (slurm !== undefined && slurm !== 'unknown' && (host.slurm === 'drain' || host.slurm === 'down')) n++;
  return n;
}

/** Operation is not part of it: a host powered off fails its SSH check, so Supervision says it. */
export function productionOf(host: Host): Production {
  const { supervision, slurm } = host.packs;
  const out = (p: string | undefined) => p === 'maintenance' || p === 'error';
  if (out(supervision) || out(slurm)) return { state: 'out', toHandle: toHandle(host) };
  if (supervision !== 'ok') return { state: 'unknown', pack: 'supervision' };
  if (slurm !== undefined && slurm !== 'ok') return { state: 'unknown', pack: 'slurm' };
  return { state: 'in' };
}
