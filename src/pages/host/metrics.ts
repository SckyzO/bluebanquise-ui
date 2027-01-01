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
    // The tile shows this range at least. The Metrics section keeps its scale fitted to the data.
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

/** The names of the thresholds in a chart's tooltip. */
const LIMIT_NAMES = { warning: 'Warning', critical: 'Critical' };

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

/** The thresholds as the dashed lines of a chart. */
export const limitLines = (limits: Limit[]) =>
  limits.map(({ level, at, intent }) => ({
    value: at,
    name: LIMIT_NAMES[level],
    intent,
    dashed: true,
  }));

/**
 * `format`, but for a threshold's own value, written with its decimals as the legend writes it: a
 * chart's tooltip has one format for its values and its thresholds.
 */
export function formatWithLimits(
  format: (v: number) => string,
  unit: string,
  limits: number[]
): (v: number) => string {
  return (v) => (limits.includes(v) ? `${v} ${unit}` : format(v));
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

/**
 * The most points a sparkline of the Overview draws: a longer series is averaged into as many
 * groups, so one sampled every 5 s reads as a trend and not as noise.
 */
export const SPARK_POINTS = 30;
