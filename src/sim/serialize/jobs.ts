// The action jobs, as the packs' job APIs answer them.
import type { ActionJob } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { PackJob, PackJobs } from '../../data/wire';
import type { World } from '../world';
import { seconds } from './common';

// A probe of one host is the job of the pack: no results, the state and the message say it all.
const isProbeJob = (j: ActionJob) =>
  j.pack === 'supervision' && j.action === 'probe' && j.hosts.length === 1;

function jobMessage(j: ActionJob): string {
  const hosts = fold(j.hosts);
  if (isProbeJob(j)) {
    return j.state === 'running' ? 'Probe running' : `${hosts}: ${j.results[j.hosts[0]].detail}`;
  }
  if (j.state === 'running') return `${j.done}/${j.hosts.length} hosts done`;
  const failed = j.hosts.filter((h) => j.results[h]?.ok === false);
  return failed.length === 0 ? `${hosts}: done` : `${hosts}: failed on ${fold(failed)}`;
}

export function packJobs(w: World): PackJobs {
  const jobs: PackJobs = { supervision: [], operation: [], slurm: [] };
  for (const j of w.actions) {
    const job: PackJob = {
      job: j.id,
      action: j.action,
      ...(isProbeJob(j) ? { host: j.hosts[0] } : { hosts: fold(j.hosts) }),
      by: j.by,
      state: j.state,
      message: jobMessage(j),
      started: seconds(j.started),
      ended: j.ended === null ? null : seconds(j.ended),
      ...(j.reason !== '' && { reason: j.reason }),
      ...(!isProbeJob(j) && {
        results: Object.fromEntries(Object.entries(j.results).map(([h, r]) => [h, { ...r }])),
      }),
    };
    jobs[j.pack].push(job);
  }
  return jobs;
}
