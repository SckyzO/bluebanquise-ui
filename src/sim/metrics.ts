// What Prometheus would hold about the world: the cluster series and the series of every host,
// sampled every 5 s. Values follow the world (power, Slurm allocation, a failing GPU); the noise
// is a hash of (host, metric, time), so reading or sampling them never draws from `w.rand`.
//
// Memory is bounded by the rings below, allocated once with the world:
//   cluster: 6 × 360 doubles (time and five series)                       ≈ 17 KB
//   hosts:   4 series × 180 samples × 4 B (float32) per host: 1.4 MB for the 488 hosts of the
//            medium cluster, 29 MB for the 10,000 of the large one
//   GPUs:    7 series × 180 samples × 4 B and 2 counters × 8 B per GPU, 4 GPUs a GPU host: 1.3 MB
//            for the 64 GPU hosts of the medium cluster, 13 MB for the 640 of the large one
import {
  isGpuMetric,
  type ClusterRangeMetric,
  type GpuMetric,
  type HostMetric,
} from '../data/range';
import { GPU_BUS_IDS } from './gpus';
import { powered } from './power';
import type { SimHost, Step, World } from './world';

/** The time between two samples, in ms: the scrape-and-record interval of the demo. */
export const SAMPLE_MS = 5000;
/** 30 minutes of cluster samples. */
const CLUSTER_POINTS = 360;
/** 15 minutes of samples per host, and per GPU. */
const HOST_POINTS = 180;
/** The GPUs of a GPU host. */
const GPUS = GPU_BUS_IDS.length;

// In the order of a host's rings.
const HOST_METRICS: readonly HostMetric[] = ['cpu', 'memory', 'temperature', 'powerW'];

/**
 * The series of a GPU, in the order of its rings: the six of the GPU charts, then the PCIe replays
 * of each sample. A ring holds its field of GpuSample (GPU_FIELD), in GpuSample's units.
 */
const GPU_RING: readonly (GpuMetric | 'gpuReplays')[] = [
  'gpuTemperature',
  'gpuMemoryTemperature',
  'gpuUtilization',
  'gpuMemoryUsed',
  'gpuPowerW',
  'gpuSmClock',
  'gpuReplays',
];
const GPU_FIELD: Record<GpuMetric | 'gpuReplays', keyof GpuSample> = {
  gpuTemperature: 'temperature',
  gpuMemoryTemperature: 'memoryTemperature',
  gpuUtilization: 'utilization',
  gpuMemoryUsed: 'memoryUsedBytes',
  gpuPowerW: 'powerW',
  gpuSmClock: 'smClockHz',
  gpuReplays: 'replays',
};

/** The rings of the world's metrics. Sample `n` is at slot `n % capacity`. */
export interface MetricStore {
  /** Samples taken so far, the backfilled ones included. */
  samples: number;
  /** Time of each sample, ms since 1970. */
  times: Float64Array;
  cluster: Record<ClusterRangeMetric, Float64Array>;
  /** Slot of host `i`, metric `m`, sample `s`: `(i * 4 + m) * HOST_POINTS + (s % HOST_POINTS)`. */
  hosts: Float32Array;
  /** Host index by name. */
  index: Map<string, number>;
  /**
   * The scale of each series as backfilled when the world was made, by `seriesKey`: what its
   * generated past is drawn on. Null for a series with no sample, which has no past to generate.
   */
  scales: Map<string, SeriesScale | null>;
  /**
   * The index of each host among the GPU hosts, by its index in `w.hosts`: -1 for a host with no
   * GPU. The sample loop reads it at each host, so it is an array, not a map by name.
   */
  gpuIndex: Int32Array;
  /** The two counters of each GPU, energy in J then PCIe replays: GPU slot `gs` at `gs * 2`. */
  gpuCounters: Float64Array;
  /**
   * The rings of each GPU, in GPU_RING's order: ring `r` of GPU slot `gs` starts at
   * `gpuRing(gs, r)`, and sample `n` is `n % HOST_POINTS` into it.
   */
  gpus: Float32Array;
}

/**
 * The slot of GPU `g` of the GPU host `n` (its `gpuIndex`): where its counters and its rings are.
 * Its counters start at `slot * 2`, its rings at `gpuRing(slot, 0)`.
 */
const gpuSlot = (n: number, g: number): number => n * GPUS + g;

/** Where ring `r` of GPU slot `gs` starts in `MetricStore.gpus`. */
const gpuRing = (gs: number, r: number): number => (gs * GPU_RING.length + r) * HOST_POINTS;

/**
 * The slot of GPU `g` of host `name`. It throws for a host the inventory does not have, a host with
 * no GPU, or a GPU the host does not have.
 */
function gpuSlotOf(m: MetricStore, name: string, g: number): number {
  const i = m.index.get(name);
  if (i === undefined) throw new Error(`${name} is not in the inventory`);
  const n = m.gpuIndex[i];
  if (n < 0) throw new Error(`${name} has no GPU`);
  if (!Number.isInteger(g) || g < 0 || g >= GPUS) throw new RangeError(`${name} has no GPU ${g}`);
  return gpuSlot(n, g);
}

export interface SeriesScale {
  min: number;
  max: number;
  mean: number;
  /** The oldest sample when the world was made, for a series whose past slides to it (the jobs). */
  start?: readonly [number, number];
}

/** The key of a series in `MetricStore.scales`; the one of a GPU's series also names the GPU. */
export const seriesKey = (metric: string, host: string | undefined, gpu?: number): string =>
  gpu === undefined ? `${metric}/${host ?? ''}` : `${metric}/${host ?? ''}/${gpu}`;

// One pass and no copy: the backfill takes the scale of every series of the world.
function scaleOf(values: ArrayLike<number>): SeriesScale | null {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let finite = 0;
  for (let k = 0; k < values.length; k++) {
    const v = values[k];
    if (!Number.isFinite(v)) continue;
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
    finite++;
  }
  return finite === 0 ? null : { min, max, mean: sum / finite };
}

export function createMetricStore(hosts: readonly SimHost[]): MetricStore {
  const gpuIndex = new Int32Array(hosts.length).fill(-1);
  let gpuHosts = 0;
  hosts.forEach((h, i) => {
    if (h.group.gpus > 0) gpuIndex[i] = gpuHosts++;
  });
  // Every GPU counter starts at 0, as after a driver reload: a world made later (a lab reset) then
  // reads to Prometheus as a counter reset, not as a drop it counts in full.
  const gpuCounters = new Float64Array(gpuHosts * GPUS * 2);
  return {
    samples: 0,
    times: new Float64Array(CLUSTER_POINTS),
    cluster: {
      clusterPowerW: new Float64Array(CLUSTER_POINTS),
      cpuAllocRatio: new Float64Array(CLUSTER_POINTS),
      gpuAllocRatio: new Float64Array(CLUSTER_POINTS),
      jobsRunning: new Float64Array(CLUSTER_POINTS),
      jobsPending: new Float64Array(CLUSTER_POINTS),
    },
    hosts: new Float32Array(hosts.length * HOST_METRICS.length * HOST_POINTS),
    index: new Map(hosts.map((h, i) => [h.inv.name, i])),
    scales: new Map(),
    gpuIndex,
    gpuCounters,
    gpus: new Float32Array(gpuHosts * GPUS * GPU_RING.length * HOST_POINTS),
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
 * Memory used, in percent, by a host out of memory: 7 % available, under the warning threshold of
 * HostOutOfMemory (10 %) and above its critical one (5 %). One value, with no noise:
 * predict_linear on it never falls, so HostMemoryWillExhaustIn4Hours stays quiet however few
 * samples a fresh Prometheus holds.
 */
export const OUT_OF_MEMORY_USED = 93;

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
 * temperature. `wave` is `gpuWave(t)` and `jobs` is `jobWave(t)`, which the sample loop computes
 * once for every host.
 */
export function hostSample(
  h: SimHost,
  i: number,
  t: number,
  shift: number,
  wave = gpuWave(t),
  jobs = jobWave(t)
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
  // A host out of memory (mg1 in the baseline) uses OUT_OF_MEMORY_USED from the time it ran out,
  // whatever its jobs take.
  const memBase = 18 + hash(i, 9, 0) * 22;
  const outOfMemory = h.outOfMemorySince !== null && t >= h.outOfMemorySince;
  const mem = outOfMemory
    ? OUT_OF_MEMORY_USED
    : Math.min(98, Math.max(2, memBase + r * 33 + n(1) * 3));
  // The node's own sensors: a hot GPU has its own, and does not move them.
  const temp = (gpus ? 33 + r * 28 : 38 + r * 30) + n(2) * 2;
  const base = gpus ? 900 + r * 3700 : h.slurm !== null ? 320 + r * 560 : 420 + u(3) * 60;
  const swing = gpus ? 1 + 0.1 * wave : h.slurm !== null ? 1 + 0.05 * jobs : 1;
  return [load, mem, temp, watts(base * swing + n(4) * 30)];
}

/** One GPU's gauges at a time, in dcgm-exporter's own units. */
export interface GpuSample {
  temperature: number;
  memoryTemperature: number;
  /** A ratio from 0 to 1. */
  utilization: number;
  memoryUsedBytes: number;
  powerW: number;
  /** In Hz. */
  smClockHz: number;
  /** The PCIe replays of the 5 s before `t`. */
  replays: number;
}

/** The temperature above which a busy GPU slows its own clock down. */
const THROTTLE_C = 85;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * GPU `g` of host `h` (index `i` in `w.hosts`) at `t`. A GPU is busy when a job holds it. Only GPU 2
 * takes the heat of a scenario. The noise is a hash, so nothing is drawn from `w.rand`. `wave` is
 * `gpuWave(t)`, which the sample loop computes once for every GPU.
 */
export function gpuSample(
  h: SimHost,
  i: number,
  g: number,
  t: number,
  wave = gpuWave(t)
): GpuSample {
  if (!powered(h) || t < h.upAt) {
    return {
      temperature: NaN,
      memoryTemperature: NaN,
      utilization: NaN,
      memoryUsedBytes: NaN,
      powerW: NaN,
      smClockHz: NaN,
      replays: 0,
    };
  }
  const s = Math.floor(t / 1000);
  // Gauge `k` of this GPU: a base that holds, and the noise of this second, both in [0, 1).
  const base = (k: number) => hash(i, 40 + 8 * g + k, 0);
  const noise = (k: number) => hash(i, 40 + 8 * g + k, s) - 0.5;
  const busy = h.slurm !== null && g < h.slurm.gpuAlloc;
  const heat = g === 2 ? h.heat : 0;
  const fallen = (h.xid[g] ?? 0) !== 0;
  // A busy GPU's line is a base per GPU, the jobs' wave and a little noise: a plausible reading,
  // not white noise.
  const level = (k: number, lo: number, hi: number, swing: number, jitter: number) =>
    clamp(
      lo + (hi - lo) * (0.5 + 0.6 * (base(k) - 0.5)) + swing * wave + jitter * noise(k),
      lo,
      hi
    );
  const cool = busy ? level(0, 55, 66, 1.2, 1) : 34 + 3 * (base(0) - 0.5) + 0.5 * noise(0);
  // A GPU a scenario heats runs as hot as it says, whatever its jobs: its fault heats it.
  const temperature = heat > 0 ? 68 + heat + 2 * noise(0) : cool;
  const memoryTemperature = cool - 8 + 0.55 * heat + noise(1);
  const replays = heat > 0 && !fallen ? 1 + Math.floor(3 * (noise(6) + 0.5)) : 0;
  if (fallen) {
    // A GPU that fell off the bus does no work and holds no memory.
    return {
      temperature,
      memoryTemperature,
      utilization: 0,
      memoryUsedBytes: 0,
      powerW: 110 + 10 * noise(4),
      smClockHz: 345e6,
      replays: 0,
    };
  }
  if (!busy) {
    return {
      temperature,
      memoryTemperature,
      utilization: 0.005 + 0.004 * noise(2),
      memoryUsedBytes: 5e8 + 1e8 * noise(3),
      powerW: 70 + 14 * (base(4) - 0.5) + 2 * noise(4),
      smClockHz: 345e6,
      replays,
    };
  }
  // This is the hardware's own slowdown above THROTTLE_C, not something the probe asks for.
  const throttled = temperature > THROTTLE_C;
  const power = level(4, 550, 700, 20, 10);
  return {
    temperature,
    memoryTemperature,
    utilization: level(2, 0.9, 0.99, 0.02, 0.01),
    memoryUsedBytes: level(3, 60e9, 75e9, 2e9, 1e9),
    powerW: throttled ? power - 140 : power,
    smClockHz: throttled ? 1410e6 + 50e6 * noise(5) : 1980e6,
    replays,
  };
}

/**
 * The energy (J) and PCIe replays GPU `g` of host `name` has counted since its driver loaded. It
 * throws for a host with no GPU, or a GPU the host does not have.
 */
export function gpuTotals(w: World, name: string, g: number): { energyJ: number; replays: number } {
  const at = gpuSlotOf(w.metrics, name, g) * 2;
  return { energyJ: w.metrics.gpuCounters[at], replays: w.metrics.gpuCounters[at + 1] };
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

// The same for the jobs, in shares of today's: the queue moves more than what runs. A day has a
// point every 4 minutes: a shorter wave than these would look like noise on it.
const runningDrift = (t: number) => 0.02 * sine(t, 47 * MIN, 1.1) + 0.006 * sine(t, 19 * MIN, 0.2);
const pendingDrift = (t: number) => 0.06 * sine(t, 53 * MIN, 2.6) + 0.02 * sine(t, 23 * MIN, 1.9);

/**
 * How wide the scale of the jobs is on each side of those of the start, in shares of them. It is
 * not read from their ring, whose 30 minutes say little of a day: with it, the generated past goes
 * up to about 12 % around the running jobs, and 45 % around the pending ones.
 */
const JOBS_SPREAD = { jobsRunning: 0.075, jobsPending: 0.28 } as const;

interface SampleOptions {
  /** The backfill's drift of the CPU allocation. */
  shift: number;
  /** The backfill's drift of the GPU allocation. */
  gpuShift: number;
  /** The backfill's drift of the running and of the pending jobs, in shares of them. */
  jobsShift: { running: number; pending: number };
  /**
   * Whether the sample reads the GPUs. The backfill's oldest do not: the GPU rings keep the last
   * HOST_POINTS samples only, and no cluster sum reads a GPU.
   */
  readGpus: boolean;
  /**
   * Whether the sample advances the GPU counters. The backfill's do not: the past they draw adds
   * nothing to the counters, which only live samples advance.
   */
  count: boolean;
}

const LIVE: SampleOptions = {
  shift: 0,
  gpuShift: 0,
  jobsShift: { running: 0, pending: 0 },
  readGpus: true,
  count: true,
};

// Takes the sample at `t`: every host and its GPUs, then the cluster sums.
function sample(
  w: World,
  t: number,
  { shift, gpuShift, jobsShift, readGpus, count }: SampleOptions = LIVE
): void {
  const m = w.metrics;
  const s = m.samples++;
  const slot = s % CLUSTER_POINTS;
  const point = s % HOST_POINTS;
  // The jobs' waves are the same for every host and every GPU at `t`.
  const wave = gpuWave(t);
  const jobs = jobWave(t);
  let watts = 0;
  let alloc = 0;
  let cpus = 0;
  let gpuAlloc = 0;
  let gpus = 0;
  w.hosts.forEach((h, i) => {
    const values = hostSample(h, i, t, shift, wave, jobs);
    values.forEach((v, k) => {
      m.hosts[(i * HOST_METRICS.length + k) * HOST_POINTS + point] = v;
    });
    // The IPMI sum has nothing for a BMC that does not answer.
    watts += Number.isNaN(values[3]) ? 0 : values[3];
    const n = m.gpuIndex[i];
    if (n >= 0 && readGpus) {
      for (let g = 0; g < GPUS; g++) {
        const v = gpuSample(h, i, g, t, wave);
        const gs = gpuSlot(n, g);
        for (let r = 0; r < GPU_RING.length; r++) {
          m.gpus[gpuRing(gs, r) + point] = v[GPU_FIELD[GPU_RING[r]]];
        }
        if (count) {
          if (Number.isFinite(v.powerW)) m.gpuCounters[gs * 2] += (v.powerW * SAMPLE_MS) / 1000;
          m.gpuCounters[gs * 2 + 1] += v.replays;
        }
      }
    }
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
  m.cluster.jobsRunning[slot] = Math.round(w.running.size * (1 + jobsShift.running));
  m.cluster.jobsPending[slot] = Math.round(w.pending.length * (1 + jobsShift.pending));
}

/**
 * The history a cluster has when the demo opens: the world as it is, sampled back over the 30
 * minutes. The first demo has no recorded past, and the baseline is a steady state.
 */
export function backfillMetrics(w: World): void {
  for (let k = CLUSTER_POINTS - 1; k >= 0; k--) {
    const t = w.now - k * SAMPLE_MS;
    sample(w, t, {
      shift: allocDrift(t) - allocDrift(w.now),
      gpuShift: gpuDrift(t) - gpuDrift(w.now),
      jobsShift: {
        running: runningDrift(t) - runningDrift(w.now),
        pending: pendingDrift(t) - pendingDrift(w.now),
      },
      readGpus: k < HOST_POINTS,
      count: false,
    });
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
  const jobs = { jobsRunning: w.running.size, jobsPending: w.pending.length };
  for (const metric of ['jobsRunning', 'jobsPending'] as const) {
    const mean = jobs[metric];
    const side = mean * JOBS_SPREAD[metric];
    scales.set(seriesKey(metric, undefined), {
      min: mean - side,
      max: mean + side,
      mean,
      start: clusterSeries(w, metric)[0],
    });
  }
  // The backfill has filled every ring, and CLUSTER_POINTS is a multiple of HOST_POINTS, so a ring
  // starts at its oldest sample: it is its window, read in place.
  w.hosts.forEach((h, i) => {
    HOST_METRICS.forEach((metric, k) => {
      const at = (i * HOST_METRICS.length + k) * HOST_POINTS;
      const ring = w.metrics.hosts.subarray(at, at + HOST_POINTS);
      // A host that ran out of memory inside the ring had room before: its past is drawn on the
      // memory it had then. One that ran out before the ring has a full past.
      const since = metric === 'memory' ? h.outOfMemorySince : null;
      const before =
        since === null
          ? ring
          : ring.subarray(0, hostSeries(w, h.inv.name, metric).filter(([t]) => t < since).length);
      scales.set(seriesKey(metric, h.inv.name), scaleOf(before.length > 0 ? before : ring));
    });
  });
  // Each GPU's chart series. The replays have no scale: no range query draws their past, and the
  // GPUs table counts them from their ring and their counter.
  w.hosts.forEach((h, i) => {
    const n = w.metrics.gpuIndex[i];
    if (n < 0) return;
    for (let g = 0; g < GPUS; g++) {
      GPU_RING.forEach((metric, r) => {
        if (!isGpuMetric(metric)) return;
        const at = gpuRing(gpuSlot(n, g), r);
        const ring = w.metrics.gpus.subarray(at, at + HOST_POINTS);
        scales.set(seriesKey(metric, h.inv.name, g), scaleOf(ring));
      });
    }
  });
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
export function clusterSeries(w: World, metric: ClusterRangeMetric): [number, number][] {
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

/**
 * The series of GPU `g` of a host (15 minutes), as [time ms, value] pairs in GpuSample's units; NaN
 * is a missing sample. It throws for a host the inventory does not have, a host with no GPU, or a
 * GPU the host does not have.
 */
export function gpuSeries(
  w: World,
  name: string,
  g: number,
  metric: GpuMetric | 'gpuReplays'
): [number, number][] {
  const at = gpuRing(gpuSlotOf(w.metrics, name, g), GPU_RING.indexOf(metric));
  return window(w.metrics, HOST_POINTS, (s) => w.metrics.gpus[at + (s % HOST_POINTS)]);
}
