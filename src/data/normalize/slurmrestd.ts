// slurmrestd jobs.
import type { SlurmJob } from '../model';
import type { SlurmrestdJobs } from '../wire';

type SlurmNoVal = SlurmrestdJobs['jobs'][number]['cpus'];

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
  const running: SlurmJob[] = [];
  const pending: SlurmJob[] = [];
  for (const job of j.jobs) {
    const list = job.job_state.includes('RUNNING')
      ? running
      : job.job_state.includes('PENDING')
        ? pending
        : null;
    if (list === null) continue;
    list.push({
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
  return { running, pending };
}
