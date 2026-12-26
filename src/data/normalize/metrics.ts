// Prometheus range queries → time series.
import type { Series } from '../model';
import type { PromQueryRangeResponse } from '../wire';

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
