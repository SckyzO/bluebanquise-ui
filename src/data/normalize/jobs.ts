// Action jobs of the pack APIs.
import type { ActionJob } from '../model';
import { expand } from '../nodeset';
import type { PackJobs } from '../wire';

/** The jobs of every pack, newest first. */
export function fromPackJobs(jobs: PackJobs): ActionJob[] {
  const list: ActionJob[] = [];
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    for (const j of jobs[pack]) {
      const results = { ...j.results };
      list.push({
        id: j.job,
        pack,
        action: j.action,
        hosts: expand(j.hosts ?? j.host ?? ''),
        by: j.by,
        reason: j.reason ?? '',
        state: j.state,
        started: j.started * 1000,
        ended: j.ended === null ? null : j.ended * 1000,
        done: Object.keys(results).length,
        results,
      });
    }
  }
  return list.sort((a, b) => b.started - a.started);
}
