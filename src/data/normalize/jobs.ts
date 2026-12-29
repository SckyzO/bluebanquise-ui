// Action jobs of the pack APIs.
import type { ActionJob } from '../model';
import { expand } from '../nodeset';
import type { PackJobs } from '../wire';

type Results = ActionJob['results'];

// The Slurm worker starts the detail of a success with the host's name, which the screens already
// show beside it. A failure is kept whole, as are the other packs' details: those can be sentences
// about the host ("c001 is not a Slurm node").
const withoutHostName = (results: Results): Results =>
  Object.fromEntries(
    Object.entries(results).map(([host, r]) => [
      host,
      r.ok && r.detail.startsWith(`${host} `)
        ? { ...r, detail: r.detail.slice(host.length + 1) }
        : r,
    ])
  );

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
          ? pack === 'slurm'
            ? withoutHostName(j.results)
            : { ...j.results }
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
        message: j.message,
        started: j.started * 1000,
        ended: j.ended === null ? null : j.ended * 1000,
        done: Object.keys(results).length,
        results,
      });
    }
  }
  return list.sort((a, b) => b.started - a.started);
}
