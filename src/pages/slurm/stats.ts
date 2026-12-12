import type { Host, SlurmState } from '../../data/model';

/** The groups that hold a Slurm node, which the node map draws: one value for the whole page, not a new array per render. */
export const SLURM_GROUPS: string[] = ['fn_compute', 'fn_gpu'];

/** The Slurm nodes among `hosts`, counted by state. */
export function countSlurm(hosts: Host[]): Record<SlurmState, number> {
  const counts: Record<SlurmState, number> = { idle: 0, mix: 0, alloc: 0, drain: 0, down: 0 };
  for (const h of hosts) if (h.slurm !== null) counts[h.slurm]++;
  return counts;
}
