import { describe, expect, it, vi } from 'vitest';
import { createDirector } from './director';
import { SCENARIOS } from './scenarios';
import { sampleMetrics } from './metrics';
import { advance, createWorld } from './world';

describe('director testSource', () => {
  const world = createWorld(Date.UTC(2026, 11, 14));
  const director = createDirector({
    scenarios: SCENARIOS,
    world: () => world,
    run: () => '',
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
      scenarios: SCENARIOS,
      world: () => world,
      run: () => '',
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
      scenarios: SCENARIOS,
      world: () => world,
      run: () => '',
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
      scenarios: SCENARIOS,
      world: () => createWorld(Date.UTC(2026, 11, 14)),
      run: () => '',
      store: {} as never,
      publish: () => {},
      rebuild: () => {},
      identify,
    });
    director.setIdentity({ user: 'jdoe', role: 'viewer' });
    expect(identify).toHaveBeenCalledWith({ user: 'jdoe', role: 'viewer' });
  });
});

describe('director autoplay interval', () => {
  const NOW = Date.UTC(2026, 11, 14, 8);
  function rack(autoplayMs?: number) {
    const world = createWorld(NOW);
    const director = createDirector(
      {
        scenarios: SCENARIOS,
        world: () => world,
        run: () => 'job-1',
        store: {
          claim: vi.fn(),
          addLogbookEntry: vi.fn(),
          plan: vi.fn(),
          planStarts: vi.fn(),
          planEnds: vi.fn(),
        },
        publish: () => {},
        rebuild: () => {},
        identify: () => {},
      },
      autoplayMs
    );
    director.select('rack');
    director.autoplay(true);
    return { world, director };
  }

  it('waits the given interval between two steps', () => {
    const { world, director } = rack(45_000);
    expect(director.getState().step).toBe(0);
    advance(world, NOW + 44_999);
    expect(director.getState().step).toBe(0);
    advance(world, NOW + 45_000);
    expect(director.getState().step).toBe(1);
  });

  it('waits 7 s without an argument', () => {
    const { world, director } = rack();
    advance(world, NOW + 6_999);
    expect(director.getState().step).toBe(0);
    advance(world, NOW + 7_000);
    expect(director.getState().step).toBe(1);
  });
});
