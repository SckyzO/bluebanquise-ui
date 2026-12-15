import type { SlurmJob } from '../../data/model';
import { NodesetError, expand } from '../../data/nodeset';

type Expanded = { nodes: string; names: Set<string> };

/**
 * The running jobs on a host, newest start first. Each job's node set is expanded once, however
 * many hosts or snapshots ask: a snapshot repeats the same jobs. Only the jobs of the last list are
 * kept, so a job that ended is forgotten.
 */
export function createJobsOn(): (running: SlurmJob[], host: string) => SlurmJob[] {
  let known = new Map<number, Expanded>();
  const namesOf = (job: SlurmJob): Set<string> => {
    const seen = known.get(job.id);
    if (seen !== undefined && seen.nodes === job.nodes) return seen.names;
    try {
      return new Set(expand(job.nodes));
    } catch (e) {
      // A job from the wire with a node set we cannot read has no host: skip it, keep the page.
      if (!(e instanceof NodesetError)) throw e;
      return new Set();
    }
  };
  return (running, host) => {
    const next = new Map<number, Expanded>();
    const on: SlurmJob[] = [];
    for (const job of running) {
      const names = namesOf(job);
      next.set(job.id, { nodes: job.nodes, names });
      if (names.has(host)) on.push(job);
    }
    known = next;
    return on.sort((a, b) => (b.start ?? 0) - (a.start ?? 0));
  };
}
