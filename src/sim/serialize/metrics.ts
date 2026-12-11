// The time series of the world as Prometheus answers the range queries of the screens
// (GET /api/v1/query_range, a step of 5 s).
import type { ClusterMetricsWire, HostMetricsWire, PromQueryRangeResponse } from '../../data/wire';
import { clusterSeries, hostSeries, type HostMetric, type MetricStore } from '../metrics';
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

/** The queries of a host page, each with `instance="<name>"`. */
export function hostMetrics(w: World, name: string): HostMetricsWire {
  const of = (__name__: string, metric: HostMetric) =>
    matrix({ __name__, instance: name }, hostSeries(w, name, metric));
  return {
    cpu: of('node_load1', 'cpu'),
    memory: of('instance:node_memory_used:percent', 'memory'),
    temperature: of('node_hwmon_temp_celsius', 'temperature'),
    powerW: of('ipmi_dcmi_power_consumption_watts', 'powerW'),
  };
}
