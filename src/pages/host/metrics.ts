import { formatAxis } from '../../app/time';
import { wallClock } from '../../data/day';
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
 * The threshold counts as a point, so a host that runs past it still has its line on the chart.
 */
export function axisFloor(
  metric: Pick<Metric, 'min' | 'axisStep' | 'warnAbove'>,
  values: number[]
): number {
  if (metric.min !== undefined) return metric.min;
  const stats = rangeStats(values);
  if (metric.axisStep === undefined || stats === null) return 0;
  const step = metric.axisStep;
  const lowest = Math.min(stats.min, metric.warnAbove ?? Infinity);
  return Math.max(0, Math.floor(lowest / step) * step - step);
}

/**
 * The warning zone the Metrics section tints: from the threshold to the top of the zone (`max`,
 * else `warnTop`), or to the highest point when it is higher, so a host past the zone's top is in
 * it whole. None for a metric with no threshold.
 */
export function warnBand(
  metric: Pick<Metric, 'warnAbove' | 'max' | 'warnTop'>,
  values: number[]
): { from: number; to: number } | null {
  if (metric.warnAbove === undefined) return null;
  const top = metric.max ?? metric.warnTop ?? metric.warnAbove;
  return { from: metric.warnAbove, to: Math.max(top, rangeStats(values)?.max ?? top) };
}

const DAY_MS = 86_400_000;

/** The time between two labels of a Metrics chart's axis, by range: six or so labels a chart. */
const TICK_STEPS: [rangeMs: number, stepMs: number][] = [
  [300_000, 60_000],
  [900_000, 120_000],
  [1_800_000, 300_000],
  [3_600_000, 600_000],
  [21_600_000, 3_600_000],
  [DAY_MS, 10_800_000],
];

/**
 * The points of `times` the time axis labels: the first point of each step of the wall clock in
 * `timeZone` (every round 5 minutes over 30 minutes, every hour over 6 hours, each day over 7), so
 * the labels read as round times. The first point is labelled only when it falls on one. A label
 * sits on the first point at or after its round time, up to one step of the series later over a
 * day or a week; the tooltip says the point's own time.
 *
 * No label comes twice. A range that gains the hour of summer time holds a little more than the
 * range on the wall clock, so a weekday over 7 days, or an hour over 24, can start in it twice:
 * only the newest keeps its label, as in a range with no change.
 */
export function timeTicks(
  times: number[],
  rangeMs: number,
  timeZone: string | undefined
): number[] {
  const step = TICK_STEPS.find(([range]) => rangeMs <= range)?.[1] ?? DAY_MS;
  const ticks: number[] = [];
  let previous: number | undefined;
  for (const t of times) {
    const wall = wallClock(t, timeZone);
    const bucket = Math.floor(wall / step);
    if (previous === undefined ? wall % step === 0 : bucket !== previous) ticks.push(t);
    previous = bucket;
  }
  const named = new Set<string>();
  return ticks
    .reverse()
    .filter((t) => {
      const label = formatTick(t, rangeMs, timeZone);
      if (named.has(label)) return false;
      named.add(label);
      return true;
    })
    .reverse();
}

const offsets = new Map<string, Intl.DateTimeFormat>();

/** The zone's offset from UTC at `t`, as `GMT+1`: what tells apart two times of the same wall clock. */
function offsetOf(t: number, timeZone: string | undefined): string {
  const key = timeZone ?? '';
  let format = offsets.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'shortOffset', timeZone });
    offsets.set(key, format);
  }
  return format.formatToParts(t).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/**
 * The categories of a Metrics chart, one per point of `times`: the time as `formatAxis` writes it.
 * Across a change of daylight saving time the wall clock gives some times twice in the range (the
 * hour repeated at the change to winter time, or the first hour of a range that gains the hour of
 * summer time); those carry the zone's offset as well. No two points of a series on
 * `(start, end]`, as `queryRange` answers, share a category: the axis places a tick on the first
 * point of its category, and the tooltip says which of the two it is.
 */
export function axisCategories(
  times: number[],
  rangeMs: number,
  timeZone: string | undefined
): string[] {
  const plain = times.map((t) => formatAxis(t, rangeMs, timeZone));
  const count = new Map<string, number>();
  for (const c of plain) count.set(c, (count.get(c) ?? 0) + 1);
  return plain.map((c, i) => (count.get(c)! > 1 ? `${c} ${offsetOf(times[i]!, timeZone)}` : c));
}

const tickFormats = new Map<string, Intl.DateTimeFormat>();

/** A label of the time axis: `HH:MM` up to 24 hours, the weekday beyond, as `timeTicks` steps by day there. */
export function formatTick(t: number, rangeMs: number, timeZone: string | undefined): string {
  const byDay = rangeMs > DAY_MS;
  const key = `${byDay ? 'd' : 'm'}/${timeZone ?? ''}`;
  let format = tickFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(
      'en-GB',
      byDay
        ? { weekday: 'short', timeZone }
        : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }
    );
    tickFormats.set(key, format);
  }
  return format.format(t);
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
