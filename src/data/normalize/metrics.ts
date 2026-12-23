// Prometheus range queries → time series.
import type { Series, Snapshot } from '../model';
import type { PromQueryRangeResponse } from '../wire';
import type { Part, WireParts } from './parts';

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

// A query that found nothing (a cluster with no GPU) or never answered: always this one series.
const NO_SERIES: Series = { name: '', points: [] };

// The same answers give the same series, and the same pair of them, so a screen that reads them
// does not see a change when nothing was added. The pairs are kept by their two series.
const normalized = new WeakMap<PromQueryRangeResponse, Series>();
const pairs = new WeakMap<Series, WeakMap<Series, Snapshot['metrics']>>();

// The queries of the screens each select one series.
function single({ data }: Part<PromQueryRangeResponse>): Series {
  if (data === null) return NO_SERIES;
  let series = normalized.get(data);
  if (series === undefined) {
    series = fromPromRange(data)[0] ?? NO_SERIES;
    normalized.set(data, series);
  }
  return series;
}

export function fromClusterMetrics(parts: WireParts['metrics']): Snapshot['metrics'] {
  const cpuAllocRatio = single(parts.cpuAllocRatio);
  const gpuAllocRatio = single(parts.gpuAllocRatio);
  let byGpu = pairs.get(cpuAllocRatio);
  if (byGpu === undefined) {
    byGpu = new WeakMap();
    pairs.set(cpuAllocRatio, byGpu);
  }
  let metrics = byGpu.get(gpuAllocRatio);
  if (metrics === undefined) {
    metrics = { cpuAllocRatio, gpuAllocRatio };
    byGpu.set(gpuAllocRatio, metrics);
  }
  return metrics;
}
