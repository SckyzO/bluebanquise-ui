import { describe, expect, it } from 'vitest';
import { createDirector } from './director';
import { createWorld } from './world';

describe('director testSource', () => {
  const world = createWorld(Date.UTC(2026, 11, 14));
  const director = createDirector({
    world: () => world,
    act: {} as never,
    publish: () => {},
    rebuild: () => {},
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
      publish: () => {},
      rebuild: () => {},
    });
    world.now += 600_000;
    expect(director.runStart()).toBe(start);
  });
});
