import type { Host, SlurmState, Snapshot } from '../../data/model';

/** The groups that hold a Slurm node, in the order the snapshot's hosts first name them. */
export function slurmGroups(snapshot: Snapshot): string[] {
  const groups = new Set<string>();
  for (const h of snapshot.hosts) {
    if (h.slurm !== null || h.partitions.length > 0) groups.add(h.group);
  }
  return [...groups];
}

/** The Slurm nodes among `hosts`, counted by state. */
export function countSlurm(hosts: Host[]): Record<SlurmState, number> {
  const counts: Record<SlurmState, number> = {
    idle: 0,
    mix: 0,
    alloc: 0,
    resuming: 0,
    drain: 0,
    down: 0,
  };
  for (const h of hosts) if (h.slurm !== null) counts[h.slurm]++;
  return counts;
}
