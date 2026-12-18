import type { HostMetric } from '../../data/range';

// The four series of the Metrics section and of the Overview tiles: one list for both.
export type Metric = {
  key: HostMetric;
  title: string;
  /** What a value looks like, unit included. */
  format: (v: number) => string;
  min?: number;
  max?: number;
  /** Said when the series has no point. */
  empty: string;
  /** The value above which the host is worth a look, in the unit of `format`. */
  warnAbove?: number;
  /**
   * The scale of the Overview tile, when the metric's own does not hold its threshold: a sparkline
   * leaves out a reference line outside its scale. A value beyond it widens it.
   */
  tileScale?: { min: number; max: number };
  /**
   * The step the Metrics section's value axis starts on, under the lowest point, for a metric with
   * no `min`: from 0, its line would be flat.
   */
  axisStep?: number;
  /** The top of the warning zone the Metrics section tints, for a metric with no `max`. */
  warnTop?: number;
};

export const METRICS: Metric[] = [
  { key: 'cpu', title: 'Load (1 min)', format: (v) => v.toFixed(1), empty: 'No sample' },
  {
    key: 'memory',
    title: 'Memory used',
    format: (v) => `${v.toFixed(0)} %`,
    min: 0,
    max: 100,
    empty: 'No sample',
    warnAbove: 85,
  },
  {
    key: 'temperature',
    title: 'Temperature',
    format: (v) => `${v.toFixed(0)} °C`,
    empty: 'No sample',
    warnAbove: 80,
    // The mockup's scale. The Metrics section keeps its scale fitted to the data.
    tileScale: { min: 20, max: 90 },
    axisStep: 10,
    warnTop: 90,
  },
  {
    key: 'powerW',
    title: 'Power (BMC)',
    format: (v) => `${v.toFixed(0)} W`,
    empty: 'No sample: the BMC does not answer',
    axisStep: 50,
  },
];

/** Whether the value, as a tile shows it (a whole unit), is above the metric's threshold. */
export function overThreshold(metric: Metric, value: number | undefined): boolean {
  return (
    metric.warnAbove !== undefined &&
    value !== undefined &&
    Number(value.toFixed(0)) > metric.warnAbove
  );
}

/** The scale of a metric's Overview tile: its own `tileScale`, or the metric's `min` and `max`. */
export function tileScaleOf(metric: Metric): { min?: number; max?: number } {
  return metric.tileScale ?? { min: metric.min, max: metric.max };
}

/** The lowest point, the average and the highest point of a series; nothing for no point. */
export function rangeStats(values: number[]): { min: number; avg: number; max: number } | null {
  if (values.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const v of values) {
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
  }
  return { min, avg: sum / values.length, max };
}

/**
 * Where the Metrics section's value axis starts: the metric's `min`, else one `axisStep` under the
 * lowest point, rounded down to the step and never under 0, else 0 (`LineAreaChart`'s own start).
 */
export function axisFloor(metric: Metric, values: number[]): number {
  if (metric.min !== undefined) return metric.min;
  const stats = rangeStats(values);
  if (metric.axisStep === undefined || stats === null) return 0;
  const step = metric.axisStep;
  return Math.max(0, Math.floor(stats.min / step) * step - step);
}

/**
 * The warning zone the Metrics section tints: from the threshold to the top of the zone (`max`,
 * else `warnTop`), or to the highest point when it is higher, so a host past the zone's top is in
 * it whole. None for a metric with no threshold.
 */
export function warnBand(metric: Metric, values: number[]): { from: number; to: number } | null {
  if (metric.warnAbove === undefined) return null;
  const top = metric.max ?? metric.warnTop ?? metric.warnAbove;
  return { from: metric.warnAbove, to: Math.max(top, rangeStats(values)?.max ?? top) };
}

/** The most points a sparkline of the Overview draws. */
export const SPARK_POINTS = 30;

/**
 * A series as a sparkline draws it: averaged into `buckets` consecutive groups of nearly the same
 * size, so a series sampled every 5 s reads as a trend and not as noise. A series of `buckets`
 * points or fewer is kept as it is. The view's alone: the value shown and the queries stay raw.
 */
export function smooth(values: number[], buckets = SPARK_POINTS): number[] {
  const n = values.length;
  if (n <= buckets) return values;
  return Array.from({ length: buckets }, (_, i) => {
    const from = Math.floor((i * n) / buckets);
    const to = Math.floor(((i + 1) * n) / buckets);
    let sum = 0;
    for (let j = from; j < to; j++) sum += values[j]!;
    return sum / (to - from);
  });
}
