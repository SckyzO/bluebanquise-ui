// The running jobs on a set of hosts, and who runs them: what a drain of those hosts waits for.
import type { SlurmJob, Snapshot } from './model';
import { NodesetError, expand } from './nodeset';

/** The Slurm jobs, null while nothing has given them: an empty list would say that there is none. */
export const knownJobs = ({ reads, jobs }: Pick<Snapshot, 'reads' | 'jobs'>) =>
  reads.jobs.asOf === null ? null : jobs;

/**
 * The running jobs with at least one node in `hosts`, in the order of `running`, and their users,
 * each once, sorted. A job whose node set does not read has no host: it is skipped, as the host
 * page skips it.
 */
export function jobsOnHosts(
  running: readonly SlurmJob[],
  hosts: readonly string[]
): { jobs: SlurmJob[]; users: string[] } {
  const wanted = new Set(hosts);
  const jobs = running.filter((job) => {
    let names: string[];
    try {
      names = expand(job.nodes);
    } catch (e) {
      if (!(e instanceof NodesetError)) throw e;
      return false;
    }
    return names.some((name) => wanted.has(name));
  });
  const users = [...new Set(jobs.map((job) => job.user))].sort();
  return { jobs, users };
}
