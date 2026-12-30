// The history a range query reads: the measured samples where the rings have them, and a generated
// past before them. The demo has no recorded past, so a 7-day chart shows a daily rhythm on the
// scale of the series, and joins the measured samples without a jump.
import {
  isClusterMetric,
  isGpuMetric,
  type GpuMetric,
  type GpuRangeQuery,
  type RangeMetric,
  type RangeQuery,
} from '../data/range';
import {
  clusterSeries,
  gpuSeries,
  hash,
  hostSeries,
  OUT_OF_MEMORY_USED,
  seriesKey,
  type SeriesScale,
} from './metrics';
import type { World } from './world';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Over this long before the ring, the generated values slide to the ring's oldest sample. */
const BLEND_MS = 10 * MIN;
/**
 * The jobs wander over hours, so on a day 10 minutes would look like a step: their past slides over
 * this long to their first sample, which stays the same as the ring moves on, and then to the ring.
 */
const JOBS_BLEND_MS = 120 * MIN;
/** The two periods of a series that wanders: minutes for a ratio, as its ring, hours for the jobs. */
const RATIO_PERIODS = [13 * MIN, 31 * MIN] as const;
const JOBS_PERIODS = [140 * MIN, 370 * MIN] as const;
/** The noise is a hash of the time on this grain, as the samples are. */
const NOISE_MS = 5000;

// The same text gives the same number: the id of a series, the first input of its hashes.
function idOf(text: string): number {
  let h = 0x811c9dc5;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  return h;
}

/**
 * Where the measured history of a series starts: the run start, or the oldest sample its ring
 * still holds once the run has outlived the ring. Before it, a range query answers with the
 * generated past. A GPU series reads the host's GPU 0, and throws for a host with no GPU.
 */
export function measuredSince(w: World, metric: RangeMetric | GpuMetric, host?: string): number {
  // Every GPU of a host is sampled at once: GPU 0's ring says when all of them start.
  const ring = isGpuMetric(metric) ? gpuMeasured(w, metric, host) : measured(w, { metric, host });
  const oldest = ring[0];
  return oldest === undefined ? w.runStart : Math.max(w.runStart, oldest[0]);
}

function gpuMeasured(w: World, metric: GpuMetric, host: string | undefined): [number, number][] {
  if (host === undefined) throw new Error(`${metric} is a GPU metric: it needs a host`);
  return gpuSeries(w, host, 0, metric);
}

function measured(w: World, q: Pick<RangeQuery, 'metric' | 'host'>): [number, number][] {
  if (isClusterMetric(q.metric)) return clusterSeries(w, q.metric);
  if (q.host === undefined) throw new Error(`${q.metric} is a host metric: it needs a host`);
  return hostSeries(w, q.host, q.metric);
}

/**
 * The series of `q` as [time ms, value] pairs, the oldest first, on the multiples of `q.stepMs` in
 * `(start, end]`: at most `ceil((end - start) / stepMs)` points.
 *
 * A time inside the ring takes the last sample at or before it, NaN included. A time before the
 * ring is generated: a daily sine and noise as wide as the ring on the series' own scale (the mean and range of
 * its ring when the world was made, so the past does not move as the ring slides; a series with no
 * sample then has none, and its points are NaN). Over the 10 minutes before the ring, the
 * generated values slide to the ring's oldest sample and the noise fades, so the two parts meet
 * without a jump. The jobs, whole numbers, first slide over 2 hours to their sample of the start, so
 * their past does not follow the ring either. The memory of a host that ran out of memory before the
 * ring is the exception: it reads OUT_OF_MEMORY_USED from that time on, as the ring did, and steps
 * there from its generated past. A step of 0 or less, or NaN, is a RangeError.
 */
export function rangeSeries(w: World, q: RangeQuery): [number, number][] {
  const ring = measured(w, q);
  const key = seriesKey(q.metric, q.host);
  const isRatio = q.metric === 'cpuAllocRatio' || q.metric === 'gpuAllocRatio';
  const isJobs = q.metric === 'jobsRunning' || q.metric === 'jobsPending';
  // Its past before that time has no sample left to slide to: the step is the fault.
  const fullSince =
    q.metric === 'memory' && q.host !== undefined
      ? (w.byName.get(q.host)?.outOfMemorySince ?? null)
      : null;
  // The scale is the one of the world's start, so the past stays where it was drawn.
  const scale = w.metrics.scales.get(key) ?? null;
  const past: Past = {
    ...(isRatio && { periods: RATIO_PERIODS, bounds: [0, 1] }),
    ...(isJobs && { periods: JOBS_PERIODS, whole: true }),
    fullSince,
  };
  return seriesOver(w, key, ring, scale, past, q);
}

/**
 * The series of GPU `gpu` of `q.host`, as `rangeSeries` draws a host's: its ring, and a generated
 * past on its own scale before it. The utilization stays in [0, 1]. It throws for a host the
 * inventory does not have, a host with no GPU, or a GPU the host does not have.
 */
export function gpuRangeSeries(w: World, q: GpuRangeQuery, gpu: number): [number, number][] {
  const ring = gpuSeries(w, q.host, gpu, q.metric);
  const key = seriesKey(q.metric, q.host, gpu);
  const past: Past = q.metric === 'gpuUtilization' ? { bounds: [0, 1] } : {};
  const scale = w.metrics.scales.get(key) ?? null;
  return seriesOver(w, key, ring, scale, past, q);
}

/** How the generated past of a series is drawn. */
interface Past {
  /** The periods of a slow wander, in place of white noise. */
  periods?: readonly [number, number];
  /** Holds it in a range. Without them, a series whose scale is never below 0 stays at 0 or above. */
  bounds?: readonly [number, number];
  /** Whole numbers: it counts something. */
  whole?: boolean;
  /** When a host ran out of memory, for its memory series. */
  fullSince?: number | null;
}

/**
 * What `rangeSeries` draws from a ring: the series `key`, its `ring` and its `scale`, at the times
 * of `q`.
 */
function seriesOver(
  w: World,
  key: string,
  ring: [number, number][],
  scale: SeriesScale | null,
  { periods, bounds, whole = false, fullSince = null }: Past,
  q: { start: number; end: number; stepMs: number }
): [number, number][] {
  if (!(q.stepMs > 0)) throw new RangeError('The step must be more than 0 ms');
  if (ring.length === 0) return [];
  const id = idOf(`${w.seed}/${key}`);
  const { min, max, mean } = scale ?? { min: 0, max: 0, mean: 0 };
  const range = max - min;
  const phase = hash(id, 2, 0) * 2 * Math.PI;
  const slowPhases = [hash(id, 3, 0), hash(id, 4, 0)].map((h) => h * 2 * Math.PI);

  // What lifts the generated past off the daily sine. The ratios and the jobs wander: slow
  // sines, hash phases, about as wide as their scale. Any other series gets white noise.
  const wander = (t: number, noise: number): number =>
    periods !== undefined
      ? range *
        (0.3 * Math.sin((2 * Math.PI * t) / periods[0] + slowPhases[0]) +
          0.2 * Math.sin((2 * Math.PI * t) / periods[1] + slowPhases[1]) +
          0.04 * noise * (hash(id, 1, Math.floor(t / (6 * NOISE_MS))) - 0.5))
      : 0.5 * range * noise * (hash(id, 1, Math.floor(t / NOISE_MS)) - 0.5);

  const drawn = (t: number, noise: number): number => {
    const v = mean + 0.3 * range * Math.sin((2 * Math.PI * t) / DAY + phase) + wander(t, noise);
    if (bounds !== undefined) return Math.min(bounds[1], Math.max(bounds[0], v));
    return min >= 0 ? Math.max(0, v) : v;
  };
  const start = scale?.start;
  const startOffset = start === undefined ? 0 : start[1] - drawn(start[0], 0);
  const generated = (t: number, noise: number): number =>
    start === undefined
      ? drawn(t, noise)
      : drawn(t, noise) + startOffset * Math.max(0, 1 - Math.abs(t - start[0]) / JOBS_BLEND_MS);

  const [oldestT, oldestV] = ring[0];
  const fullBeforeRing = fullSince !== null && fullSince <= oldestT;
  // What the generated past is off by at the seam, and slides away over BLEND_MS.
  const offset = Number.isNaN(oldestV) ? 0 : oldestV - generated(oldestT, 0);

  const out: [number, number][] = [];
  let at = 0; // The ring's last sample at or before the time, as the times only grow.
  const first = Math.floor(q.start / q.stepMs) * q.stepMs + q.stepMs;
  for (let t = first; t <= q.end; t += q.stepMs) {
    if (t < oldestT) {
      // A series that never had a sample has no past to generate: a gap, as the ring has.
      if (scale === null) {
        out.push([t, NaN]);
        continue;
      }
      if (fullBeforeRing) {
        out.push([t, t >= fullSince ? OUT_OF_MEMORY_USED : generated(t, 1)]);
        continue;
      }
      const d = oldestT - t;
      const near = Math.max(0, 1 - d / BLEND_MS);
      const v = generated(t, 1 - near) + offset * near;
      out.push([t, whole ? Math.round(v) : v]);
      continue;
    }
    while (at + 1 < ring.length && ring[at + 1][0] <= t) at++;
    out.push([t, ring[at][1]]);
  }
  return out;
}
