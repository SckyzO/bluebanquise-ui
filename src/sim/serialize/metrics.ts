// The time series of the world as Prometheus answers the range queries of the screens
// (GET /api/v1/query_range, a step of 5 s).
import type { PromQueryRangeResponse } from '../../data/wire';
import { HOST_SERIES } from '../../data/promql';
import { isClusterMetric, type RangeQuery } from '../../data/range';
import { DEFAULT_SERVICE_JOBS, HALF_HOUR_MS, HALF_HOURS } from '../../data/servicesDay';
import { alertsDay } from '../alertsDay';
import { rangeSeries } from '../history';
import type { World } from '../world';

// A sample is a string; a value with no sample is "NaN". Rounded as a scrape would not be, to keep
// the answers short.
const sample = ([t, v]: [number, number]): [number, string] => [
  t / 1000,
  Number.isNaN(v) ? 'NaN' : String(Math.round(v * 1000) / 1000),
];

function matrix(
  metric: Record<string, string>,
  points: [number, number][]
): PromQueryRangeResponse {
  return {
    status: 'success',
    data: { resultType: 'matrix', result: [{ metric, values: points.map(sample) }] },
  };
}

/** A range query (query_range with the step of the query), answered as a one-series matrix. */
export function rangeMatrix(w: World, q: RangeQuery): PromQueryRangeResponse {
  const labels: Record<string, string> = isClusterMetric(q.metric)
    ? {}
    : { __name__: HOST_SERIES[q.metric], instance: q.host ?? '' };
  return matrix(labels, rangeSeries(w, q));
}

/** The answer to `alertsDayQuery` over the 24 hours before `end`: no point where a severity has none. */
export function alertsDayMatrix(w: World, end: number): PromQueryRangeResponse {
  const day = alertsDay(w, end);
  const series = (['critical', 'warning', 'info'] as const).map((severity) => ({
    metric: { severity },
    values: day
      .map((hour): [number, number] => [hour.end, hour.counts![severity]])
      .filter(([, count]) => count > 0)
      .map(sample),
  }));
  const ran = { metric: {}, values: day.map((hour) => sample([hour.end, 0])) };
  return {
    status: 'success',
    data: {
      resultType: 'matrix',
      result: [...series.filter(({ values }) => values.length > 0), ran],
    },
  };
}

/** The scrape jobs of the demo that measure a service: those of the reference configuration. */
const SCRAPED = Object.values(DEFAULT_SERVICE_JOBS).filter((job) => job !== null);

/**
 * The answer to `servicesDayQuery` over the 24 hours before `end`: each job up, and no point for a
 * half hour that Prometheus spent stopped.
 */
export function servicesDayMatrix(
  w: World,
  jobs: readonly string[],
  end: number
): PromQueryRangeResponse {
  const values = Array.from(
    { length: HALF_HOURS },
    (_, i) => end - (HALF_HOURS - 1 - i) * HALF_HOUR_MS
  )
    .filter((to) => !w.prometheusStops.some((s) => s.from <= to - HALF_HOUR_MS && s.to >= to))
    .map((to) => sample([to, 1]));
  const result = SCRAPED.filter((job) => values.length > 0 && jobs.includes(job)).map((job) => ({
    metric: { job },
    values,
  }));
  return { status: 'success', data: { resultType: 'matrix', result } };
}
