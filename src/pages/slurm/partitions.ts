import { legend } from '../../components/mapLayers';
import type { Host, Snapshot } from '../../data/model';

export type PartitionRow = { name: string; nodes: number; states: ReturnType<typeof legend> };

/** The nodes of a partition in this state. */
export const countOf = (row: PartitionRow, state: string): number =>
  row.states.find((e) => e.key === state)?.count ?? 0;

/** The share of its nodes that Slurm keeps out: drained and down, over all of them. */
export const outShare = (row: PartitionRow): number =>
  (countOf(row, 'drain') + countOf(row, 'down')) / row.nodes;

// In a partition but without a Slurm state: no state to trust, so it counts as stale data does.
const withSlurmState = (h: Host): Host =>
  h.slurm === null ? { ...h, slurm: 'idle', packs: { ...h.packs, slurm: 'unknown' } } : h;

/**
 * One row per partition, in name order: its nodes counted by Slurm state. Partitions overlap, so a
 * node is counted in every partition it is in. Stale Slurm data counts as `unknown`, never as a state.
 */
export function partitionRows(snapshot: Snapshot): PartitionRow[] {
  const byPartition = new Map<string, Host[]>();
  for (const host of snapshot.hosts) {
    for (const name of host.partitions) {
      const hosts = byPartition.get(name) ?? [];
      hosts.push(host);
      byPartition.set(name, hosts);
    }
  }
  return [...byPartition.keys()].sort().map((name) => {
    const hosts = byPartition.get(name) ?? [];
    return {
      name,
      nodes: hosts.length,
      states: legend('slurm', snapshot, hosts.map(withSlurmState)).filter((e) => e.key !== 'none'),
    };
  });
}
