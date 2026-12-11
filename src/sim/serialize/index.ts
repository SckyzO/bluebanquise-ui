// The world in the formats of the real APIs, as each pack and tool would answer now. Texts,
// states and times follow the pack code (bluebanquise/user_interface, collections/management/
// roles/bluebanquise_<pack>/files): the summaries go through the same normalizers as real ones.
import type { WireBundle } from '../../data/wire';
import type { World } from '../world';
import { packJobs } from './jobs';
import { audit } from './journal';
import { operationSummary } from './operation';
import { slurmSummary } from './slurm';
import { slurmrestdJobs } from './slurmrestd';
import { supervisionEvents, supervisionHosts, supervisionSummary } from './supervision';

/** What every source would answer at `now`. */
export function serialize(w: World, now: number): WireBundle {
  const supervisionList = supervisionHosts(w);
  return {
    summaries: [
      supervisionSummary(w, supervisionList, now),
      operationSummary(w, now),
      slurmSummary(w, now),
    ],
    supervisionHosts: supervisionList,
    // No alert, silence or log line is simulated yet: the tools answer with empty lists.
    alerts: [],
    silences: [],
    pending: { status: 'success', data: { alerts: [] } },
    logs: { status: 'success', data: { resultType: 'streams', result: [] } },
    jobs: slurmrestdJobs(w),
    audit: audit(w),
    supervisionEvents: supervisionEvents(w),
    packJobs: packJobs(w),
  };
}
