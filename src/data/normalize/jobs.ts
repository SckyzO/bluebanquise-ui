// Action jobs of the pack APIs.
import type { ActionJob } from '../model';
import { expand } from '../nodeset';
import type { PackJobs } from '../wire';

/** The jobs of every pack, newest first. */
export function fromPackJobs(jobs: PackJobs): ActionJob[] {
  const list: ActionJob[] = [];
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    for (const j of jobs[pack]) {
      const hosts = expand(j.hosts ?? j.host ?? '');
      const ended = j.ended !== null;
      // A Supervision probe job has no results: it is one host, done when it ended, and its state
      // and message are the result.
      const results =
        j.results !== undefined
          ? { ...j.results }
          : ended
            ? Object.fromEntries(
                hosts.map((h) => [h, { ok: j.state === 'success', detail: j.message }])
              )
            : {};
      list.push({
        id: j.job,
        pack,
        // The Operation pack names its jobs by action and parameter: power off, boot pxe.
        action: j.parameter === undefined ? j.action : `${j.action} ${j.parameter}`,
        hosts,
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
