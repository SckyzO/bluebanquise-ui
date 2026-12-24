import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import type { HostMetric } from '../data/range';
import { rangeSeries } from './history';
import { clusterSeries, gpuSeries, hostSeries } from './metrics';
import { slurmState } from './slurm';
import { serialize } from './serialize';
import { STEPS } from './steps';
import { createWorld, host, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// Up to 50 minutes of the whole cluster: under a second here, and a busy GitHub runner can be far slower.
const LONG_RUN_TIMEOUT = 20_000;

const run = (w: World, seconds: number) => {
  for (let i = 0; i < seconds; i++) tick(w, w.now + 1000, STEPS);
};
const snapshotOf = (w: World) => readWire(serialize(w, w.now), w.now).metrics;
// The ring of each series of a host as a chart reads it: a sample with no value is no point.
const detailOf = (w: World, name: string) => {
  const of = (metric: HostMetric) => ({
    points: hostSeries(w, name, metric)
      .filter(([, v]) => Number.isFinite(v))
      .map(([t, v]) => ({ t, v })),
  });
  return {
    cpu: of('cpu'),
    memory: of('memory'),
    temperature: of('temperature'),
    powerW: of('powerW'),
  };
};
// The power ring the range queries read, as plain points: the snapshot does not hold it.
const ringOf = (w: World, metric: 'clusterPowerW') =>
  clusterSeries(w, metric).map(([t, v]) => ({ t, v }));
const last = <T>(items: T[]): T => items[items.length - 1];

describe('cluster power', () => {
  it('moves visibly over the 30 minutes: at least 6 % between its lowest and highest point', () => {
    const power = ringOf(createWorld(NOW), 'clusterPowerW').map((p) => p.v);
    expect(power).toHaveLength(360);
    const mean = power.reduce((a, b) => a + b, 0) / power.length;
    expect((Math.max(...power) - Math.min(...power)) / mean).toBeGreaterThan(0.06);
  });
});

describe('allocation history', () => {
  it('is not constant over the 30 minutes: at least 1.5 points apart, inside 0.75 to 0.85  , with no jump at the present', () => {
    const w = createWorld(NOW);
    const ratio = snapshotOf(w).cpuAllocRatio.points.map((p) => p.v);
    expect(Math.max(...ratio) - Math.min(...ratio)).toBeGreaterThan(0.015);
    expect(Math.min(...ratio)).toBeGreaterThan(0.75);
    expect(Math.max(...ratio)).toBeLessThan(0.85);
    expect(Math.abs(ratio[359] - ratio[358])).toBeLessThan(0.01);
  });
});

describe('the GPU allocation history', () => {
  it('is not the CPU history shifted: the two curves differ in shape over the 30 minutes', () => {
    const w = createWorld(NOW);
    const cpu = clusterSeries(w, 'cpuAllocRatio').map(([, v]) => v);
    const gpu = clusterSeries(w, 'gpuAllocRatio').map(([, v]) => v);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const [mc, mg] = [mean(cpu), mean(gpu)];
    const cov = cpu.reduce((n, c, i) => n + (c - mc) * (gpu[i] - mg), 0);
    const norm = (xs: number[], m: number) => Math.sqrt(xs.reduce((n, x) => n + (x - m) ** 2, 0));
    const correlation = cov / (norm(cpu, mc) * norm(gpu, mg));
    expect(Math.abs(correlation)).toBeLessThan(0.9);
    // And it still moves, and joins the present without a jump.
    expect(Math.max(...gpu) - Math.min(...gpu)).toBeGreaterThan(0.008);
    expect(Math.abs(gpu[359] - gpu[358])).toBeLessThan(0.01);
  });
});

describe('cluster series', () => {
  it(
    'are sampled every 5 s and keep at most 360 points',
    () => {
      const w = createWorld(NOW);
      run(w, 3000);
      const { cpuAllocRatio } = snapshotOf(w);
      const series = [ringOf(w, 'clusterPowerW'), cpuAllocRatio.points];
      for (const points of series) {
        expect(points).toHaveLength(360);
        const gaps = points.slice(1).map((p, i) => p.t - points[i].t);
        expect(new Set(gaps)).toEqual(new Set([5000]));
        expect(last(points).t).toBe(w.now);
      }
    },
    LONG_RUN_TIMEOUT
  );

  it('follow the power state: powering 32 nodes off lowers the next sample', () => {
    const w = createWorld(NOW);
    run(w, 10);
    const before = last(ringOf(w, 'clusterPowerW')).v;
    for (const h of w.hosts.filter((x) => x.inv.group === 'fn_compute').slice(0, 32)) {
      h.power = { state: 'off', detail: '' };
    }
    run(w, 5);
    expect(last(ringOf(w, 'clusterPowerW')).v).toBeLessThan(before - 32 * 250);
  });

  it("match the scheduler's allocation at sample time", () => {
    const w = createWorld(NOW);
    run(w, 600);
    const nodes = w.hosts.flatMap((h) => (h.slurm === null ? [] : [h.slurm]));
    const alloc = nodes.reduce((n, s) => n + s.alloc, 0);
    const total = nodes.reduce((n, s) => n + s.cpus, 0);
    expect(alloc).toBeGreaterThan(0);
    const { cpuAllocRatio } = snapshotOf(w);
    expect(last(cpuAllocRatio.points).t).toBe(w.now);
    expect(last(cpuAllocRatio.points).v).toBeCloseTo(alloc / total, 3);
  });
});

describe('host series', () => {
  it('are deterministic and do not consume the world RNG', () => {
    const a = createWorld(NOW);
    const b = createWorld(NOW);
    run(a, 120);
    for (let i = 0; i < 120; i++) {
      tick(b, b.now + 1000, STEPS);
      detailOf(b, 'c001');
      snapshotOf(b);
    }
    expect(b.rand()).toBe(a.rand());
    expect(detailOf(b, 'c001')).toEqual(detailOf(a, 'c001'));
    expect(detailOf(createWorld(NOW), 'g001')).toEqual(detailOf(createWorld(NOW), 'g001'));
  });

  it('cover the last 15 minutes, every 5 s', () => {
    const w = createWorld(NOW);
    run(w, 1000);
    const { cpu, memory, temperature, powerW } = detailOf(w, 'c001');
    for (const series of [cpu, memory, temperature, powerW]) {
      expect(series.points).toHaveLength(180);
      expect(last(series.points).t).toBe(w.now);
      expect(series.points[0].t).toBe(w.now - 179 * 5000);
    }
  });

  it('read 0 W and no CPU load from the time a powered-off host went off', () => {
    const w = createWorld(NOW);
    run(w, 600);
    host(w, 'c001').power = { state: 'off', detail: '' };
    const offAt = w.now;
    run(w, 120);
    const { cpu, powerW, memory } = detailOf(w, 'c001');
    const after = (s: { points: { t: number; v: number }[] }) =>
      s.points.filter((p) => p.t > offAt);
    const before = (s: { points: { t: number; v: number }[] }) =>
      s.points.filter((p) => p.t <= offAt);
    expect(after(powerW).length).toBeGreaterThanOrEqual(23);
    expect(after(powerW).every((p) => p.v === 0)).toBe(true);
    expect(after(cpu).every((p) => p.v === 0)).toBe(true);
    expect(after(memory).every((p) => p.v === 0)).toBe(true);
    expect(before(powerW).every((p) => p.v > 100)).toBe(true);
  });

  it('read no CPU load, no memory, a cold chassis and no power point once a host lost its power', () => {
    const w = createWorld(NOW);
    run(w, 600);
    host(w, 'c001').power = { state: 'bmc', detail: 'rack power lost', lost: true };
    const lostAt = w.now;
    run(w, 120);
    const { cpu, memory, temperature, powerW } = detailOf(w, 'c001');
    const after = (s: { points: { t: number; v: number }[] }) =>
      s.points.filter((p) => p.t > lostAt);
    expect(after(cpu).length).toBeGreaterThanOrEqual(23);
    expect(after(cpu).every((p) => p.v === 0)).toBe(true);
    expect(after(memory).every((p) => p.v === 0)).toBe(true);
    // The chassis cools to the room's 23 °C, as a host powered off does.
    expect(after(temperature).every((p) => p.v > 22 && p.v < 24)).toBe(true);
    // No BMC answers for it: the power has no point, as for a mute BMC.
    expect(last(powerW.points).t).toBeLessThanOrEqual(lostAt);
  });

  it('keep a drained node at no CPU load over the whole backfill', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c017').slurm).toMatchObject({ drain: true, alloc: 0 });
    const load = detailOf(w, 'c017').cpu.points.map((p) => p.v);
    expect(load).toHaveLength(180);
    expect(Math.max(...load)).toBe(0);
  });

  it('have no power point while the BMC does not answer', () => {
    const w = createWorld(NOW);
    run(w, 60);
    host(w, 'c002').power = { state: 'bmc', detail: 'timeout' };
    run(w, 10);
    const { powerW, cpu } = detailOf(w, 'c002');
    expect(last(powerW.points).t).toBeLessThan(w.now);
    expect(last(cpu.points).t).toBe(w.now);
  });

  it('do not follow the heat of a scenario, which GPU 2 of the node alone takes', () => {
    const w = createWorld(NOW);
    const cool = createWorld(NOW);
    host(w, 'g001').heat = 24;
    run(w, 10);
    run(cool, 10);
    const gpu2 = (of: World) => last(gpuSeries(of, 'g001', 2, 'gpuTemperature'))[1];
    expect(gpu2(w)).toBeGreaterThan(gpu2(cool) + 10);
    expect(detailOf(w, 'g001').temperature).toEqual(detailOf(cool, 'g001').temperature);
  });

  it("read mg1's memory between its two thresholds from the time its baseline alert went pending", () => {
    const w = createWorld(NOW);
    const alert = w.alerts.find((a) => a.name === 'HostOutOfMemory' && a.host === 'mg1');
    expect(alert).toMatchObject({ state: 'pending', summary: 'Memory available below 10% on mg1' });
    const since = alert!.since;
    const memory = () => detailOf(w, 'mg1').memory.points;
    // The warning fires above 90 % used, the critical above 95 %.
    const low = ({ v }: { v: number }) => v > 90 && v < 95;
    const from = (points: { t: number; v: number }[]) => points.filter((p) => p.t >= since);
    // The backfill: room before, full from then on.
    expect(from(memory()).length).toBeGreaterThanOrEqual(41);
    expect(from(memory()).every(low)).toBe(true);
    expect(
      memory()
        .filter((p) => p.t < since)
        .every((p) => p.v < 75)
    ).toBe(true);
    // And while the fault lasts: the alert fires, the memory stays full.
    run(w, 600);
    expect(alert!.state).toBe('firing');
    expect(from(memory()).length).toBeGreaterThanOrEqual(161);
    expect(from(memory()).every(low)).toBe(true);
  });

  it(
    "keep c288's memory under 75 %, as any compute node",
    () => {
      const w = createWorld(NOW);
      run(w, 600);
      const memory = detailOf(w, 'c288').memory.points;
      expect(memory).toHaveLength(180);
      expect(memory.every((p) => p.v < 75)).toBe(true);
    },
    LONG_RUN_TIMEOUT
  );

  it("draw mg1's memory before the ring as it was before mg1 ran out", () => {
    const w = createWorld(NOW);
    const since = w.alerts.find((a) => a.name === 'HostOutOfMemory' && a.host === 'mg1')!.since;
    const ring = hostSeries(w, 'mg1', 'memory');
    const before = ring.filter(([t]) => t < since).map(([, v]) => v);
    const [low, high] = [Math.min(...before), Math.max(...before)];
    // A day of generated past, short of the 10 minutes that slide to the ring.
    const past = rangeSeries(w, {
      metric: 'memory',
      host: 'mg1',
      start: NOW - 24 * 3_600_000,
      end: ring[0][0] - 10 * 60_000,
      stepMs: 300_000,
    }).map(([, v]) => v);
    expect(past.length).toBeGreaterThan(280);
    expect(Math.min(...past)).toBeGreaterThanOrEqual(low - (high - low));
    expect(Math.max(...past)).toBeLessThanOrEqual(high + (high - low));
  });

  it('keep only the points of the window after a clock jump', () => {
    const w = createWorld(NOW);
    run(w, 60);
    const hour = 3_600_000;
    tick(w, w.now + hour, STEPS);
    expect(detailOf(w, 'c001').cpu.points).toHaveLength(1);
    expect(snapshotOf(w).cpuAllocRatio.points).toHaveLength(1);
    run(w, 10);
    expect(detailOf(w, 'c001').cpu.points).toHaveLength(3);
  });
});

describe('snapshot metrics', () => {
  it('are the same object until a sample is taken', () => {
    const w = createWorld(NOW);
    run(w, 5);
    const first = snapshotOf(w);
    run(w, 4);
    expect(snapshotOf(w)).toBe(first);
    run(w, 1);
    const next = snapshotOf(w);
    expect(next).not.toBe(first);
    expect(next.cpuAllocRatio.points).toHaveLength(360);
  });
});

describe('the seeded cluster', () => {
  it('keeps its figures', () => {
    const w = createWorld(NOW);
    run(w, 600);
    const states: Record<string, number> = {};
    for (const h of w.hosts) {
      if (h.slurm === null) continue;
      const s = slurmState(h.slurm);
      states[s] = (states[s] ?? 0) + 1;
    }
    expect(last(clusterSeries(w, 'cpuAllocRatio'))[1]).toBe(0.8192997685185185);
    expect(states).toEqual({ alloc: 361, idle: 73, drain: 5, mix: 8, down: 1 });
    expect(w.running.size).toBe(120);
    expect(w.pending).toHaveLength(29);
    // The generator is where the journal leaves it: every line draws, and a host that runs writes
    // lines whatever its BMC says (c330), not while it boots.
    expect(w.rand()).toBe(0.03734625596553087);
  });
});

describe('GPU allocation ratio', () => {
  it('is the GPUs allocated over the GPUs of the GPU nodes, drained and down included, in [0, 1]', () => {
    const w = createWorld(NOW);
    run(w, 600);
    host(w, 'g001').slurm!.drain = true;
    host(w, 'g002').slurm!.down = true;
    run(w, 5);
    const gpuNodes = w.hosts.filter((h) => h.slurm !== null && h.slurm.gpus > 0);
    expect(gpuNodes).toHaveLength(64);
    const alloc = gpuNodes.reduce((n, h) => n + h.slurm!.gpuAlloc, 0);
    const total = gpuNodes.reduce((n, h) => n + h.slurm!.gpus, 0);
    expect(total).toBe(256);
    const ratio = last(clusterSeries(w, 'gpuAllocRatio'))[1];
    expect(ratio).toBeCloseTo(alloc / total, 12);
    expect(last(snapshotOf(w).gpuAllocRatio.points).v).toBeCloseTo(alloc / total, 3);
    for (const [, v] of clusterSeries(w, 'gpuAllocRatio')) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

// The backfill is the costliest part of making a world, so it is written for speed (#232). Each
// digest is of every bit it writes: a change of speed must leave them as they are, and a change of
// the numbers themselves brings new ones.
describe('the numbers of the backfill', () => {
  // FNV-1a over the bytes of the numbers.
  function digest(values: Float32Array | Float64Array): string {
    let h = 0x811c9dc5;
    for (const byte of new Uint8Array(values.buffer)) h = Math.imul(h ^ byte, 0x01000193);
    return (h >>> 0).toString(16);
  }

  it('are the same to the bit', () => {
    const { metrics } = createWorld(NOW);
    const scales = [...metrics.scales].sort(([a], [b]) => (a < b ? -1 : 1));
    expect({
      hosts: digest(metrics.hosts),
      gpus: digest(metrics.gpus),
      clusterPowerW: digest(metrics.cluster.clusterPowerW),
      cpuAllocRatio: digest(metrics.cluster.cpuAllocRatio),
      gpuAllocRatio: digest(metrics.cluster.gpuAllocRatio),
      noScale: scales.filter(([, s]) => s === null).map(([key]) => key),
      scales: digest(
        Float64Array.from(scales.flatMap(([, s]) => (s === null ? [] : [s.min, s.max, s.mean])))
      ),
    }).toMatchInlineSnapshot(`
      {
        "clusterPowerW": "869862f6",
        "cpuAllocRatio": "2e5d6d6d",
        "gpuAllocRatio": "fc3f24d9",
        "gpus": "892ee90a",
        "hosts": "dc18a8dd",
        "noScale": [
          "powerW/c330",
        ],
        "scales": "8e9fda5e",
      }
    `);
  });
});
