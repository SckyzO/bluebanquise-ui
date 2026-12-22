// Prometheus range queries → time series.
import type { Series, Snapshot } from '../model';
import type { ClusterMetricsWire, PromQueryRangeResponse } from '../wire';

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

// The queries of the screens each select one series: a result with none (an unknown host) is an
// empty series.
const single = (r: PromQueryRangeResponse): Series =>
  fromPromRange(r)[0] ?? { name: '', points: [] };

// The same answer gives the same series object, so a screen that reads the series does not see a
// change when nothing was added.
const normalized = new WeakMap<ClusterMetricsWire, Snapshot['metrics']>();

export function fromClusterMetrics(wire: ClusterMetricsWire): Snapshot['metrics'] {
  let metrics = normalized.get(wire);
  if (metrics === undefined) {
    metrics = {
      cpuAllocRatio: single(wire.cpuAllocRatio),
      gpuAllocRatio: single(wire.gpuAllocRatio),
    };
    normalized.set(wire, metrics);
  }
  return metrics;
}
