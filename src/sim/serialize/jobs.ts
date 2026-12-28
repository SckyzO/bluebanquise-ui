// The action jobs, as the packs' job APIs answer them.
import type { ActionJob } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { PackJob, PackJobs } from '../../data/wire';
import type { World } from '../world';
import { seconds } from './common';
import { failureSeen } from './proposed';

// A probe of one host is the job of the pack: no results, the state and the message say it all.
const isProbeJob = (j: ActionJob) =>
  j.pack === 'supervision' && j.action === 'probe' && j.hosts.length === 1;

// The job of a probe as today's pack ends it, without the probe on a query. One that failed for that
// probe alone keeps its text, as `failureSeen` does: its state is still failed, and "every probe
// passed" would contradict it. In maintenance too, where a probe puts no host in error.
function withoutProposed(j: ActionJob): ActionJob {
  if (j.pack !== 'supervision' || j.action !== 'probe') return j;
  const seen = (detail: string) =>
    detail.endsWith(' not checked') ? 'every probe passed' : failureSeen(detail, false);
  const results = Object.entries(j.results).map(([h, r]) => [h, { ...r, detail: seen(r.detail) }]);
  return { ...j, results: Object.fromEntries(results) as ActionJob['results'] };
}

// The message of the Slurm pack worker (bluebanquise-slurm-worker start_request).
function slurmMessage(j: ActionJob): string {
  if (j.state === 'running') return 'Running';
  const failed = j.hosts.filter((h) => j.results[h].ok === false);
  if (j.hosts.length === 1) return `${j.hosts[0]}: ${j.results[j.hosts[0]].detail}`;
  if (failed.length === 0) return `${j.hosts.length} hosts: all done`;
  const done = j.hosts.length - failed.length;
  return `${j.hosts.length} hosts: ${done} done, ${failed.length} failed (${fold(failed)})`;
}

// The message of the Operation pack worker (bluebanquise-operation-worker start_job and end_job).
function operationMessage(j: ActionJob): string {
  if (j.state === 'running') return 'Running bluebanquise-power';
  if (j.hosts.length === 1) return `${j.hosts[0]}: ${j.results[j.hosts[0]].detail}`;
  const failed = j.hosts.filter((h) => j.results[h].ok === false).length;
  return failed === 0
    ? `${j.hosts.length} hosts: all ok`
    : `${j.hosts.length} hosts: ${j.hosts.length - failed} ok, ${failed} failed`;
}

function jobMessage(j: ActionJob): string {
  if (j.pack === 'slurm') return slurmMessage(j);
  if (j.pack === 'operation') return operationMessage(j);
  const hosts = fold(j.hosts);
  if (isProbeJob(j)) {
    return j.state === 'running' ? 'Probe running' : `${hosts}: ${j.results[j.hosts[0]].detail}`;
  }
  if (j.state === 'running') return `${j.done}/${j.hosts.length} hosts done`;
  const failed = j.hosts.filter((h) => j.results[h]?.ok === false);
  return failed.length === 0 ? `${hosts}: done` : `${hosts}: failed on ${fold(failed)}`;
}

/** The jobs of each pack. `proposed` changes those of Supervision alone, as `hostSeen` says. */
export function packJobs(w: World, proposed: boolean): PackJobs {
  const jobs: PackJobs = { supervision: [], operation: [], slurm: [] };
  for (const kept of w.actions) {
    const j = proposed ? kept : withoutProposed(kept);
    // An Operation job is an action (power, boot) and its parameter (off, pxe).
    const [action, parameter] = j.pack === 'operation' ? j.action.split(' ') : [j.action];
    const job: PackJob = {
      job: j.id,
      action,
      ...(parameter !== undefined && { parameter }),
      ...(isProbeJob(j) ? { host: j.hosts[0] } : { hosts: fold(j.hosts) }),
      by: j.by,
      state: j.state,
      message: jobMessage(j),
      started: seconds(j.started),
      ended: j.ended === null ? null : seconds(j.ended),
      // The Slurm pack writes a null reason where there is none, the others no field.
      ...(j.reason !== '' ? { reason: j.reason } : j.pack === 'slurm' && { reason: null }),
      ...(!isProbeJob(j) && {
        // The Operation and Slurm workers write the results once every host is done.
        results:
          j.pack !== 'supervision' && j.state === 'running'
            ? {}
            : Object.fromEntries(Object.entries(j.results).map(([h, r]) => [h, { ...r }])),
      }),
    };
    jobs[j.pack].push(job);
  }
  return jobs;
}
