// What the demo's Prometheus answers to a query that BBUI did not write, now and over the past. It has
// no PromQL engine: it reads one series of the charts, with its matchers, and the highest of it by
// host.
import { matches, parseMatchers, type AlertMatcher } from '../data/matchers';
import { GPU_SERIES, HOST_SERIES } from '../data/promql';
import { isGpuMetric, type GpuMetric, type HostMetric } from '../data/range';
import { TRIAL_RANGE_MS, TRIAL_STEP_MS, type ProbeQuery } from '../data/trial';
import type { PromQueryRangeResponse, PromQueryResponse } from '../data/wire';
import { gpuRangeSeries, measuredSince, rangeSeries } from './history';
import { SAMPLE_MS, seriesKey } from './metrics';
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

// What JavaScript's regexes read and Prometheus' (RE2) refuse: a look around, a group named again, a
// class that is empty or holds all, and the escapes of a character by its number or its key.
const NOT_RE2 = /^(?:\\[^1-9ck]|[^\\])*?(?:\(\?<?[=!]|\\[1-9ck]|\[\^?\]|\\u)/s;

/** Prometheus takes the name of a series once, and regexes that it can read. */
const isRefused = ({ name, op, value }: AlertMatcher): boolean =>
  name === '__name__' || ((op === '=~' || op === '!~') && NOT_RE2.test(value));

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
  if (metric === undefined || matchers === null || matchers.some(isRefused)) {
    throw new DemoQueryError();
  }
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

/** One series of a host, with its points on the steps of a window. */
type Drawn = { labels: Record<string, string>; points: [t: number, value: number][] };

function drawn(
  w: World,
  h: SimHost,
  q: DemoQuery,
  window: { start: number; end: number; stepMs: number }
): Drawn[] {
  const { metric, matchers } = q;
  const labels = labelsOf(w, h, q);
  const host = h.inv.name;
  if (!isGpuMetric(metric)) {
    return matches(matchers, labels)
      ? [{ labels, points: rangeSeries(w, { metric, host, ...window }) }]
      : [];
  }
  return Array.from({ length: h.group.gpus }, (_, gpu) => gpu).flatMap((gpu) => {
    const own = { ...labels, ...gpuLabels(gpu) };
    return matches(matchers, own)
      ? [{ labels: own, points: gpuRangeSeries(w, { metric, host, ...window }, gpu) }]
      : [];
  });
}

/** The highest value of each host at each time, and the labels that `max by (host)` leaves. */
function highestOf(series: Drawn[], host: string): Drawn[] {
  const highest = new Map<number, number>();
  for (const [t, v] of series.flatMap(({ points }) => points)) {
    if (!Number.isNaN(v)) highest.set(t, Math.max(v, highest.get(t) ?? -Infinity));
  }
  return highest.size === 0 ? [] : [{ labels: { host }, points: [...highest] }];
}

/** The series of `query` on a host at `t`, one value each; one with no value is left out. */
function seriesAt(w: World, h: SimHost, q: DemoQuery, t: number): Drawn[] {
  // The exporters of a host answer while it runs, read at the world's present as in `gpuNow`. The
  // power comes from its BMC.
  if (q.metric !== 'powerW' && !hostRuns(w, h)) return [];
  const all = drawn(w, h, q, { start: t - SAMPLE_MS, end: t, stepMs: SAMPLE_MS });
  const valued = all.flatMap(({ labels, points }) => {
    const last = points.at(-1);
    return last === undefined || Number.isNaN(last[1]) ? [] : [{ labels, points: [last] }];
  });
  return q.highest ? highestOf(valued, h.inv.name) : valued;
}

/**
 * The values of `query` at `t`, by host, among `hosts`: from the samples the charts draw, in the unit
 * of the series. A host with no value is left out. Whether a host runs is read now, not at `t`:
 * `demoPast` reads the past. Throws a DemoQueryError for a query it cannot read.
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
    const values = seriesAt(w, h, q, t).map(({ points }) => points[0]![1]);
    if (values.length > 0) found.set(h.inv.name, values);
  }
  return found;
}

const sample = (v: number): string => String(Math.round(v * 1e6) / 1e6);

/** `GET /api/v1/query` with `query`, as `demoValues` reads it. */
export function demoVector(
  w: World,
  query: string,
  t: number,
  hosts: readonly SimHost[]
): PromQueryResponse {
  const q = readQuery(query);
  const result = hosts.flatMap((h) =>
    seriesAt(w, h, q, t).map(({ labels, points }) => ({
      metric: q.highest ? labels : { __name__: q.series, ...labels },
      value: [t / 1000, sample(points[0]![1])] as [number, string],
    }))
  );
  return { status: 'success', data: { resultType: 'vector', result } };
}

/**
 * Whether a host had power at a time: with none it uses no memory at all, where its other series
 * read 0 or the temperature of the room. One off since the world was made has no other past.
 */
function hadPower(w: World, host: string): (t: number) => boolean {
  const oldest = measuredSince(w, 'memory', host);
  const before = (w.metrics.scales.get(seriesKey('memory', host))?.max ?? 0) > 0;
  return (t) => {
    if (t < oldest) return before;
    const at = { metric: 'memory', host, start: t - SAMPLE_MS, end: t, stepMs: SAMPLE_MS } as const;
    return (rangeSeries(w, at).at(-1)?.[1] ?? 0) > 0;
  };
}

/** The two answers to the questions about the past of a query. */
export type DemoPast = { points: PromQueryRangeResponse; failed: PromQueryResponse };

/** How many hosts a step of `demoPast` reads: about 10 ms of work. */
const PAST_HOSTS = 64;

/**
 * What `trialPastQuery` and `trialFailedQuery` ask, on `hosts` over the 7 days before `end`. It yields
 * now and then: thousands of hosts take a second or more, and the page must go on meanwhile. Throws
 * a DemoQueryError for a query it cannot read.
 */
export function* demoPast(
  w: World,
  { query, side, threshold }: ProbeQuery,
  end: number,
  hosts: readonly SimHost[]
): Generator<void, DemoPast> {
  const q = readQuery(query);
  const isAbove = side === 'above';
  const window = { start: end - TRIAL_RANGE_MS, end, stepMs: TRIAL_STEP_MS };
  const furthest = new Map<number, number>();
  const failed: PromQueryResponse['data']['result'] = [];
  for (const [i, h] of hosts.entries()) {
    if (i > 0 && i % PAST_HOSTS === 0) yield;
    const host = h.inv.name;
    const all = drawn(w, h, q, window);
    const ran = q.metric === 'powerW' ? () => true : hadPower(w, host);
    for (const { labels, points } of q.highest ? highestOf(all, host) : all) {
      let count = 0;
      for (const [t, v] of points) {
        if (Number.isNaN(v) || !ran(t)) continue;
        if (isAbove ? v > threshold : v < threshold) count++;
        const had = furthest.get(t) ?? v;
        furthest.set(t, isAbove ? Math.max(had, v) : Math.min(had, v));
      }
      if (count > 0) failed.push({ metric: labels, value: [end / 1000, String(count)] });
    }
  }
  const values = [...furthest]
    .sort(([a], [b]) => a - b)
    .map(([t, v]): [number, string] => [t / 1000, sample(v)]);
  return {
    points: {
      status: 'success',
      data: { resultType: 'matrix', result: values.length === 0 ? [] : [{ metric: {}, values }] },
    },
    failed: { status: 'success', data: { resultType: 'vector', result: failed } },
  };
}
