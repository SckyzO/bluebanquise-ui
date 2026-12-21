// What Prometheus would hold about the world: the cluster series and the series of every host,
// sampled every 5 s. Values follow the world (power, Slurm allocation, a failing GPU); the noise
// is a hash of (host, metric, time), so reading or sampling them never draws from `w.rand`.
//
// Memory is bounded by the rings below, allocated once with the world:
//   cluster: 4 × 360 doubles (time and three series)                      ≈ 12 KB
//   hosts:   4 series × 180 samples × 4 B (float32) per host, about 450 hosts ≈ 1.3 MB
import type { HostMetric } from '../data/range';
import { powered } from './power';
import type { SimHost, Step, World } from './world';

/** Seconds between two samples, as the scrape-and-record interval of the demo. */
const SAMPLE_MS = 5000;
/** 30 minutes of cluster samples. */
const CLUSTER_POINTS = 360;
/** 15 minutes of samples per host. */
const HOST_POINTS = 180;

type ClusterMetric = 'clusterPowerW' | 'cpuAllocRatio' | 'gpuAllocRatio';
// In the order of a host's rings.
const HOST_METRICS: readonly HostMetric[] = ['cpu', 'memory', 'temperature', 'powerW'];

/** The rings of the world's metrics. Sample `n` is at slot `n % capacity`. */
export interface MetricStore {
  /** Samples taken so far, the backfilled ones included. */
  samples: number;
  /** Time of each sample, ms since 1970. */
  times: Float64Array;
  cluster: Record<ClusterMetric, Float64Array>;
  /** Slot of host `i`, metric `m`, sample `s`: `(i * 4 + m) * HOST_POINTS + (s % HOST_POINTS)`. */
  hosts: Float32Array;
  /** Host index by name. */
  index: Map<string, number>;
  /**
   * The scale of each series as backfilled when the world was made, by `seriesKey`: what its
   * generated past is drawn on. Null for a series with no sample, which has no past to generate.
   */
  scales: Map<string, SeriesScale | null>;
}

export interface SeriesScale {
  min: number;
  max: number;
  mean: number;
}

/** The key of a series in `MetricStore.scales`. */
export const seriesKey = (metric: string, host: string | undefined): string =>
  `${metric}/${host ?? ''}`;

function scaleOf(values: number[]): SeriesScale | null {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return null;
  return {
    min: Math.min(...finite),
    max: Math.max(...finite),
    mean: finite.reduce((a, b) => a + b, 0) / finite.length,
  };
}

export function createMetricStore(hosts: readonly SimHost[]): MetricStore {
  return {
    samples: 0,
    times: new Float64Array(CLUSTER_POINTS),
    cluster: {
      clusterPowerW: new Float64Array(CLUSTER_POINTS),
      cpuAllocRatio: new Float64Array(CLUSTER_POINTS),
      gpuAllocRatio: new Float64Array(CLUSTER_POINTS),
    },
    hosts: new Float32Array(hosts.length * HOST_METRICS.length * HOST_POINTS),
    index: new Map(hosts.map((h, i) => [h.inv.name, i])),
    scales: new Map(),
  };
}

// A number in [0, 1) from three integers (a murmur-style finalizer): the same inputs give the same
// number whenever and however often it is asked.
export function hash(a: number, b: number, c: number): number {
  let h =
    Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const MIN = 60_000;
const sine = (t: number, periodMs: number, phase: number) =>
  Math.sin((2 * Math.PI * t) / periodMs + phase);

// Terms shared by every host of a kind, functions of the time alone: the batch jobs of the compute
// nodes start and end in waves, the GPU jobs swing harder. Both are in [-1, 1] about, so the
// cluster sum moves visibly while each host stays a plausible reading.
const jobWave = (t: number) => 0.6 * sine(t, 9.5 * MIN, 0.4) + 0.4 * sine(t, 3.1 * MIN, 1.3);
const gpuWave = (t: number) =>
  0.5 * sine(t, 6.3 * MIN, 0.7) +
  0.3 * sine(t, 1.7 * MIN, 2.1) +
  0.4 * (hash(7, 7, Math.floor(t / 20_000)) * 2 - 1);

/**
 * Memory used, in percent, by a host out of memory: 3 % available, under both HostOutOfMemory
 * thresholds. One value, with no noise: predict_linear on it never falls, so
 * HostMemoryWillExhaustIn4Hours stays quiet however few samples a fresh Prometheus holds.
 */
export const OUT_OF_MEMORY_USED = 97;

/**
 * How loaded the host is, in [0, 1]: the allocation of a Slurm node, 0.35 on a login host, 0.12 on
 * the others. `shift` is the backfill's drift of the allocation.
 */
export function loadRatio(h: SimHost, shift = 0): number {
  if (h.slurm === null) return h.group.id === 'fn_login' ? 0.35 : 0.12;
  return Math.min(
    1,
    Math.max(
      0,
      // The backfill's wander is jobs starting and ending: a node with none, or out of
      // production, has nothing to wander.
      h.slurm.alloc / h.slurm.cpus +
        (h.slurm.alloc > 0 && !h.slurm.drain && !h.slurm.down ? shift : 0)
    )
  );
}

/**
 * The four host series at `t`, in HOST_METRICS order; the power is NaN while the BMC is mute. A
 * host without power (`powered`) has no load and no memory used, and its chassis is at the room's
 * temperature.
 */
export function hostSample(
  h: SimHost,
  i: number,
  t: number,
  shift: number
): [number, number, number, number] {
  const s = Math.floor(t / 1000);
  const u = (m: number) => hash(i, m, s); // [0, 1)
  const n = (m: number) => u(m) - 0.5;
  const watts = (v: number) => (h.power.state === 'bmc' ? NaN : v);
  if (!powered(h)) return [0, 0, 23 + n(2), watts(0)];
  const gpus = h.group.gpus > 0;
  const login = h.group.id === 'fn_login';
  const r = loadRatio(h, shift);
  const load =
    h.slurm !== null
      ? r * h.slurm.cpus * (0.9 + u(0) * 0.12)
      : login
        ? 6 + u(0) * 12
        : 0.6 + u(0) * 2.4;
  // Memory used, in percent: a base per host and what the jobs take. A full node stays under 75 %,
  // clear of the production rules: HostOutOfMemory fires under 10 % available, and
  // HostMemoryWillExhaustIn4Hours under 20 % on a falling trend, which a job starting gives.
  // A host out of memory (c288 in the baseline) uses OUT_OF_MEMORY_USED from the time it ran out,
  // whatever its jobs take.
  const memBase = 18 + hash(i, 9, 0) * 22;
  const outOfMemory = h.outOfMemorySince !== null && t >= h.outOfMemorySince;
  const mem = outOfMemory
    ? OUT_OF_MEMORY_USED
    : Math.min(98, Math.max(2, memBase + r * 33 + n(1) * 3));
  // A GPU that fails its probe runs hot, and one a scenario heats runs as hot as it says.
  const boost = Math.max(h.heat, 'gpu_nvidia' in h.faults ? 22 : 0);
  const temp = (gpus ? 33 + r * 28 : 38 + r * 30) + n(2) * 2 + boost;
  const base = gpus ? 900 + r * 3700 : h.slurm !== null ? 320 + r * 560 : 420 + u(3) * 60;
  const swing = gpus ? 1 + 0.1 * gpuWave(t) : h.slurm !== null ? 1 + 0.05 * jobWave(t) : 1;
  return [load, mem, temp, watts(base * swing + n(4) * 30)];
}

// How far the allocation ratio of the Slurm nodes was from today's at `t`, in the backfill: the
// scheduler wanders by about a point as jobs start and end. Zero at `now`, so the history joins the
// live value without a jump.
const allocDrift = (t: number) =>
  0.012 * sine(t, 13 * MIN, 0.9) + 0.004 * (hash(5, 5, Math.floor(t / 30_000)) * 2 - 1);

// The same for the GPUs of the GPU nodes, on its own slow sines and its own hash: the GPU jobs are
// fewer and longer, and the GPU curve is not the CPU one moved.
const gpuDrift = (t: number) =>
  0.02 * sine(t, 9 * MIN, 2.1) +
  0.012 * sine(t, 23 * MIN, 0.4) +
  0.005 * (hash(6, 7, Math.floor(t / 30_000)) * 2 - 1);

// Takes the sample at `t`: every host, then the cluster sums. `shift` is the backfill's drift of the
// CPUs, `gpuShift` the one of the GPUs.
function sample(w: World, t: number, shift = 0, gpuShift = 0): void {
  const m = w.metrics;
  const s = m.samples++;
  const slot = s % CLUSTER_POINTS;
  let watts = 0;
  let alloc = 0;
  let cpus = 0;
  let gpuAlloc = 0;
  let gpus = 0;
  w.hosts.forEach((h, i) => {
    const values = hostSample(h, i, t, shift);
    values.forEach((v, k) => {
      m.hosts[(i * HOST_METRICS.length + k) * HOST_POINTS + (s % HOST_POINTS)] = v;
    });
    // The IPMI sum has nothing for a BMC that does not answer.
    watts += Number.isNaN(values[3]) ? 0 : values[3];
    if (h.slurm !== null) {
      alloc += Math.min(h.slurm.cpus, Math.max(0, h.slurm.alloc + shift * h.slurm.cpus));
      cpus += h.slurm.cpus;
      gpuAlloc += Math.min(h.slurm.gpus, Math.max(0, h.slurm.gpuAlloc + gpuShift * h.slurm.gpus));
      gpus += h.slurm.gpus;
    }
  });
  m.times[slot] = t;
  m.cluster.clusterPowerW[slot] = watts;
  m.cluster.cpuAllocRatio[slot] = cpus === 0 ? 0 : alloc / cpus;
  // sum(slurm_gpus_alloc) / sum(slurm_gpus_total) divides 0 by 0 on a cluster with no GPU: the
  // exporter still emits slurm_gpus_total 0, so Prometheus answers NaN samples, which the
  // normalizer drops (an exporter that emits no such series answers an empty result).
  m.cluster.gpuAllocRatio[slot] = gpus === 0 ? NaN : gpuAlloc / gpus;
}

/**
 * The history a cluster has when the demo opens: the world as it is, sampled back over the 30
 * minutes. The first demo has no recorded past, and the baseline is a steady state.
 */
export function backfillMetrics(w: World): void {
  for (let k = CLUSTER_POINTS - 1; k >= 0; k--) {
    const t = w.now - k * SAMPLE_MS;
    sample(w, t, allocDrift(t) - allocDrift(w.now), gpuDrift(t) - gpuDrift(w.now));
  }
  // The scale of every series is fixed here, from the ring as it is backfilled: the generated past
  // does not follow the ring as it slides.
  const { scales } = w.metrics;
  scales.set(
    seriesKey('clusterPowerW', undefined),
    scaleOf(clusterSeries(w, 'clusterPowerW').map(([, v]) => v))
  );
  for (const metric of ['cpuAllocRatio', 'gpuAllocRatio'] as const) {
    scales.set(seriesKey(metric, undefined), scaleOf(clusterSeries(w, metric).map(([, v]) => v)));
  }
  for (const h of w.hosts) {
    for (const metric of HOST_METRICS) {
      const ring = hostSeries(w, h.inv.name, metric);
      // A host that ran out of memory inside the ring had room before: its past is drawn on the
      // memory it had then. One that ran out before the ring has a full past.
      const since = metric === 'memory' ? h.outOfMemorySince : null;
      const before = since === null ? ring : ring.filter(([t]) => t < since);
      const values = (before.length > 0 ? before : ring).map(([, v]) => v);
      scales.set(seriesKey(metric, h.inv.name), scaleOf(values));
    }
  }
}

/** A step of the tick: takes a sample when 5 s have passed since the last one. */
export const sampleMetrics: Step = (w, now) => {
  const m = w.metrics;
  if (now - m.times[(m.samples - 1) % CLUSTER_POINTS] >= SAMPLE_MS) sample(w, now);
};

/**
 * The last `capacity` samples as [time, value] pairs, the oldest first, as a query over the last
 * `capacity` steps would answer: after a clock jump, the samples from before the window are gone.
 */
function window(
  m: MetricStore,
  capacity: number,
  value: (s: number) => number
): [number, number][] {
  const out: [number, number][] = [];
  const from = m.times[(m.samples - 1) % CLUSTER_POINTS] - capacity * SAMPLE_MS;
  for (let s = Math.max(0, m.samples - capacity); s < m.samples; s++) {
    const t = m.times[s % CLUSTER_POINTS];
    if (t > from) out.push([t, value(s)]);
  }
  return out;
}

/** The cluster series (30 minutes), as [time ms, value] pairs, the oldest first. */
export function clusterSeries(w: World, metric: ClusterMetric): [number, number][] {
  return window(w.metrics, CLUSTER_POINTS, (s) => w.metrics.cluster[metric][s % CLUSTER_POINTS]);
}

/** The series of a host (15 minutes), as [time ms, value] pairs; NaN is a missing sample. */
export function hostSeries(w: World, name: string, metric: HostMetric): [number, number][] {
  const i = w.metrics.index.get(name);
  if (i === undefined) throw new Error(`${name} is not in the inventory`);
  const k = HOST_METRICS.indexOf(metric);
  return window(
    w.metrics,
    HOST_POINTS,
    (s) => w.metrics.hosts[(i * HOST_METRICS.length + k) * HOST_POINTS + (s % HOST_POINTS)]
  );
}
