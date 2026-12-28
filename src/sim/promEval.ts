// What the demo's Prometheus answers to a query that BBUI did not write. It has no PromQL engine: it
// reads one series of the charts, with its matchers, and the highest of it by host.
import { matches, parseMatchers, type AlertMatcher } from '../data/matchers';
import { GPU_SERIES, HOST_SERIES } from '../data/promql';
import { isGpuMetric, type GpuMetric, type HostMetric } from '../data/range';
import { gpuRangeSeries, rangeSeries } from './history';
import { SAMPLE_MS } from './metrics';
import { hostRuns } from './power';
import { targetLabels } from './rules';
import { gpuLabels } from './serialize/gpus';
import type { SimHost, World } from './world';

/** A query the demo cannot read. */
export class DemoQueryError extends Error {
  override name = 'DemoQueryError';
  constructor() {
    super('The demo reads a single series, or max by (host) of it.');
  }
}

const METRICS: ReadonlyMap<string, HostMetric | GpuMetric> = new Map([
  ...(Object.entries(HOST_SERIES) as [HostMetric, string][]).map(
    ([metric, name]) => [name, metric] as const
  ),
  ...(Object.entries(GPU_SERIES) as [GpuMetric, { name: string }][]).map(
    ([metric, { name }]) => [name, metric] as const
  ),
]);

const HIGHEST = /^\s*max\s+by\s*\(\s*host\s*\)\s*\((.*)\)\s*$/s;
const SELECTOR = /^\s*([a-zA-Z_:][\w:]*)\s*(?:\{(.*)\}\s*)?$/s;

type DemoQuery = {
  series: string;
  metric: HostMetric | GpuMetric;
  matchers: AlertMatcher[];
  /** Whether it keeps the highest value of each host. */
  highest: boolean;
};

function readQuery(query: string): DemoQuery {
  const inside = HIGHEST.exec(query)?.[1];
  const [, series, braces = ''] = SELECTOR.exec(inside ?? query) ?? [];
  const metric = METRICS.get(series);
  const matchers = braces.trim() === '' ? [] : parseMatchers(braces);
  if (metric === undefined || matchers === null) throw new DemoQueryError();
  return { series, metric, matchers, highest: inside !== undefined };
}

// The labels of the target that gives the series, as the lab names them (lab/render/prometheus.ts).
function labelsOf(w: World, h: SimHost, { series, metric }: DemoQuery): Record<string, string> {
  const { name, group, hw } = h.inv;
  const labels = targetLabels(w, name, series);
  if (isGpuMetric(metric)) {
    return { ...labels, job: `${group}_dcgm_exporter`, instance: `${name}:9400` };
  }
  return metric === 'powerW' ? { ...labels, job: `ipmi_${hw}`, instance: `${name}-bmc` } : labels;
}

function valuesOf(w: World, h: SimHost, q: DemoQuery, t: number): number[] {
  const { metric, matchers } = q;
  // The exporters of a host answer while it runs, read at the world's present as in `gpuNow`. The
  // power comes from its BMC.
  if (metric !== 'powerW' && !hostRuns(w, h)) return [];
  const labels = labelsOf(w, h, q);
  const host = h.inv.name;
  const at = { host, start: t - SAMPLE_MS, end: t, stepMs: SAMPLE_MS };
  const series = isGpuMetric(metric)
    ? Array.from({ length: h.group.gpus }, (_, gpu) => gpu)
        .filter((gpu) => matches(matchers, { ...labels, ...gpuLabels(gpu) }))
        .map((gpu) => gpuRangeSeries(w, { metric, ...at }, gpu))
    : matches(matchers, labels)
      ? [rangeSeries(w, { metric, ...at })]
      : [];
  const values = series.flatMap((points) => points.slice(-1).map(([, v]) => v));
  return values.filter((v) => !Number.isNaN(v));
}

/**
 * The values of `query` at `t`, by host, among `hosts`: from the samples the charts draw, in the unit
 * of the series. A host with no value is left out. Whether a host runs is read now, not at `t`: a
 * trial of the past reads `rangeSeries`. Throws a DemoQueryError for a query it cannot read.
 */
export function demoValues(
  w: World,
  query: string,
  t: number,
  hosts: readonly SimHost[] = w.hosts
): Map<string, number[]> {
  const q = readQuery(query);
  const found = new Map<string, number[]>();
  for (const h of hosts) {
    const values = valuesOf(w, h, q, t);
    if (values.length > 0) found.set(h.inv.name, q.highest ? [Math.max(...values)] : values);
  }
  return found;
}
