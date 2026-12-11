// Prometheus range queries → time series.
import type { HostDetail, Series, Snapshot } from '../model';
import type { ClusterMetricsWire, HostMetricsWire, PromQueryRangeResponse } from '../wire';

/**
 * One series per result, times in ms. A sample is a string, so `NaN` and `+Inf` come as values:
 * they are dropped, a chart has no point for them. Points are sorted by time.
 */
export function fromPromRange(r: PromQueryRangeResponse): Series[] {
  return r.data.result.map(({ metric, values }) => ({
    name: metric.__name__ ?? '',
    points: values
      .map(([seconds, v]) => ({ t: Math.round(seconds * 1000), v: Number(v) }))
      .filter((p) => Number.isFinite(p.v))
      .sort((a, b) => a.t - b.t),
  }));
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
      clusterPowerW: single(wire.clusterPowerW),
      cpuAllocRatio: single(wire.cpuAllocRatio),
      poweredOn: single(wire.poweredOn),
    };
    normalized.set(wire, metrics);
  }
  return metrics;
}

export function fromHostMetrics(wire: HostMetricsWire): HostDetail['metrics'] {
  return {
    cpu: single(wire.cpu),
    memory: single(wire.memory),
    temperature: single(wire.temperature),
    powerW: single(wire.powerW),
  };
}
