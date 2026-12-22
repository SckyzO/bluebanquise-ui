import { describe, expect, it } from 'vitest';
import { stepFor } from '../../data/range';
import { fromGpuNow } from '../../data/normalize/gpus';
import { gpuRangeSeries } from '../history';
import { gpuSeries, gpuTotals, sampleMetrics } from '../metrics';
import { createWorld, host } from '../world';
import { gpuNow, gpuRangeMatrix } from './gpus';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const NOW_QUERIES = [
  'temperature',
  'memoryTemperature',
  'utilization',
  'memoryUsed',
  'memoryCapacity',
  'power',
  'smClock',
  'xid',
  'pcieReplays',
  'energy',
] as const;

describe('gpuRangeMatrix', () => {
  it('answers one series per GPU of g042, in percent for utilization', () => {
    const w = createWorld(NOW);
    // Two of its four GPUs held by a job for the last 5 minutes, the two others idle.
    const h = host(w, 'g042');
    h.slurm!.gpuAlloc = 2;
    for (let s = 1; s <= 60; s++) sampleMetrics(w, NOW + s * 5000);
    const end = NOW + 5 * MIN;
    const answer = gpuRangeMatrix(w, {
      metric: 'gpuUtilization',
      host: 'g042',
      start: end - 30 * MIN,
      end,
      stepMs: 5000,
    });
    expect(answer.data.result).toHaveLength(4);
    const [first] = answer.data.result;
    expect(first.metric).toEqual({
      instance: 'g042',
      gpu: '0',
      modelName: 'NVIDIA H100 80GB HBM3',
      pci_bus_id: '00000000:41:00.0',
    });
    for (const { metric, values } of answer.data.result) {
      const busy = Number(metric.gpu) < h.slurm!.gpuAlloc;
      for (const [, v] of values.slice(-60)) {
        expect(Number(v), `GPU ${metric.gpu}`).toBeGreaterThanOrEqual(busy ? 90 : 0);
        expect(Number(v), `GPU ${metric.gpu}`).toBeLessThanOrEqual(busy ? 99 : 1);
      }
    }
  });

  it('names the series of a bare metric and not those of an expression', () => {
    const w = createWorld(NOW);
    const q = { host: 'g042', start: NOW - 30 * MIN, end: NOW, stepMs: 5000 };
    const named = gpuRangeMatrix(w, { ...q, metric: 'gpuTemperature' });
    expect(named.data.result[0].metric.__name__).toBe('DCGM_FI_DEV_GPU_TEMP_CELSIUS');
    const clock = gpuRangeMatrix(w, { ...q, metric: 'gpuSmClock' });
    expect(clock.data.result[0].metric.__name__).toBeUndefined();
    expect(Number(clock.data.result[0].values.at(-1)![1])).toBeCloseTo(1980, -1);
  });
});

describe('gpuNow', () => {
  it('answers the now values of g042 at the end asked', () => {
    const w = createWorld(NOW);
    const q = { host: 'g042', start: NOW - 30 * MIN, end: NOW };
    const wire = gpuNow(w, q);
    expect(Object.keys(wire).sort()).toEqual([...NOW_QUERIES].sort());
    const last = gpuRangeSeries(
      w,
      { metric: 'gpuTemperature', host: 'g042', start: NOW - 5000, end: NOW, stepMs: 5000 },
      0
    ).at(-1)!;
    const got = wire.temperature.data.result.find((r) => r.metric.gpu === '0')!;
    expect(Number(got.value[1])).toBeCloseTo(last[1], 2);
    expect(got.value[0]).toBe(NOW / 1000);
    expect(wire.memoryCapacity.data.result.map((r) => Number(r.value[1]))).toEqual([
      80e9, 80e9, 80e9, 80e9,
    ]);
    expect(fromGpuNow(wire)).toHaveLength(4);
  });

  it('sums the energy of a 7-day range on its step', () => {
    const w = createWorld(NOW);
    const start = NOW - 7 * DAY;
    const wire = gpuNow(w, { host: 'g042', start, end: NOW });
    const energy = Number(wire.energy.data.result.find((r) => r.metric.gpu === '0')!.value[1]);
    const stepMs = stepFor(7 * DAY);
    const power = gpuRangeSeries(
      w,
      { metric: 'gpuPowerW', host: 'g042', start, end: NOW, stepMs },
      0
    );
    // Each point of the range's step stands for its step: a 5 s sum reads other points.
    const watts = power.reduce((s, [, v]) => (Number.isFinite(v) ? s + v : s), 0);
    expect(energy).toBeCloseTo((watts * stepMs) / 3.6e9, 6);
    // In kWh: about the mean power over the 168 hours.
    const mean = power.reduce((s, [, v]) => s + v, 0) / power.length;
    const expected = (mean * 168) / 1000;
    expect(energy / expected).toBeGreaterThanOrEqual(0.9);
    expect(energy / expected).toBeLessThanOrEqual(1.1);
  });

  it('counts the replays of GPU 2 during the heat', () => {
    const w = createWorld(NOW);
    host(w, 'g042').heat = 24;
    for (let s = 1; s <= 12; s++) sampleMetrics(w, NOW + s * 5000);
    const end = NOW + 60_000;
    const wire = gpuNow(w, { host: 'g042', start: end - 5 * MIN, end });
    const replays = Object.fromEntries(
      wire.pcieReplays.data.result.map((r) => [r.metric.gpu, Number(r.value[1])])
    );
    expect(replays['2']).toBeGreaterThan(0);
    expect([replays['0'], replays['1'], replays['3']]).toEqual([0, 0, 0]);
  });

  const replaysOf = (wire: ReturnType<typeof gpuNow>, gpu = '2') =>
    Number(wire.pcieReplays.data.result.find((r) => r.metric.gpu === gpu)!.value[1]);

  it('counts the replays of a 7-day range from the counter, the same or more 5 s later', () => {
    const w = createWorld(NOW);
    host(w, 'g042').heat = 24;
    // 16 minutes of heat: the 15-minute ring has moved past its start, and slides on replays.
    let end = NOW;
    for (let s = 1; s <= 192; s++) sampleMetrics(w, (end += 5000));
    expect(gpuSeries(w, 'g042', 2, 'gpuReplays')[0][0]).toBeGreaterThan(w.runStart);
    const counts: number[] = [];
    for (let s = 1; s <= 12; s++) {
      sampleMetrics(w, (end += 5000));
      // The week starts before the run: it counts every replay GPU 2 has counted since its
      // driver loaded, those the ring no longer holds included.
      const week = replaysOf(gpuNow(w, { host: 'g042', start: end - 7 * DAY, end }));
      counts.push(week);
      expect(counts.at(-2) ?? 0, `+${s * 5} s`).toBeLessThanOrEqual(week);
      expect(week, `+${s * 5} s`).toBe(gpuTotals(w, 'g042', 2).replays);
      // A window inside the ring sums its samples there, the start left out.
      const ring = gpuSeries(w, 'g042', 2, 'gpuReplays').filter(
        ([t]) => t > end - 20_000 && t <= end
      );
      expect(ring).toHaveLength(4);
      expect(replaysOf(gpuNow(w, { host: 'g042', start: end - 20_000, end }))).toBe(
        ring.reduce((sum, [, v]) => sum + v, 0)
      );
    }
  });

  it('counts the replays of a heat the ring no longer holds on a range from before the run', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g042');
    h.heat = 24;
    let end = NOW;
    for (let s = 1; s <= 12; s++) sampleMetrics(w, (end += 5000));
    // 16 minutes cool: no replay left in the 15-minute ring.
    h.heat = 0;
    for (let s = 1; s <= 192; s++) sampleMetrics(w, (end += 5000));
    expect(gpuSeries(w, 'g042', 2, 'gpuReplays').every(([, v]) => v === 0)).toBe(true);
    const counted = gpuTotals(w, 'g042', 2).replays;
    expect(counted).toBeGreaterThan(0);
    const wire = gpuNow(w, { host: 'g042', start: end - 7 * DAY, end });
    expect(replaysOf(wire)).toBe(counted);
    // Since the run started, as the 7 days: the start is in the run's own past, not in the ring.
    expect(replaysOf(gpuNow(w, { host: 'g042', start: w.runStart, end }))).toBe(counted);
    expect([replaysOf(wire, '0'), replaysOf(wire, '1'), replaysOf(wire, '3')]).toEqual([0, 0, 0]);
  });

  it('counts no replay after a paused end the ring has moved past', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g042');
    h.heat = 24;
    let end = NOW;
    for (let s = 1; s <= 12; s++) sampleMetrics(w, (end += 5000));
    const paused = end;
    const atPause = gpuTotals(w, 'g042', 2).replays;
    // The heat goes on a minute past the pause, then 16 minutes cool.
    for (let s = 1; s <= 12; s++) sampleMetrics(w, (end += 5000));
    h.heat = 0;
    for (let s = 1; s <= 192; s++) sampleMetrics(w, (end += 5000));
    expect(gpuTotals(w, 'g042', 2).replays).toBeGreaterThan(atPause);
    expect(gpuSeries(w, 'g042', 2, 'gpuReplays')[0][0]).toBeGreaterThan(paused);
    // The counter at the pause is gone with the ring: the window counts the ring's part of it,
    // none here, and never the replays that came after it.
    const got = replaysOf(gpuNow(w, { host: 'g042', start: paused - 7 * DAY, end: paused }));
    expect(got).toBeLessThanOrEqual(atPause);
    expect(got).toBe(0);
  });

  it('counts the energy and the replays across a boot', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g042');
    h.upAt = NOW + 20_000;
    for (let s = 1; s <= 12; s++) sampleMetrics(w, NOW + s * 5000);
    w.now = NOW + 60_000;
    const wire = gpuNow(w, { host: 'g042', start: w.now - 5 * MIN, end: w.now });
    for (const key of ['energy', 'pcieReplays'] as const) {
      expect(wire[key].data.result).toHaveLength(4);
    }
    const gpus = fromGpuNow(wire);
    for (const g of gpus) {
      expect(g.energyKWh).toBeGreaterThan(0);
      expect(g.pcieReplays).not.toBeNull();
    }
  });

  it('answers nothing for a host that does not run, or has no GPU', () => {
    const w = createWorld(NOW);
    const q = { start: NOW - 30 * MIN, end: NOW };
    host(w, 'g042').power.state = 'off';
    for (const name of ['g042', 'c001']) {
      const wire = gpuNow(w, { host: name, ...q });
      for (const key of NOW_QUERIES) expect(wire[key].data.result).toEqual([]);
    }
  });
});
