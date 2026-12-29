// The running jobs on a set of hosts, and who runs them: what a drain of those hosts waits for.
import type { SlurmJob, Snapshot } from './model';
import { NodesetError, expand } from './nodeset';

/** The Slurm jobs, null while nothing has given them: an empty list would say that there is none. */
export const knownJobs = ({ reads, jobs }: Pick<Snapshot, 'reads' | 'jobs'>) =>
  reads.jobs.asOf === null ? null : jobs;

/** The hosts of a job: a node set that does not read has none, as on the host page. */
function namesOf(job: SlurmJob): string[] {
  try {
    return expand(job.nodes);
  } catch (e) {
    if (!(e instanceof NodesetError)) throw e;
    return [];
  }
}

/**
 * The running jobs with at least one node in `hosts`, in the order of `running`, and their users,
 * each once, sorted.
 */
export function jobsOnHosts(
  running: readonly SlurmJob[],
  hosts: readonly string[]
): { jobs: SlurmJob[]; users: string[] } {
  const wanted = new Set(hosts);
  const jobs = running.filter((job) => namesOf(job).some((name) => wanted.has(name)));
  const users = [...new Set(jobs.map((job) => job.user))].sort();
  return { jobs, users };
}

/**
 * The running jobs of every host that has one, newest start first as on the host page, in one walk
 * of the jobs.
 */
export function jobsByHost(running: readonly SlurmJob[]): ReadonlyMap<string, SlurmJob[]> {
  const byHost = new Map<string, SlurmJob[]>();
  for (const job of [...running].sort((a, b) => (b.start ?? 0) - (a.start ?? 0))) {
    for (const name of new Set(namesOf(job))) {
      const on = byHost.get(name);
      if (on) on.push(job);
      else byHost.set(name, [job]);
    }
  }
  return byHost;
}
