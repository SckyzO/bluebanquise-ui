import { legend } from '../../components/mapLayers';
import type { Snapshot } from '../../data/model';

export type PartitionRow = { name: string; nodes: number; states: ReturnType<typeof legend> };

/**
 * One row per partition, in name order: its nodes counted by Slurm state. Partitions overlap, so a
 * node is counted in every partition it is in. Stale Slurm data counts as `unknown`, never as a state.
 */
export function partitionRows(snapshot: Snapshot): PartitionRow[] {
  const byPartition = new Map<string, typeof snapshot.hosts>();
  for (const host of snapshot.hosts) {
    for (const name of host.partitions) {
      const hosts = byPartition.get(name);
      if (hosts === undefined) byPartition.set(name, [host]);
      else hosts.push(host);
    }
  }
  return [...byPartition.keys()].sort().map((name) => {
    const hosts = byPartition.get(name) ?? [];
    return {
      name,
      nodes: hosts.length,
      states: legend('slurm', snapshot, hosts).filter((e) => e.key !== 'none'),
    };
  });
}
