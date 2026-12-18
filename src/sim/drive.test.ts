import { beforeEach, describe, expect, it, vi } from 'vitest';
import { catchUp, MAX_CATCH_UP, pumpDelay } from './drive';
import { after, createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// The world time of every tick the driver runs.
const { ticks } = vi.hoisted(() => ({ ticks: [] as number[] }));
vi.mock('./world', async (importOriginal) => {
  const world = await importOriginal<typeof import('./world')>();
  return {
    ...world,
    tick: (...args: Parameters<typeof world.tick>) => {
      ticks.push(args[1]);
      world.tick(...args);
    },
  };
});

beforeEach(() => {
  ticks.length = 0;
});

describe('catchUp', () => {
  it('runs no tick before one is due', () => {
    const w = createWorld(NOW);
    expect(catchUp(w, NOW, NOW + 999)).toBe(NOW);
    expect(ticks).toEqual([]);
  });

  it('runs every tick due and returns the time of the last', () => {
    const w = createWorld(NOW);
    expect(catchUp(w, NOW, NOW + 3500)).toBe(NOW + 3000);
    expect(ticks).toEqual([NOW + 1000, NOW + 2000, NOW + 3000]);
    expect(w.now).toBe(NOW + 3000);
  });

  it('replays a whole minute tick by tick', () => {
    const w = createWorld(NOW);
    expect(catchUp(w, NOW, NOW + 60_000)).toBe(NOW + 60_000);
    expect(ticks).toHaveLength(MAX_CATCH_UP);
    expect(ticks.at(-1)).toBe(NOW + 60_000);
  });

  it('jumps the clock past a minute', () => {
    const w = createWorld(NOW);
    expect(catchUp(w, NOW, NOW + 61_000)).toBe(NOW + 61_000);
    expect(ticks).toHaveLength(MAX_CATCH_UP);
    expect(ticks.at(-1)).toBe(NOW + 60_000);
    expect(w.now).toBe(NOW + 61_000);
  });

  it('still runs the timers of the gap it jumps, in order', () => {
    const w = createWorld(NOW);
    const seen: number[] = [];
    after(w, 300_000, () => seen.push(w.now));
    expect(catchUp(w, NOW, NOW + 600_000)).toBe(NOW + 600_000);
    expect(seen).toEqual([NOW + 300_000]);
  });
});

describe('pumpDelay', () => {
  // A new world has its seeds' timers: these tests start from none.
  const bare = () => {
    const w = createWorld(NOW);
    w.timers.length = 0;
    return w;
  };

  it('is null with no timer waiting', () => {
    expect(pumpDelay(bare(), NOW)).toBeNull();
  });

  it('is the wait until the next timer, 0 when overdue', () => {
    const w = bare();
    after(w, 160, () => {});
    expect(pumpDelay(w, NOW)).toBe(160);
    expect(pumpDelay(w, NOW + 500)).toBe(0);
  });
});
