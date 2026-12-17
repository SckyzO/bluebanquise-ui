// The world in the formats of the real APIs, as each pack and tool would answer now. Texts,
// states and times follow the pack code (bluebanquise/user_interface, collections/management/
// roles/bluebanquise_<pack>/files): the summaries go through the same normalizers as real ones.
import type { WireBundle } from '../../data/wire';
import type { World } from '../world';
import { amAlerts, amSilences, promAlerts } from './alerts';
import { lokiLogs } from './loki';
import { packJobs } from './jobs';
import { audit } from './journal';
import { clusterMetrics } from './metrics';
import { operationSummary } from './operation';
import { slurmHosts, slurmSummary } from './slurm';
import { slurmrestdJobs } from './slurmrestd';
import { supervisionEvents, supervisionHosts, supervisionSummary } from './supervision';

/** What every source would answer at `now`, but the board, whose answer depends on who asks (`boardOf`). */
export function serialize(w: World, now: number): WireBundle {
  const supervisionList = supervisionHosts(w);
  return {
    summaries: [
      supervisionSummary(w, supervisionList, now),
      operationSummary(w, now),
      slurmSummary(w, now),
    ],
    supervisionHosts: supervisionList,
    slurmHosts: slurmHosts(w),
    alerts: amAlerts(w, now),
    silences: amSilences(w, now),
    pending: promAlerts(w),
    logs: lokiLogs(w),
    metrics: clusterMetrics(w),
    jobs: slurmrestdJobs(w),
    audit: audit(w),
    supervisionEvents: supervisionEvents(w),
    packJobs: packJobs(w),
  };
}
