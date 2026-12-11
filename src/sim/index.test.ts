import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from './index';
import { after, createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// The world time of every tick the source runs.
const { ticks } = vi.hoisted(() => ({ ticks: [] as number[] }));
vi.mock('./world', async (importOriginal) => {
  const world = await importOriginal<typeof import('./world')>();
  return {
    ...world,
    tick: (w: Parameters<typeof world.tick>[0], now: number) => {
      ticks.push(now);
      world.tick(w, now);
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  ticks.length = 0;
});

// The real timers fire late by `ms`: the system clock moves, the fake timers move with it.
const late = (ms: number) => vi.setSystemTime(Date.now() + ms);

afterEach(() => {
  vi.useRealTimers();
});

describe('createSimulatorSource', () => {
  it('keeps the same snapshot between ticks and gives a new one after a tick', () => {
    const source = createSimulatorSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    const first = source.getSnapshot();
    expect(first.now).toBe(NOW);

    vi.advanceTimersByTime(999);
    expect(source.getSnapshot()).toBe(first);
    expect(listener).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    const second = source.getSnapshot();
    expect(second).not.toBe(first);
    expect(second.now).toBe(NOW + 1000);
    expect(source.getSnapshot()).toBe(second);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('builds the snapshot from the wire formats of the world', () => {
    const snapshot = createSimulatorSource().getSnapshot();
    expect(snapshot.hosts).toHaveLength(488);
    expect(snapshot.hosts.find((h) => h.name === 'c017')).toMatchObject({
      latched: true,
      fed: 'maintenance',
      hiddenError: true,
    });
    expect(snapshot.sources.slurm).toMatchObject({ version: '1.0.0', refresh: 30 });
    expect(snapshot.sources.loki).toMatchObject({ state: 'ok', asOf: NOW, version: null });
    expect(snapshot.events.length).toBeGreaterThan(0);
    expect(snapshot.actions).toHaveLength(3);
  });

  it('runs work scheduled between two ticks when it is due', () => {
    const world = createWorld(NOW);
    let ranAt = 0;
    after(world, 160, (w) => (ranAt = w.now));
    const source = createSimulatorSource(world);
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);

    vi.advanceTimersByTime(159);
    expect(ranAt).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ranAt).toBe(NOW + 160);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().now).toBe(NOW + 160);
    unsubscribe();
  });

  it('stops ticking when the last listener leaves, and leaves no timer behind', () => {
    const source = createSimulatorSource();
    const a = source.subscribe(() => {});
    const b = source.subscribe(() => {});
    a();
    vi.advanceTimersByTime(1000);
    expect(source.getSnapshot().now).toBe(NOW + 1000);
    b();
    expect(vi.getTimerCount()).toBe(0);
    const before = source.getSnapshot();
    vi.advanceTimersByTime(5000);
    expect(source.getSnapshot()).toBe(before);
  });

  it('gives the detail of a host, or null for a host it does not know', () => {
    const source = createSimulatorSource();
    expect(source.hostDetail('c330')).toMatchObject({
      host: { name: 'c330', power: 'bmc' },
      inventory: { group: 'fn_compute', rack: 'r11', bmcIp: '10.30.5.80' },
    });
    expect(source.hostDetail('zz9')).toBeNull();
  });

  it('ticks exactly 1000 ms apart in world time, however late the timers fire', () => {
    const source = createSimulatorSource();
    const unsubscribe = source.subscribe(() => {});
    for (let i = 0; i < 5; i++) {
      late(7);
      vi.advanceTimersByTime(1000);
    }
    expect(ticks).toEqual([1, 2, 3, 4, 5].map((s) => NOW + s * 1000));
    expect(source.getSnapshot().now).toBe(NOW + 5000);

    // A timer 2 s late: the ticks it missed run at once, still on the 1 s grid.
    late(2000);
    vi.advanceTimersByTime(1000);
    expect(ticks.slice(5)).toEqual([6, 7, 8].map((s) => NOW + s * 1000));
    unsubscribe();
  });

  it('after a gap longer than a minute, runs 60 ticks then jumps to real time', () => {
    const world = createWorld(NOW);
    let ranAt = 0;
    after(world, 300_000, (w) => (ranAt = w.now));
    const source = createSimulatorSource(world);
    source.subscribe(() => {})();
    vi.setSystemTime(NOW + 600_000);

    // Timers are overdue: the pump fires at once.
    const unsubscribe = source.subscribe(() => {});
    vi.advanceTimersByTime(0);
    expect(ticks).toHaveLength(60);
    expect(ticks.at(-1)).toBe(NOW + 60_000);
    expect(ranAt).toBe(NOW + 300_000);
    expect(world.now).toBe(NOW + 600_000);
    expect(source.getSnapshot().now).toBe(NOW + 600_000);

    vi.advanceTimersByTime(1000);
    expect(ticks).toHaveLength(61);
    expect(ticks.at(-1)).toBe(NOW + 601_000);
    unsubscribe();
  });
});
