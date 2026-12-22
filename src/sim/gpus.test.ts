import { describe, expect, it } from 'vitest';
import type { GpuMetric } from '../data/range';
import { gpuSample, gpuSeries, gpuTotals, sampleMetrics, type GpuSample } from './metrics';
import { GPU_BUS_IDS } from './gpus';
import { GROUPS } from './inventory';
import { createWorld, host, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// A fresh world and g042, fully allocated in the baseline (4 of 4 GPUs), with its index.
function g042(): { w: World; h: ReturnType<typeof host>; i: number } {
  const w = createWorld(NOW);
  const h = host(w, 'g042');
  return { w, h, i: w.hosts.indexOf(h) };
}

describe('gpuSample', () => {
  it('runs an allocated GPU busy', () => {
    const { h, i } = g042();
    for (let s = 0; s < 60; s++) {
      const v = gpuSample(h, i, 0, NOW + s * 1000);
      expect(v.utilization).toBeGreaterThanOrEqual(0.9);
      expect(v.utilization).toBeLessThanOrEqual(0.99);
      expect(v.memoryUsedBytes).toBeGreaterThanOrEqual(60e9);
      expect(v.memoryUsedBytes).toBeLessThanOrEqual(75e9);
      expect(v.powerW).toBeGreaterThanOrEqual(550);
      expect(v.powerW).toBeLessThanOrEqual(700);
      expect(v.temperature).toBeGreaterThanOrEqual(55);
      expect(v.temperature).toBeLessThanOrEqual(66);
      expect(v.memoryTemperature).toBeLessThan(v.temperature);
      expect(v.smClockHz).toBe(1_980_000_000);
      expect(v.replays).toBe(0);
    }
  });

  it('idles a free GPU', () => {
    const { h, i } = g042();
    h.slurm!.gpuAlloc = 1;
    for (let s = 0; s < 60; s++) {
      const v = gpuSample(h, i, 3, NOW + s * 1000);
      expect(v.utilization).toBeLessThanOrEqual(0.01);
      expect(gpuSample(h, i, 0, NOW + s * 1000).utilization).toBeGreaterThanOrEqual(0.9);
      expect(gpuSample(h, i, 1, NOW + s * 1000).utilization).toBeLessThanOrEqual(0.01);
      expect(v.memoryUsedBytes).toBeLessThan(1e9);
      expect(v.powerW).toBeGreaterThanOrEqual(60);
      expect(v.powerW).toBeLessThanOrEqual(80);
      expect(v.temperature).toBeGreaterThanOrEqual(32);
      expect(v.temperature).toBeLessThanOrEqual(36);
      expect(v.smClockHz).toBe(345_000_000);
    }
  });

  it('heats GPU 2 alone, throttles it above 85 °C and counts its replays', () => {
    const { h, i } = g042();
    h.heat = 24;
    for (let s = 0; s < 60; s++) {
      const v = gpuSample(h, i, 2, NOW + s * 1000);
      expect(v.temperature).toBeGreaterThan(91);
      expect(v.temperature).toBeLessThan(93);
      expect(v.smClockHz).toBeGreaterThanOrEqual(1_385_000_000);
      expect(v.smClockHz).toBeLessThanOrEqual(1_435_000_000);
      expect(v.powerW).toBeGreaterThanOrEqual(410);
      expect(v.powerW).toBeLessThanOrEqual(560);
      expect([1, 2, 3]).toContain(v.replays);
    }
    expect(gpuSample(h, i, 1, NOW).temperature).toBeLessThan(80);
  });

  it('gives a heated GPU a memory 8 °C under its cool temperature plus 55 % of the heat', () => {
    const { h, i } = g042();
    const cool = gpuSample(h, i, 2, NOW);
    h.heat = 24;
    const hot = gpuSample(h, i, 2, NOW);
    expect(hot.memoryTemperature - cool.memoryTemperature).toBeCloseTo(0.55 * 24, 6);
    expect(hot.memoryTemperature).toBeLessThan(hot.temperature);
  });

  it('keeps a heated GPU 2 as hot once its jobs have left', () => {
    const { h, i } = g042();
    h.heat = 24;
    h.slurm!.gpuAlloc = 0;
    expect(gpuSample(h, i, 2, NOW).temperature).toBeGreaterThan(91);
    expect(gpuSample(h, i, 2, NOW).temperature).toBeLessThan(93);
    for (const g of [0, 1, 3]) expect(gpuSample(h, i, g, NOW).temperature).toBeLessThan(45);
  });

  it('shows a GPU with an Xid as fallen off: no work, no memory, about 110 W, 345 MHz', () => {
    const { h, i } = g042();
    h.heat = 24;
    h.xid[2] = 79;
    const v = gpuSample(h, i, 2, NOW);
    expect(v.utilization).toBe(0);
    expect(v.memoryUsedBytes).toBe(0);
    expect(v.powerW).toBeGreaterThanOrEqual(105);
    expect(v.powerW).toBeLessThanOrEqual(115);
    expect(v.smClockHz).toBe(345_000_000);
    expect(v.temperature).toBeGreaterThan(91);
    expect(v.temperature).toBeLessThan(93);
    expect(v.replays).toBe(0);
  });

  it('has no numbers for a host with no power, nor before its boot ends', () => {
    const { h, i } = g042();
    const gauges = (v: ReturnType<typeof gpuSample>) => [
      v.temperature,
      v.memoryTemperature,
      v.utilization,
      v.memoryUsedBytes,
      v.powerW,
      v.smClockHz,
    ];
    h.upAt = NOW + 60_000;
    const booting = gpuSample(h, i, 0, NOW);
    expect(gauges(booting).every(Number.isNaN)).toBe(true);
    expect(booting.replays).toBe(0);
    h.upAt = NOW - 1;
    h.power.state = 'off';
    const off = gpuSample(h, i, 0, NOW);
    expect(gauges(off).every(Number.isNaN)).toBe(true);
    expect(off.replays).toBe(0);
  });

  it('gives the same sample for the same inputs, in two worlds of the same seed', () => {
    const a = g042();
    const b = g042();
    a.h.heat = 24;
    b.h.heat = 24;
    expect(gpuSample(a.h, a.i, 2, NOW + 7000)).toEqual(gpuSample(b.h, b.i, 2, NOW + 7000));
  });
});

describe('gpuTotals', () => {
  it('only grows, by the power over 5 s and the replays of each sample', () => {
    const { w, h, i } = g042();
    h.heat = 24;
    const before = gpuTotals(w, 'g042', 2);
    const at = w.now + 5000;
    sampleMetrics(w, at);
    const after = gpuTotals(w, 'g042', 2);
    const v = gpuSample(h, i, 2, at);
    expect(after.energyJ - before.energyJ).toBeCloseTo(v.powerW * 5, 3);
    expect(after.replays - before.replays).toBe(v.replays);
    expect(v.replays).toBeGreaterThan(0);
  });

  it('starts every GPU counter at 0, the backfill adding nothing', () => {
    const w = createWorld(NOW);
    for (let g = 0; g < GPU_BUS_IDS.length; g++) {
      const t = gpuTotals(w, 'g042', g);
      expect(t.energyJ).toBe(0);
      expect(t.replays).toBe(0);
    }
  });

  it('gives a world made later a counter Prometheus can follow: on from the last, or from 0', () => {
    const a = createWorld(NOW);
    for (let t = NOW + 5000; t <= NOW + 600_000; t += 5000) sampleMetrics(a, t);
    const b = createWorld(NOW + 600_000);
    for (let g = 0; g < GPU_BUS_IDS.length; g++) {
      const before = gpuTotals(a, 'g042', g).energyJ;
      const after = gpuTotals(b, 'g042', g).energyJ;
      expect(before).toBeGreaterThan(0);
      expect(after >= before || after === 0).toBe(true);
    }
  });

  it('keeps the energy finite and flat while the host has no power', () => {
    const { w, h, i } = g042();
    sampleMetrics(w, w.now + 5000);
    const before = [0, 1, 2, 3].map((g) => gpuTotals(w, 'g042', g).energyJ);
    h.power.state = 'off';
    // sampleMetrics does not advance w.now: the power-off sample is at 10 s, 5 s after the first.
    expect(gpuSample(h, i, 0, w.now + 10_000).powerW).toBeNaN();
    const samples = w.metrics.samples;
    sampleMetrics(w, w.now + 10_000);
    expect(w.metrics.samples).toBe(samples + 1);
    const after = [0, 1, 2, 3].map((g) => gpuTotals(w, 'g042', g).energyJ);
    after.forEach((e) => expect(Number.isFinite(e)).toBe(true));
    expect(after).toEqual(before);
  });

  it('gives every GPU group as many GPUs as the bus table has', () => {
    for (const group of GROUPS.filter((x) => x.gpus > 0)) {
      expect(group.gpus).toBe(GPU_BUS_IDS.length);
    }
  });

  it('throws for a host with no GPU', () => {
    expect(() => gpuTotals(createWorld(NOW), 'c001', 0)).toThrow('c001 has no GPU');
  });

  it('throws for a GPU the host does not have', () => {
    const w = createWorld(NOW);
    expect(() => gpuTotals(w, 'g042', 4)).toThrow('g042 has no GPU 4');
    expect(() => gpuTotals(w, 'g042', -1)).toThrow('g042 has no GPU -1');
  });
});

describe('gpuSeries', () => {
  // The field of a GPU sample each series holds.
  const FIELDS: [GpuMetric | 'gpuReplays', keyof GpuSample][] = [
    ['gpuTemperature', 'temperature'],
    ['gpuMemoryTemperature', 'memoryTemperature'],
    ['gpuUtilization', 'utilization'],
    ['gpuMemoryUsed', 'memoryUsedBytes'],
    ['gpuPowerW', 'powerW'],
    ['gpuSmClock', 'smClockHz'],
    ['gpuReplays', 'replays'],
  ];

  it('keeps 15 minutes of each GPU series, the same values as gpuSample', () => {
    const { w, h, i } = g042();
    const got = gpuSeries(w, 'g042', 2, 'gpuTemperature');
    expect(got).toHaveLength(180);
    expect(got.at(-1)![0]).toBe(w.now);
    expect(got[0][0]).toBe(w.now - 179 * 5000);
    // Every backfilled point, the oldest included: the backfill reads the GPUs for the last 180.
    for (const [t, v] of got) {
      expect(v, String(t)).toBe(Math.fround(gpuSample(h, i, 2, t).temperature));
    }
    // Every series of every GPU, live samples included: a heated GPU 2 counts replays.
    h.heat = 24;
    sampleMetrics(w, w.now + 5000);
    for (let g = 0; g < GPU_BUS_IDS.length; g++) {
      for (const [metric, field] of FIELDS) {
        const series = gpuSeries(w, 'g042', g, metric);
        const [at, last] = series[series.length - 1];
        expect(at).toBe(w.now + 5000);
        expect(last).toBe(Math.fround(gpuSample(h, i, g, at)[field]));
      }
    }
    expect(gpuSeries(w, 'g042', 2, 'gpuReplays').at(-1)![1]).toBeGreaterThan(0);
  });

  it('throws for a host with no GPU', () => {
    const w = createWorld(NOW);
    expect(() => gpuSeries(w, 'c001', 0, 'gpuTemperature')).toThrow('c001 has no GPU');
    expect(() => gpuSeries(w, 'nope', 0, 'gpuTemperature')).toThrow('nope is not in the inventory');
    expect(() => gpuSeries(w, 'g042', 4, 'gpuTemperature')).toThrow('g042 has no GPU 4');
  });
});
