// The history a range query reads: the measured samples where the rings have them, and a generated
// past before them. The demo has no recorded past, so a 7-day chart shows a daily rhythm on the
// scale of the series, and joins the measured samples without a jump.
import { isClusterMetric, type RangeMetric, type RangeQuery } from '../data/range';
import { clusterSeries, hash, hostSeries, OUT_OF_MEMORY_USED, seriesKey } from './metrics';
import type { World } from './world';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Over this long before the ring, the generated values slide to the ring's oldest sample. */
const BLEND_MS = 10 * MIN;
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
 * generated past.
 */
export function measuredSince(w: World, metric: RangeMetric, host?: string): number {
  const oldest = measured(w, { metric, host })[0];
  return oldest === undefined ? w.runStart : Math.max(w.runStart, oldest[0]);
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
 * without a jump. The memory of a host that ran out of memory before the ring is the exception: it
 * reads OUT_OF_MEMORY_USED from that time on, as the ring did, and steps there from its generated
 * past. A step of 0 or less, or NaN, is a RangeError.
 */
export function rangeSeries(w: World, q: RangeQuery): [number, number][] {
  if (!(q.stepMs > 0)) throw new RangeError('The step must be more than 0 ms');
  const ring = measured(w, q);
  if (ring.length === 0) return [];
  const id = idOf(`${w.seed}/${seriesKey(q.metric, q.host)}`);
  // The scale is the one of the world's start, so the past stays where it was drawn.
  const scale = w.metrics.scales.get(seriesKey(q.metric, q.host)) ?? null;
  const { min, max, mean } = scale ?? { min: 0, max: 0, mean: 0 };
  const range = max - min;
  const isRatio = q.metric === 'cpuAllocRatio' || q.metric === 'gpuAllocRatio';
  const phase = hash(id, 2, 0) * 2 * Math.PI;
  const slowPhases = [hash(id, 3, 0), hash(id, 4, 0)].map((h) => h * 2 * Math.PI);

  // What lifts the generated past off the daily sine. The ratios wander as their ring does: slow
  // sines, hash phases, about as wide as the ring's spread. Any other series gets white noise.
  const wander = (t: number, noise: number): number =>
    isRatio
      ? range *
        (0.3 * Math.sin((2 * Math.PI * t) / (13 * MIN) + slowPhases[0]) +
          0.2 * Math.sin((2 * Math.PI * t) / (31 * MIN) + slowPhases[1]) +
          0.04 * noise * (hash(id, 1, Math.floor(t / (6 * NOISE_MS))) - 0.5))
      : 0.5 * range * noise * (hash(id, 1, Math.floor(t / NOISE_MS)) - 0.5);

  const generated = (t: number, noise: number): number => {
    const v = mean + 0.3 * range * Math.sin((2 * Math.PI * t) / DAY + phase) + wander(t, noise);
    if (isRatio) return Math.min(1, Math.max(0, v));
    return min >= 0 ? Math.max(0, v) : v;
  };

  const [oldestT, oldestV] = ring[0];
  // Its past before that time has no sample left to slide to: the step is the fault.
  const fullSince =
    q.metric === 'memory' && q.host !== undefined
      ? (w.byName.get(q.host)?.outOfMemorySince ?? null)
      : null;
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
      out.push([t, generated(t, 1 - near) + offset * near]);
      continue;
    }
    while (at + 1 < ring.length && ring[at + 1][0] <= t) at++;
    out.push([t, ring[at][1]]);
  }
  return out;
}
