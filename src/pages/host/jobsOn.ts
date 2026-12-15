import type { SlurmJob } from '../../data/model';
import { expand } from '../../data/nodeset';

/**
 * The running jobs on a host, newest start first. Each job's node set is expanded once, however
 * many hosts or snapshots ask: a snapshot repeats the same jobs.
 */
export function createJobsOn(): (running: SlurmJob[], host: string) => SlurmJob[] {
  const hosts = new Map<number, { nodes: string; names: Set<string> }>();
  const namesOf = (job: SlurmJob): Set<string> => {
    const known = hosts.get(job.id);
    if (known !== undefined && known.nodes === job.nodes) return known.names;
    const names = new Set(expand(job.nodes));
    hosts.set(job.id, { nodes: job.nodes, names });
    return names;
  };
  return (running, host) =>
    running
      .filter((job) => namesOf(job).has(host))
      .sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
}
