import type { KpiKey } from '../config';
import type { RangeMetric } from './range';

/** The series each tile of the Overview draws: the expression of a tile and its metric go together. */
export const KPI_METRIC: Record<KpiKey, RangeMetric> = {
  cpuAllocated: 'cpuAllocRatio',
  gpuAllocated: 'gpuAllocRatio',
  clusterPower: 'clusterPowerW',
};
