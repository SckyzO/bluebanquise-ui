// A range query on a metric: what a chart asks of the data source for the window it shows.
import type { HostDetail } from './model';

/** The series of a host page: cpu, memory, temperature, powerW. */
export type HostMetric = keyof HostDetail['metrics'];

/** The series a range query can ask for: the cluster power, or one of a host's series. */
export type RangeMetric = 'clusterPowerW' | HostMetric;

/** Times are in ms. `host` is required for a host metric and absent for `clusterPowerW`. */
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
