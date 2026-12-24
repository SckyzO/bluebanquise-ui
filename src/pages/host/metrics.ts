import { formatAxis } from '../../app/time';
import { wallClock } from '../../data/day';
import type { HostMetric } from '../../data/range';
import type { Thresholds } from '../../data/thresholds';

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
  /** The unit of its thresholds, for a metric the alert rules can set some on. */
  unit?: string;
  /**
   * The scale of the Overview tile, when the metric's own does not hold its thresholds: a sparkline
   * leaves out a reference line outside its scale. A threshold or a value beyond it widens it.
   */
  tileScale?: { min: number; max: number };
  /**
   * The step the Metrics section's value axis starts on, under the lowest point, for a metric with
   * no `min`: from 0, its line would be flat.
   */
  axisStep?: number;
  /**
   * The top of the zones the Metrics section tints, for a metric with no `max`, while its thresholds
   * are under it.
   */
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
    unit: '%',
  },
  {
    key: 'temperature',
    title: 'Temperature',
    format: (v) => `${v.toFixed(0)} °C`,
    empty: 'No sample',
    unit: '°C',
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

/** A threshold as a chart draws it: where, in which colour, and how the page writes it. */
export type Limit = {
  level: 'warning' | 'critical';
  intent: 'warning' | 'danger';
  at: number;
  /** "warning 90 %", with the decimals of the rule: a value is rounded, not its threshold. */
  text: string;
};

/** The thresholds of a metric's chart, the warning first; none while they are not known. */
export function limitsOf(metric: Pick<Metric, 'unit'>, thresholds: Thresholds | null): Limit[] {
  const levels = [
    { level: 'warning', intent: 'warning' },
    { level: 'critical', intent: 'danger' },
  ] as const;
  return levels.flatMap(({ level, intent }) => {
    const at = thresholds?.[level]?.at;
    return at === undefined ? [] : [{ level, intent, at, text: `${level} ${at} ${metric.unit}` }];
  });
}

/**
 * The scale of a metric's Overview tile: its own `tileScale`, or the metric's `min` and `max`,
 * widened to hold the highest of `lines`.
 */
export function tileScaleOf(metric: Metric, lines: number[]): { min?: number; max?: number } {
  const { min, max } = metric.tileScale ?? metric;
  return { min, max: max === undefined ? undefined : Math.max(max, ...lines) };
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
 * The lines count as points, so a host that runs past them still has them on the chart.
 */
export function axisFloor(
  metric: Pick<Metric, 'min' | 'axisStep'>,
  values: number[],
  lines: number[]
): number {
  if (metric.min !== undefined) return metric.min;
  const stats = rangeStats(values);
  if (metric.axisStep === undefined || stats === null) return 0;
  const step = metric.axisStep;
  const lowest = Math.min(stats.min, ...lines);
  return Math.max(0, Math.floor(lowest / step) * step - step);
}

/**
 * The zones a chart tints: amber from the warning to the critical, red from the critical to the top.
 * The top is the metric's `max`. Without one, it is `warnTop`, or one `axisStep` above the highest
 * threshold when that one is not under `warnTop`; or else the highest point when it is higher, so a
 * host that runs past the top is in the zone whole.
 */
export function bands(
  metric: Pick<Metric, 'max' | 'warnTop' | 'axisStep'>,
  values: number[],
  { warning, critical }: { warning: number | null; critical: number | null }
): { from: number; to: number; intent: 'warning' | 'danger' }[] {
  const highest = Math.max(warning ?? -Infinity, critical ?? -Infinity);
  const { warnTop = -Infinity, axisStep = 0 } = metric;
  const zoneTop = warnTop > highest ? warnTop : highest + axisStep;
  const top = metric.max ?? Math.max(zoneTop, rangeStats(values)?.max ?? -Infinity);
  const amberTop = critical ?? top;
  return [
    ...(warning !== null && warning < amberTop
      ? [{ from: warning, to: amberTop, intent: 'warning' as const }]
      : []),
    ...(critical !== null && critical < top
      ? [{ from: critical, to: top, intent: 'danger' as const }]
      : []),
  ];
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
