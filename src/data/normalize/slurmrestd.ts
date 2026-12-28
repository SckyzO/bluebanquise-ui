// slurmrestd jobs. BBUI's server imports this module too, to keep what the pages read.
import type { SlurmJob } from '../model';
import type { SlurmrestdJobs } from '../wire';

type Job = SlurmrestdJobs['jobs'][number];
type SlurmNoVal = Job['cpus'];

/** Every field of the wire's job. A record, so that the compiler refuses one missing or too many. */
export const JOB_FIELDS: Record<keyof Job, true> = {
  account: true,
  cpus: true,
  job_id: true,
  job_state: true,
  name: true,
  nodes: true,
  partition: true,
  start_time: true,
  state_reason: true,
  submit_time: true,
  user_name: true,
};

/**
 * The list of a job in these states: null for any other, one that is over or one that is suspended,
 * though that one keeps its allocation.
 */
export function jobListOf(states: string[]): 'running' | 'pending' | null {
  if (states.includes('RUNNING')) return 'running';
  return states.includes('PENDING') ? 'pending' : null;
}

function count(v: SlurmNoVal): number | null {
  return v.set && !v.infinite && v.number !== undefined ? v.number : null;
}

// Slurm gives 0 for a time it does not know yet (the start of a pending job).
function time(v: SlurmNoVal): number | null {
  const seconds = count(v);
  return seconds ? seconds * 1000 : null;
}

/** Running and pending jobs, in the order slurmrestd gives them; every other job is left out. */
export function fromSlurmrestd(j: SlurmrestdJobs): { running: SlurmJob[]; pending: SlurmJob[] } {
  const lists: { running: SlurmJob[]; pending: SlurmJob[] } = { running: [], pending: [] };
  for (const job of j.jobs) {
    const list = jobListOf(job.job_state);
    if (list === null) continue;
    lists[list].push({
      id: job.job_id,
      name: job.name,
      user: job.user_name,
      account: job.account,
      partition: job.partition,
      nodes: job.nodes,
      cpus: count(job.cpus),
      start: time(job.start_time),
      submit: time(job.submit_time),
      reason: job.state_reason,
    });
  }
  return lists;
}
