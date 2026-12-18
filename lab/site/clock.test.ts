import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { after, createWorld, type World } from '../../src/sim/world';
import { startClock } from './clock';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let w: World;
let onChange: ReturnType<typeof vi.fn<() => void>>;
let clock: ReturnType<typeof startClock>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // A new world's first timers are the Operation and Slurm reads, 21 s and more away.
  w = createWorld(NOW);
  onChange = vi.fn();
});

afterEach(() => {
  clock.stop();
  vi.useRealTimers();
});

describe('the clock', () => {
  it('ticks once a second', () => {
    clock = startClock(w, onChange);
    vi.advanceTimersByTime(3000);
    expect(w.now).toBe(NOW + 3000);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('runs a world timer when it is due, between two ticks', () => {
    const ran: number[] = [];
    after(w, 160, (world) => ran.push(world.now));
    clock = startClock(w, onChange);
    vi.advanceTimersByTime(159);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual([NOW + 160]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('runs a timer added after the start on time once rearmed', () => {
    clock = startClock(w, onChange);
    vi.advanceTimersByTime(1000);
    const ran: number[] = [];
    after(w, 160, (world) => ran.push(world.now));
    clock.rearm();
    vi.advanceTimersByTime(159);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual([NOW + 1160]);
  });

  it('leaves no timer once stopped, rearmed or not', () => {
    clock = startClock(w, onChange);
    vi.advanceTimersByTime(1000);
    clock.stop();
    expect(vi.getTimerCount()).toBe(0);
    // A write that comes while the site stops rearms the clock: it stays stopped.
    after(w, 10, () => {});
    clock.rearm();
    expect(vi.getTimerCount()).toBe(0);
  });
});
