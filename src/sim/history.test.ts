import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepFor } from '../data/range';
import { rangeSeries } from './history';
import { clusterSeries, hostSeries, sampleMetrics } from './metrics';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const HOST = 'c001';

describe('rangeSeries', () => {
  it('inside the ring it returns the measured samples', () => {
    const w = createWorld(NOW);
    const ring = clusterSeries(w, 'clusterPowerW');
    const q = { metric: 'clusterPowerW' as const, start: NOW - 30 * MIN, end: NOW, stepMs: 5000 };
    const got = rangeSeries(w, q);
    expect(got.length).toBeGreaterThan(300);
    for (const [t, v] of got) {
      if (t < ring[0][0]) continue;
      const measured = [...ring].reverse().find(([rt]) => rt <= t)!;
      expect(v).toBe(measured[1]);
    }
  });

  it('puts the points on multiples of the step', () => {
    const w = createWorld(NOW);
    const got = rangeSeries(w, {
      metric: 'cpu',
      host: HOST,
      start: NOW - HOUR,
      end: NOW,
      stepMs: 60_000,
    });
    expect(got.every(([t]) => t % 60_000 === 0)).toBe(true);
    expect(got.every(([t]) => t > NOW - HOUR && t <= NOW)).toBe(true);
  });

  it('before the ring it is the same answer twice', () => {
    const q = {
      metric: 'temperature' as const,
      host: HOST,
      start: NOW - 24 * HOUR,
      end: NOW,
      stepMs: 240_000,
    };
    const a = rangeSeries(createWorld(NOW), q);
    const b = rangeSeries(createWorld(NOW), q);
    expect(a).toEqual(b);
    // And it is not flat.
    const values = a.map(([, v]) => v);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.5);
  });

  it("the seam has no jump: the last generated point is within 2 % of the ring's oldest sample", () => {
    const w = createWorld(NOW);
    for (const [metric, host] of [
      ['clusterPowerW', undefined],
      ['cpu', HOST],
      ['powerW', HOST],
      ['temperature', HOST],
    ] as const) {
      const ring =
        host === undefined
          ? clusterSeries(w, metric as 'clusterPowerW')
          : hostSeries(w, host, metric as 'cpu');
      const oldest = ring[0];
      const got = rangeSeries(w, {
        metric,
        host,
        start: oldest[0] - 2 * HOUR,
        end: oldest[0] + HOUR,
        stepMs: 5000,
      });
      const generated = got.filter(([t]) => t < oldest[0]);
      expect(generated.length).toBeGreaterThan(0);
      const lastGenerated = generated[generated.length - 1];
      expect(Math.abs(lastGenerated[1] - oldest[1])).toBeLessThanOrEqual(
        0.02 * Math.abs(oldest[1])
      );
    }
  });

  it('a 7-day host query returns at most 360 points', () => {
    const w = createWorld(NOW);
    const range = 7 * 24 * HOUR;
    const got = rangeSeries(w, {
      metric: 'memory',
      host: HOST,
      start: NOW - range,
      end: NOW,
      stepMs: stepFor(range),
    });
    expect(got.length).toBeLessThanOrEqual(360);
    expect(got.length).toBeGreaterThan(300);
  });

  it('a NaN sample stays NaN', () => {
    const w = createWorld(NOW);
    w.byName.get(HOST)!.power.state = 'bmc';
    // The BMC is mute from the next sample on; a sample at NOW + 5 s holds NaN.
    w.now = NOW + 5000;
    sampleMetrics(w, w.now);
    const got = rangeSeries(w, {
      metric: 'powerW',
      host: HOST,
      start: NOW - MIN,
      end: w.now,
      stepMs: 5000,
    });
    expect(Number.isNaN(got[got.length - 1][1])).toBe(true);
  });

  it('is fed by no real clock or random source', () => {
    const text = readFileSync('src/sim/history.ts', 'utf8');
    expect(text).not.toMatch(/Date\.now|Math\.random|setTimeout|setInterval/);
  });
});
