// Prometheus range queries → time series.
import type { AlertsHour, Series } from '../model';
import { HALF_HOUR_MS, HALF_HOURS, type JobsDay } from '../servicesDay';
import type { PromQueryRangeResponse } from '../wire';
import { severityOf } from './alerts';

/**
 * The series of one result, times in ms. A sample is a string, so `NaN` and `+Inf` come as values:
 * they are dropped, a chart has no point for them. Points are sorted by time.
 */
export function seriesOf(name: string, values: [number, string][]): Series {
  return {
    name,
    points: values
      .map(([seconds, v]) => ({ t: Math.round(seconds * 1000), v: Number(v) }))
      .filter((p) => Number.isFinite(p.v))
      .sort((a, b) => a.t - b.t),
  };
}

/** One series per result. */
export function fromPromRange(r: PromQueryRangeResponse): Series[] {
  return r.data.result.map(({ metric, values }) => seriesOf(metric.__name__ ?? '', values));
}

const HOUR_S = 3600;
const HOURS = 24;

/** The answer to `alertsDayQuery` for the 24 hours that end at `end`, in ms. */
export function fromAlertsDay(r: PromQueryRangeResponse, end: number): AlertsHour[] {
  const hours = Array.from({ length: HOURS }, (_, i): AlertsHour => ({
    end: end - (HOURS - 1 - i) * HOUR_S * 1000,
    counts: null,
  }));
  for (const { metric, values } of r.data.result) {
    const severity = severityOf(metric);
    for (const [seconds, value] of values) {
      const hour = hours[HOURS - 1 - Math.round((end / 1000 - seconds) / HOUR_S)];
      if (hour === undefined) continue;
      hour.counts ??= { critical: 0, warning: 0, info: 0 };
      hour.counts[severity] += Number(value);
    }
  }
  return hours;
}

/** The answer to `servicesDayQuery` for the 48 half hours that end at `end`, in ms. */
export function fromServicesDay(r: PromQueryRangeResponse, end: number): JobsDay {
  const up = new Map<string, (boolean | null)[]>();
  for (const { metric, values } of r.data.result) {
    const marks = new Array<boolean | null>(HALF_HOURS).fill(null);
    for (const [seconds, value] of values) {
      const i = HALF_HOURS - 1 - Math.round((end - seconds * 1000) / HALF_HOUR_MS);
      if (i in marks) marks[i] = Number(value) === 1;
    }
    up.set(metric.job ?? '', marks);
  }
  return { end, up };
}
