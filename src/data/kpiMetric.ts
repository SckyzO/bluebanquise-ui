import type { KpiKey } from '../config';
import type { ClusterRangeMetric } from './range';

/** The series each tile of the Overview draws: the expression of a tile and its metric go together. */
export const KPI_METRIC: Record<KpiKey, ClusterRangeMetric> = {
  cpuAllocated: 'cpuAllocRatio',
  gpuAllocated: 'gpuAllocRatio',
  clusterPower: 'clusterPowerW',
  jobsRunning: 'jobsRunning',
  jobsPending: 'jobsPending',
};
