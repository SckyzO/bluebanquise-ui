import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { after, createWorld, type World } from '../../src/sim/world';
import { startClock } from './clock';
import { createWorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// A last step in every tick, which records the tick's time and throws at `failAt`: no step of the
// simulator throws on purpose.
const { probe } = vi.hoisted(() => ({ probe: { ticks: [] as number[], failAt: -1 } }));
vi.mock('../../src/sim/steps', async (importOriginal) => {
  const steps = await importOriginal<typeof import('../../src/sim/steps')>();
  const last = (_w: World, now: number) => {
    probe.ticks.push(now);
    if (now === probe.failAt) throw new Error('step boom');
  };
  return { ...steps, STEPS: [...steps.STEPS, last] };
});

let w: World;
let onChange: ReturnType<typeof vi.fn<() => void>>;
let logged: string[];
let clock: ReturnType<typeof startClock>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // A new world's first timers are the Operation and Slurm reads, 21 s and more away.
  w = createWorld(NOW);
  onChange = vi.fn();
  logged = [];
  probe.ticks = [];
  probe.failAt = -1;
});

afterEach(() => {
  clock.stop();
  vi.useRealTimers();
});

const start = () =>
  startClock(
    () => w,
    onChange,
    (line) => logged.push(line)
  );

describe('the clock', () => {
  it('ticks once a second', () => {
    clock = start();
    vi.advanceTimersByTime(3000);
    expect(w.now).toBe(NOW + 3000);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(logged).toEqual([]);
  });

  it('runs a world timer when it is due, between two ticks', () => {
    const ran: number[] = [];
    after(w, 160, (world) => ran.push(world.now));
    clock = start();
    vi.advanceTimersByTime(159);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual([NOW + 160]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('runs a timer added after the start on time once rearmed', () => {
    clock = start();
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
    clock = start();
    vi.advanceTimersByTime(1000);
    clock.stop();
    expect(vi.getTimerCount()).toBe(0);
    // A write that comes while the site stops rearms the clock: it stays stopped.
    after(w, 10, () => {});
    clock.rearm();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a renewed world', () => {
  it('is ticked from its own time, and the old one stands still', () => {
    const ref = createWorldRef(w);
    clock = startClock(ref.get, onChange, (line) => logged.push(line));
    vi.advanceTimersByTime(5000);
    expect(w.now).toBe(NOW + 5000);
    const renewed = ref.renew(NOW + 5000);
    vi.advanceTimersByTime(1000);
    expect(renewed.now).toBe(NOW + 6000);
    expect(w.now).toBe(NOW + 5000);
    expect(logged).toEqual([]);
  });

  it('has its timers run on time between two ticks', () => {
    const ref = createWorldRef(w);
    clock = startClock(ref.get, onChange, (line) => logged.push(line));
    vi.advanceTimersByTime(5000);
    const renewed = ref.renew(NOW + 5000);
    const ran: number[] = [];
    after(renewed, 160, (world) => ran.push(world.now));
    // A reset rearms the clock, as a write does.
    clock.rearm();
    vi.advanceTimersByTime(160);
    expect(ran).toEqual([NOW + 5160]);
  });
});

describe('a throw in the world', () => {
  it('from a timer is logged once, and the clock and the later timers go on', () => {
    const ran: number[] = [];
    after(w, 160, () => {
      throw new Error('boom');
    });
    after(w, 1500, (world) => ran.push(world.now));
    clock = start();
    vi.advanceTimersByTime(160);
    expect(logged).toEqual(['a tick or a timer failed: Error: boom']);
    // The pump that threw still reports its changes.
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2840);
    // The timer left the world before it ran: it does not throw again.
    expect(logged).toHaveLength(1);
    expect(ran).toEqual([NOW + 1500]);
    expect(w.now).toBe(NOW + 3000);
    // The pumps at 160 and 1500, the ticks at 1000, 2000 and 3000.
    expect(onChange).toHaveBeenCalledTimes(5);
  });

  it('from a tick is logged once, and that tick is not run again', () => {
    probe.failAt = NOW + 2000;
    clock = start();
    vi.advanceTimersByTime(4000);
    expect(logged).toEqual(['a tick or a timer failed: Error: step boom']);
    expect(probe.ticks).toEqual([NOW + 1000, NOW + 2000, NOW + 3000, NOW + 4000]);
    expect(w.now).toBe(NOW + 4000);
    expect(onChange).toHaveBeenCalledTimes(4);
  });
});

describe('a throw in onChange', () => {
  it('is logged once, and the next tick still comes and calls onChange again', () => {
    onChange.mockImplementationOnce(() => {
      throw new Error('change boom');
    });
    clock = start();
    vi.advanceTimersByTime(1000);
    expect(logged).toEqual(['a tick or a timer failed: Error: change boom']);
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(w.now).toBe(NOW + 2000);
    expect(logged).toHaveLength(1);
  });
});
