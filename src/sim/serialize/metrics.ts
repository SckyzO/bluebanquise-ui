// The time series of the world as Prometheus answers the range queries of the screens
// (GET /api/v1/query_range, a step of 5 s).
import type { ClusterMetricsWire, PromQueryRangeResponse } from '../../data/wire';
import { isClusterMetric, type HostMetric, type RangeQuery } from '../../data/range';
import { clusterSeries, type MetricStore } from '../metrics';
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

// The answers do not change between two samples: the last one is kept until the next sample.
const answered = new WeakMap<MetricStore, { samples: number; wire: ClusterMetricsWire }>();

// The power and the two allocation ratios are the answers of an expression, which carries no name;
// the powered-on count is a recording rule, so its result is named.
export function clusterMetrics(w: World): ClusterMetricsWire {
  const kept = answered.get(w.metrics);
  if (kept?.samples === w.metrics.samples) return kept.wire;
  const wire = clusterAnswers(w);
  answered.set(w.metrics, { samples: w.metrics.samples, wire });
  return wire;
}

function clusterAnswers(w: World): ClusterMetricsWire {
  return {
    // sum(ipmi_dcmi_power_consumption_watts)
    clusterPowerW: matrix({}, clusterSeries(w, 'clusterPowerW')),
    // sum(slurm_cpus_alloc) / sum(slurm_cpus_total), from the Slurm exporter
    cpuAllocRatio: matrix({}, clusterSeries(w, 'cpuAllocRatio')),
    // sum(slurm_gpus_alloc) / sum(slurm_gpus_total), empty on a cluster with no GPU
    gpuAllocRatio: matrix({}, clusterSeries(w, 'gpuAllocRatio')),
    // count(ipmi_chassis_power_state == 1)
    poweredOn: matrix(
      { __name__: 'cluster:ipmi_chassis_power_state:count' },
      clusterSeries(w, 'poweredOn')
    ),
  };
}

// The queries of a host page, each with `instance="<name>"`.
const HOST_QUERIES: Record<HostMetric, string> = {
  cpu: 'node_load1',
  memory: 'instance:node_memory_used:percent',
  temperature: 'node_hwmon_temp_celsius',
  powerW: 'ipmi_dcmi_power_consumption_watts',
};

/** A range query (query_range with the step of the query), answered as a one-series matrix. */
export function rangeMatrix(w: World, q: RangeQuery): PromQueryRangeResponse {
  const labels: Record<string, string> = isClusterMetric(q.metric)
    ? {}
    : { __name__: HOST_QUERIES[q.metric], instance: q.host ?? '' };
  return matrix(labels, rangeSeries(w, q));
}
