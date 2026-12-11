import type { Host, SlurmState } from '../../data/model';

/** The Slurm partitions of the cluster, each one the nodes of a function group. */
export const PARTITIONS = [
  { name: 'cpu', group: 'fn_compute' },
  { name: 'gpu', group: 'fn_gpu' },
] as const;

/** The groups the node map draws: one value for the whole page, not a new array per render. */
export const SLURM_GROUPS: string[] = PARTITIONS.map((p) => p.group);

/** The Slurm nodes among `hosts`, counted by state. */
export function countSlurm(hosts: Host[]): Record<SlurmState, number> {
  const counts: Record<SlurmState, number> = { idle: 0, mix: 0, alloc: 0, drain: 0, down: 0 };
  for (const h of hosts) if (h.slurm !== null) counts[h.slurm]++;
  return counts;
}
