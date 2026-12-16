import { describe, expect, it, vi } from 'vitest';
import { createDirector } from './director';
import { sampleMetrics } from './metrics';
import { createWorld } from './world';

describe('director testSource', () => {
  const world = createWorld(Date.UTC(2026, 11, 14));
  const director = createDirector({
    world: () => world,
    act: {} as never,
    store: {} as never,
    publish: () => {},
    rebuild: () => {},
    identify: () => {},
  });

  it('is the same twice and between 5 and 40 ms', () => {
    for (const key of ['prometheus', 'alertmanager', 'loki', 'supervision', 'operation', 'slurm']) {
      const { latencyMs } = director.testSource(key);
      expect(director.testSource(key).latencyMs).toBe(latencyMs);
      expect(Number.isInteger(latencyMs)).toBe(true);
      expect(latencyMs).toBeGreaterThanOrEqual(5);
      expect(latencyMs).toBeLessThanOrEqual(40);
    }
  });
});

describe('director runStart', () => {
  it('is the world clock at its creation, and stays when the clock moves', () => {
    const start = Date.UTC(2026, 11, 14, 8);
    const world = createWorld(start);
    const director = createDirector({
      world: () => world,
      act: {} as never,
      store: {} as never,
      publish: () => {},
      rebuild: () => {},
      identify: () => {},
    });
    world.now += 600_000;
    expect(director.runStart()).toBe(start);
  });
});

describe('director measuredSince', () => {
  const MIN = 60_000;
  const start = Date.UTC(2026, 11, 14, 8);
  function setup() {
    const world = createWorld(start);
    const director = createDirector({
      world: () => world,
      act: {} as never,
      store: {} as never,
      publish: () => {},
      rebuild: () => {},
      identify: () => {},
    });
    // Runs the clock on to `minutes` after the start, a sample every 5 s.
    const run = (minutes: number) => {
      for (let t = world.now + 5000; t <= start + minutes * MIN; t += 5000) {
        world.now = t;
        sampleMetrics(world, t);
      }
    };
    return { world, director, run };
  }

  it('is the run start while the ring still holds the backfill', () => {
    const { director } = setup();
    expect(director.measuredSince('cpu', 'c001')).toBe(start);
    expect(director.measuredSince('clusterPowerW')).toBe(start);
  });

  it("is the ring's oldest sample of that series once the run outlives the ring", () => {
    const { director, run } = setup();
    run(20);
    // The host ring holds 15 minutes, the cluster ring 30.
    expect(director.measuredSince('cpu', 'c001')).toBe(start + 5 * MIN + 5000);
    expect(director.measuredSince('clusterPowerW')).toBe(start);
    run(55);
    expect(director.measuredSince('cpu', 'c001')).toBe(start + 40 * MIN + 5000);
    expect(director.measuredSince('clusterPowerW')).toBe(start + 25 * MIN + 5000);
  });
});

describe('director setIdentity', () => {
  it('tells the simulator who is logged in', () => {
    const identify = vi.fn();
    const director = createDirector({
      world: () => createWorld(Date.UTC(2026, 11, 14)),
      act: {} as never,
      store: {} as never,
      publish: () => {},
      rebuild: () => {},
      identify,
    });
    director.setIdentity({ user: 'jdoe', role: 'viewer' });
    expect(identify).toHaveBeenCalledWith({ user: 'jdoe', role: 'viewer' });
  });
});
