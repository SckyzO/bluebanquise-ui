// The time series of the world as Prometheus answers the range queries of the screens
// (GET /api/v1/query_range, a step of 5 s).
import type { ClusterMetricsWire, HostMetricsWire, PromQueryRangeResponse } from '../../data/wire';
import type { HostMetric, RangeQuery } from '../../data/range';
import { clusterSeries, hostSeries, type MetricStore } from '../metrics';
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

// The cluster queries are recording rules, so each result is named.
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
    clusterPowerW: matrix(
      { __name__: 'cluster:ipmi_dcmi_power_consumption_watts:sum' },
      clusterSeries(w, 'clusterPowerW')
    ),
    // sum(slurm_cpus_alloc) / sum(slurm_cpus_total), from the Slurm exporter
    cpuAllocRatio: matrix(
      { __name__: 'cluster:slurm_cpus_alloc:ratio' },
      clusterSeries(w, 'cpuAllocRatio')
    ),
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

export function hostMetrics(w: World, name: string): HostMetricsWire {
  const of = (metric: HostMetric) =>
    matrix({ __name__: HOST_QUERIES[metric], instance: name }, hostSeries(w, name, metric));
  return {
    cpu: of('cpu'),
    memory: of('memory'),
    temperature: of('temperature'),
    powerW: of('powerW'),
  };
}

/** A range query (query_range with the step of the query), answered as a one-series matrix. */
export function rangeMatrix(w: World, q: RangeQuery): PromQueryRangeResponse {
  const labels: Record<string, string> =
    q.metric === 'clusterPowerW'
      ? { __name__: 'cluster:ipmi_dcmi_power_consumption_watts:sum' }
      : { __name__: HOST_QUERIES[q.metric], instance: q.host ?? '' };
  return matrix(labels, rangeSeries(w, q));
}
