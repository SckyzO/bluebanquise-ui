// What a host does now, in a few words: why it is out, else what it runs.
import { checkTitle, checksOfReason } from './checks';
import type { Host, SlurmJob } from './model';
import { slurmOut, slurmReasonParts } from './production';

/** `jobs`: those that run on the host, null while they are not known. */
export function hostNow(host: Host, jobs: readonly SlurmJob[] | null): string {
  if (host.slurmReason !== '') {
    const [check] = checksOfReason(host.slurmReason);
    return check === undefined ? slurmReasonParts(host.slurmReason).reason : checkTitle(check);
  }
  if (host.notResponding) return 'Not responding';
  if (host.failed.length > 0) return checkTitle(host.failed[0]!);
  if (host.latched) return 'Error not acknowledged';
  // Operation's one error: the BMC does not answer.
  if (host.packs.operation === 'error') return 'BMC error';
  if (slurmOut(host) || host.slurm === null || jobs === null) return '';
  if (jobs.length === 0) return 'no job';
  return jobs.length === 1 ? jobs[0]!.name : `${jobs.length} jobs`;
}
