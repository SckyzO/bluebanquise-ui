// A range query on a metric: what a chart asks of the data source for the window it shows.
/** The series of a host page: load, memory, temperature (°C) and BMC power. */
export type HostMetric = 'cpu' | 'memory' | 'temperature' | 'powerW';

/**
 * The series of the cluster: its power, the share of its CPUs and of its GPUs allocated, and its
 * jobs.
 */
export const CLUSTER_METRICS = [
  'clusterPowerW',
  'cpuAllocRatio',
  'gpuAllocRatio',
  'jobsRunning',
  'jobsPending',
] as const;
export type ClusterRangeMetric = (typeof CLUSTER_METRICS)[number];

/** The series a range query can ask for: one of the cluster, or one of a host's series. */
export type RangeMetric = ClusterRangeMetric | HostMetric;

export const isClusterMetric = (metric: RangeMetric): metric is ClusterRangeMetric =>
  (CLUSTER_METRICS as readonly string[]).includes(metric);

/**
 * The series of each GPU of a host: its temperature, its memory's, its utilization, its memory
 * used, its power and its SM clock.
 */
export type GpuMetric =
  | 'gpuTemperature'
  | 'gpuMemoryTemperature'
  | 'gpuUtilization'
  | 'gpuMemoryUsed'
  | 'gpuPowerW'
  | 'gpuSmClock';

export const isGpuMetric = (metric: string): metric is GpuMetric =>
  metric === 'gpuTemperature' ||
  metric === 'gpuMemoryTemperature' ||
  metric === 'gpuUtilization' ||
  metric === 'gpuMemoryUsed' ||
  metric === 'gpuPowerW' ||
  metric === 'gpuSmClock';

/** A range query on one GPU series of a host: every GPU of the host answers, one series each. */
export interface GpuRangeQuery {
  metric: GpuMetric;
  host: string;
  start: number;
  end: number;
  stepMs: number;
}

/** Times are in ms. `host` is required for a host metric and absent for a metric of the cluster. */
export interface RangeQuery {
  metric: RangeMetric;
  host?: string;
  start: number;
  end: number;
  stepMs: number;
}

/** The sampling interval of the demo, and the grain of every step. */
const GRAIN_MS = 5000;
/** The most points a chart draws. */
const MAX_POINTS = 360;

/**
 * The step of a query over `rangeMs`: the smallest multiple of 5 s that keeps the points at 360 or
 * fewer. 5 s for 30 minutes, 60 s for 6 hours, 240 s for 24 hours.
 */
export function stepFor(rangeMs: number): number {
  return Math.max(1, Math.ceil(rangeMs / MAX_POINTS / GRAIN_MS)) * GRAIN_MS;
}
