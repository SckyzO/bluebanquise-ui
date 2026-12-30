import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepFor } from '../data/range';
import { gpuRangeSeries, measuredSince, rangeSeries } from './history';
import { clusterSeries, gpuSeries, hostSeries, sampleMetrics } from './metrics';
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

  it.each(['clusterPowerW', 'cpuAllocRatio'] as const)(
    'over 6 h the generated past of %s is as lively as the measured ring, not a flat line before it',
    (metric) => {
      const w = createWorld(NOW);
      const oldest = clusterSeries(w, metric)[0][0];
      const got = rangeSeries(w, { metric, start: NOW - 6 * HOUR, end: NOW, stepMs: 60_000 });
      // The 10 minutes before the ring slide to it: the free part is before them.
      const past = got.filter(([t]) => t < oldest - 10 * MIN).map(([, v]) => v);
      const ring = got.filter(([t]) => t >= oldest).map(([, v]) => v);
      const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
      expect(past.length).toBeGreaterThan(200);
      expect(spread(past)).toBeGreaterThanOrEqual(spread(ring) / 2);
      const mean = past.reduce((a, b) => a + b, 0) / past.length;
      expect(mean).toBeGreaterThanOrEqual(Math.min(...ring));
      expect(mean).toBeLessThanOrEqual(Math.max(...ring));
    }
  );

  it.each(['cpuAllocRatio', 'gpuAllocRatio'] as const)(
    'the generated past of %s wanders slowly, as the ring does: no step beyond the ring largest',
    (metric) => {
      const w = createWorld(NOW);
      const oldest = clusterSeries(w, metric)[0][0];
      const got = rangeSeries(w, { metric, start: NOW - 6 * HOUR, end: NOW, stepMs: 60_000 });
      const steps = (pairs: [number, number][]) =>
        pairs.slice(1).map(([, v], i) => Math.abs(v - pairs[i][1]));
      const past = got.filter(([t]) => t < oldest - 10 * MIN);
      const ring = got.filter(([t]) => t >= oldest);
      expect(Math.max(...steps(past))).toBeLessThanOrEqual(Math.max(...steps(ring)));
    }
  );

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

  it('a series with no sample has no generated past: its points are NaN', () => {
    // The BMC of c330 does not answer, and an unaligned clock puts a step point before the ring.
    const w = createWorld(NOW + 1234);
    for (const range of [15 * MIN, 30 * MIN]) {
      const got = rangeSeries(w, {
        metric: 'powerW',
        host: 'c330',
        start: w.now - range,
        end: w.now,
        stepMs: 5000,
      });
      expect(got.length).toBeGreaterThan(0);
      expect(got.every(([, v]) => Number.isNaN(v))).toBe(true);
    }
  });

  it('keeps the generated past where it was when the ring moves', () => {
    const w = createWorld(NOW);
    const q = (end: number) => ({
      metric: 'temperature' as const,
      host: HOST,
      start: end - 6 * HOUR,
      end,
      stepMs: 60_000,
    });
    const before = new Map(rangeSeries(w, q(NOW)));
    const oldest = hostSeries(w, HOST, 'temperature')[0][0];
    // The world runs a minute: the ring slides, and its mean and range with it.
    w.now = NOW + MIN;
    for (let t = NOW + 5000; t <= w.now; t += 5000) sampleMetrics(w, t);
    const after = rangeSeries(w, q(NOW + MIN));
    const settled = after.filter(([t]) => t < oldest - 10 * MIN);
    expect(settled.length).toBeGreaterThan(300);
    for (const [t, v] of settled) expect(v).toBe(before.get(t));
  });

  it('keeps mg1 out of memory from the time it ran out, once the ring has slid past that time', () => {
    const w = createWorld(NOW);
    const since = w.alerts.find((a) => a.name === 'HostOutOfMemory' && a.host === 'mg1')!.since;
    // The memory mg1 had before it ran out, as the ring held it when the world was made.
    const before = hostSeries(w, 'mg1', 'memory')
      .filter(([t]) => t < since)
      .map(([, v]) => v);
    const [low, high] = [Math.min(...before), Math.max(...before)];
    // Twenty minutes of demo: the 15 minute ring no longer holds the time mg1 ran out.
    w.now = NOW + 20 * MIN;
    for (let t = NOW + 5000; t <= w.now; t += 5000) sampleMetrics(w, t);
    expect(hostSeries(w, 'mg1', 'memory')[0][0]).toBeGreaterThan(since);
    const got = rangeSeries(w, {
      metric: 'memory',
      host: 'mg1',
      start: since - 30 * MIN,
      end: w.now,
      stepMs: 60_000,
    });
    const full = got.filter(([t]) => t >= since);
    expect(full.length).toBeGreaterThanOrEqual(20);
    expect(full.every(([, v]) => v > 90 && v < 95)).toBe(true);
    // Before it ran out, the memory it had then, with no slide up to the fault.
    const room = got.filter(([t]) => t < since).map(([, v]) => v);
    expect(room.length).toBeGreaterThanOrEqual(29);
    expect(Math.min(...room)).toBeGreaterThanOrEqual(low - (high - low));
    expect(Math.max(...room)).toBeLessThanOrEqual(high + (high - low));
  });

  it('is a function of the world seed too', () => {
    // The same world, ring and scale as they are: only the seed changes.
    const w = createWorld(NOW);
    const q = {
      metric: 'temperature' as const,
      host: HOST,
      start: NOW - 24 * HOUR,
      end: NOW,
      stepMs: 240_000,
    };
    const a = rangeSeries(w, q);
    w.seed += 1;
    const b = rangeSeries(w, q);
    const far = (series: [number, number][]) => series.filter(([t]) => t < NOW - HOUR);
    expect(far(b)).not.toEqual(far(a));
  });

  it.each([0, -5000, Number.NaN])('rejects a step of %s rather than looping', (stepMs) => {
    const w = createWorld(NOW);
    expect(() =>
      rangeSeries(w, { metric: 'clusterPowerW', start: NOW - HOUR, end: NOW, stepMs })
    ).toThrow(new RangeError('The step must be more than 0 ms'));
  });

  it.each(['cpuAllocRatio', 'gpuAllocRatio'] as const)(
    'a 7-day %s answer has no NaN and stays in [0, 1]',
    (metric) => {
      const w = createWorld(NOW);
      const range = 7 * 24 * HOUR;
      const got = rangeSeries(w, { metric, start: NOW - range, end: NOW, stepMs: stepFor(range) });
      expect(got.length).toBeGreaterThan(300);
      for (const [, v] of got) {
        expect(Number.isNaN(v)).toBe(false);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  );

  it('gives the host series the same values as before', () => {
    // The first 5 points of this answer, taken before the GPU series shared its code.
    const got = rangeSeries(createWorld(NOW), {
      metric: 'temperature',
      host: 'c017',
      start: NOW - 6 * HOUR,
      end: NOW,
      stepMs: 60_000,
    });
    expect(got.slice(0, 5)).toEqual([
      [1796958060000, 37.56663946102394],
      [1796958120000, 37.68199905438121],
      [1796958180000, 37.50191240661184],
      [1796958240000, 37.98908093252728],
      [1796958300000, 37.6809425162027],
    ]);
  });

  it('is fed by no real clock or random source', () => {
    const text = readFileSync('src/sim/history.ts', 'utf8');
    expect(text).not.toMatch(/Date\.now|Math\.random|setTimeout|setInterval/);
  });
});

describe('gpuRangeSeries', () => {
  it("draws a GPU series' past on its own scale, joined to the ring", () => {
    const w = createWorld(NOW);
    const got = gpuRangeSeries(
      w,
      { metric: 'gpuUtilization', host: 'g042', start: NOW - 6 * HOUR, end: NOW, stepMs: 60_000 },
      0
    );
    expect(got).toHaveLength(Math.ceil((6 * HOUR) / 60_000));
    for (const [, v] of got) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const ring = gpuSeries(w, 'g042', 0, 'gpuUtilization');
    expect(got[got.length - 1]).toEqual(ring[ring.length - 1]);
    // Its own scale: the past stays about the busy GPU's ring, not on another series' scale.
    const values = ring.map(([, v]) => v);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const past = got.filter(([t]) => t < ring[0][0]).map(([, v]) => v);
    expect(past.length).toBeGreaterThan(300);
    expect(Math.min(...past)).toBeGreaterThanOrEqual(low - (high - low));
    expect(Math.max(...past)).toBeLessThanOrEqual(high + (high - low));
  });

  it('gives each GPU its own past', () => {
    const w = createWorld(NOW);
    const q = {
      metric: 'gpuTemperature' as const,
      host: 'g042',
      start: NOW - 24 * HOUR,
      end: NOW - HOUR,
      stepMs: 240_000,
    };
    expect(gpuRangeSeries(w, q, 0)).not.toEqual(gpuRangeSeries(w, q, 1));
  });
});

describe('measuredSince', () => {
  it('measures a GPU series from the run start, as the host ones', () => {
    const w = createWorld(NOW);
    expect(measuredSince(w, 'gpuPowerW', 'g042')).toBe(measuredSince(w, 'powerW', 'g042'));
    expect(measuredSince(w, 'gpuPowerW', 'g042')).toBe(w.runStart);
    // Once the run outlives the rings, both start at their oldest sample.
    w.now = NOW + 20 * MIN;
    for (let t = NOW + 5000; t <= w.now; t += 5000) sampleMetrics(w, t);
    expect(measuredSince(w, 'gpuPowerW', 'g042')).toBe(measuredSince(w, 'powerW', 'g042'));
    expect(measuredSince(w, 'gpuPowerW', 'g042')).toBeGreaterThan(w.runStart);
    // A host with no GPU has no GPU series to measure.
    expect(() => measuredSince(w, 'gpuPowerW', 'c017')).toThrow('c017 has no GPU');
  });
});

describe('the jobs over a day', () => {
  const day = (w: ReturnType<typeof createWorld>, metric: 'jobsRunning' | 'jobsPending') =>
    rangeSeries(w, { metric, start: w.now - 24 * HOUR, end: w.now, stepMs: 4 * MIN });
  const SIDE = { jobsRunning: 0.12, jobsPending: 0.45 };
  const cases = (['small', 'medium', 'large'] as const).flatMap((size) =>
    (['jobsRunning', 'jobsPending'] as const).map((metric) => [size, metric] as const)
  );

  it.each(cases)(
    '%s, %s: whole numbers that go up and down around those of the start',
    (size, metric) => {
      const w = createWorld(NOW, undefined, size);
      const now = metric === 'jobsRunning' ? w.running.size : w.pending.length;
      const values = day(w, metric).map(([, v]) => v);
      expect(values).toHaveLength(360);
      expect(values.every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
      const side = Math.max(...values.map((v) => Math.abs(v - now)));
      expect(side).toBeGreaterThan(0);
      expect(side).toBeLessThanOrEqual(Math.ceil(now * (SIDE[metric] + 0.01)));
      // It is not cut at 1, as a share is.
      expect(Math.max(...values)).toBeGreaterThan(1);
      // Nor noise, nor a step where it meets the samples: two points in a row are close.
      const steps = values.slice(1).map((v, i) => Math.abs(v - values[i]!));
      expect(Math.max(...steps)).toBeLessThanOrEqual(
        Math.max(1, Math.ceil(now * SIDE[metric] * 0.2))
      );
    }
  );

  it.each(['jobsRunning', 'jobsPending'] as const)(
    '%s end with the sample of that time',
    (metric) => {
      const w = createWorld(NOW + 3 * MIN);
      const [t, v] = day(w, metric).at(-1)!;
      expect(t % (4 * MIN)).toBe(0);
      expect(clusterSeries(w, metric).find(([at]) => at + 5000 > t)![1]).toBe(v);
    }
  );

  it('never go under 0, even when the queue has emptied', () => {
    // The past slides to samples that are 0.
    const start = NOW + 6 * HOUR;
    const w = createWorld(start);
    w.pending = [];
    w.now = start + 40 * MIN;
    for (let t = start + 5000; t <= w.now; t += 5000) sampleMetrics(w, t);
    expect(Math.min(...day(w, 'jobsPending').map(([, v]) => v))).toBe(0);
  });

  it.each(['jobsRunning', 'jobsPending'] as const)(
    '%s: the past stays where it was once the start has left the samples',
    (metric) => {
      const w = createWorld(NOW);
      const until = (end: number) => {
        for (let t = w.now + 5000; t <= end; t += 5000) sampleMetrics(w, t);
        w.now = end;
      };
      until(NOW + 60 * MIN);
      // The samples go back 30 minutes, and the past slides to them over the 10 before.
      const past = () => day(w, metric).filter(([t]) => t > NOW - 22 * HOUR && t < NOW + 15 * MIN);
      const before = past();
      w.running.clear();
      w.pending = [];
      until(NOW + 100 * MIN);
      expect(past()).toEqual(before);
    }
  );

  it('keep the same past a minute later', () => {
    const w = createWorld(NOW);
    // The past slides to the samples over the 2 hours before them: this is what comes before that.
    const past = () =>
      day(w, 'jobsRunning').filter(([t]) => t > NOW - 23 * HOUR && t < NOW - 3 * HOUR);
    const before = past();
    for (let s = 5; s <= 60; s += 5) sampleMetrics(w, NOW + s * 1000);
    w.now = NOW + MIN;
    expect(past()).toEqual(before);
  });
});
