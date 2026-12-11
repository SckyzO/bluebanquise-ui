import type { ActionJob, Host, SlurmState } from '../../data/model';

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

/**
 * When each node was last drained through the Slurm pack, from its drain jobs. A node drained
 * another way (the on_fail of Supervision, a node that stopped answering) has no entry: Slurm does
 * not tell since when.
 */
export function drainedSince(actions: ActionJob[]): Map<string, number> {
  const since = new Map<string, number>();
  for (const job of actions) {
    if (job.pack !== 'slurm' || job.action !== 'drain') continue;
    for (const host of job.hosts) {
      if (job.results[host]?.ok === false) continue;
      if ((since.get(host) ?? 0) < job.started) since.set(host, job.started);
    }
  }
  return since;
}
