// What every pack summary shares: times in seconds, state counts, the summary contract.
import type { PackState, SummaryV1 } from '../../data/wire';
import type { World } from '../world';

export const seconds = (ms: number) => Math.floor(ms / 1000);

export type Counts = Record<PackState, number>;
export const counts = (): Counts => ({ ok: 0, error: 0, maintenance: 0, unknown: 0 });

// The packs give the cluster the first state of this list that one of its hosts has.
function clusterState(c: Counts): PackState {
  return (['error', 'unknown', 'ok', 'maintenance'] as const).find((s) => c[s] > 0) ?? 'unknown';
}

export function summary(
  w: World,
  pack: 'supervision' | 'operation' | 'slurm',
  hosts: SummaryV1['hosts'],
  c: Counts,
  text: string,
  now: number
): SummaryV1 {
  // as_of is the oldest data of all hosts.
  let asOf = seconds(now);
  for (const h of Object.values(hosts)) asOf = Math.min(asOf, h.as_of);
  return {
    contract: 1,
    pack,
    version: w.packs[pack].version,
    as_of: asOf,
    refresh: w.packs[pack].refresh,
    cluster: { state: clusterState(c), text },
    hosts,
  };
}
