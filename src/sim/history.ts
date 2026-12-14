// The history a range query reads: the measured samples where the rings have them, and a generated
// past before them. The demo has no recorded past, so a 7-day chart shows a daily rhythm on the
// scale of the series, and joins the measured samples without a jump.
import type { RangeMetric, RangeQuery } from '../data/range';
import { clusterSeries, hash, hostSeries } from './metrics';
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
  if (q.metric === 'clusterPowerW') return clusterSeries(w, 'clusterPowerW');
  if (q.host === undefined) throw new Error(`${q.metric} is a host metric: it needs a host`);
  return hostSeries(w, q.host, q.metric);
}

/**
 * The series of `q` as [time ms, value] pairs, the oldest first, on the multiples of `q.stepMs` in
 * `(start, end]`: at most `ceil((end - start) / stepMs)` points.
 *
 * A time inside the ring takes the last sample at or before it, NaN included. A time before the
 * ring is generated: a daily sine and some noise on the series' own scale (the mean and range of
 * its ring). Over the 10 minutes before the ring, the generated values slide to the ring's oldest
 * sample and the noise fades, so the two parts meet without a jump.
 */
export function rangeSeries(w: World, q: RangeQuery): [number, number][] {
  const ring = measured(w, q);
  if (ring.length === 0) return [];
  const id = idOf(`${q.metric}/${q.host ?? ''}`);
  const finite = ring.map(([, v]) => v).filter(Number.isFinite);
  const min = finite.length === 0 ? 0 : Math.min(...finite);
  const max = finite.length === 0 ? 0 : Math.max(...finite);
  const mean = finite.length === 0 ? 0 : finite.reduce((a, b) => a + b, 0) / finite.length;
  const range = max - min;
  const phase = hash(id, 2, 0) * 2 * Math.PI;

  const generated = (t: number, noise: number): number => {
    const v =
      mean +
      0.3 * range * Math.sin((2 * Math.PI * t) / DAY + phase) +
      0.02 * range * noise * (hash(id, 1, Math.floor(t / NOISE_MS)) - 0.5);
    return min >= 0 ? Math.max(0, v) : v;
  };

  const [oldestT, oldestV] = ring[0];
  // What the generated past is off by at the seam, and slides away over BLEND_MS.
  const offset = Number.isNaN(oldestV) ? 0 : oldestV - generated(oldestT, 0);

  const out: [number, number][] = [];
  let at = 0; // The ring's last sample at or before the time, as the times only grow.
  const first = Math.floor(q.start / q.stepMs) * q.stepMs + q.stepMs;
  for (let t = first; t <= q.end; t += q.stepMs) {
    if (t < oldestT) {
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
