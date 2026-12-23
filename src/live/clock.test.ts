import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserClock, createServerClock } from './clock';

const START = Date.parse('2026-12-23T10:00:00Z');
const header = (ms: number) => new Date(ms).toUTCString();

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createServerClock', () => {
  it("gives the server's time when the browser is 5 minutes late", () => {
    const clock = createServerClock(browserClock);
    expect(clock.now()).toBe(START);
    clock.heard(header(START + 300_000));
    expect(clock.now()).toBe(START + 300_000);
    vi.advanceTimersByTime(10_000);
    expect(clock.now()).toBe(START + 310_000);
  });

  it("gives the server's time when the browser is ahead", () => {
    const clock = createServerClock(browserClock);
    clock.heard(header(START - 60_000));
    expect(clock.now()).toBe(START - 60_000);
  });

  it("keeps the browser's own time when it is 1.5 s late", () => {
    vi.setSystemTime(START - 1_500);
    const clock = createServerClock(browserClock);
    clock.heard(header(START));
    expect(clock.now()).toBe(START - 1_500);
  });

  it('does not move at each answer, whose Date is in whole seconds', () => {
    const clock = createServerClock(browserClock);
    clock.heard(header(START + 300_000));
    vi.advanceTimersByTime(900);
    clock.heard(header(START + 300_000));
    expect(clock.now()).toBe(START + 300_900);
  });

  it("goes back to the browser's own time once it is right again", () => {
    const clock = createServerClock(browserClock);
    clock.heard(header(START + 300_000));
    vi.setSystemTime(START + 301_500);
    clock.heard(header(START + 301_000));
    expect(clock.now()).toBe(START + 301_500);
  });

  it.each([null, '', 'yesterday'])('changes nothing for the header %j', (date) => {
    const clock = createServerClock(browserClock);
    clock.heard(header(START + 300_000));
    clock.heard(date);
    expect(clock.now()).toBe(START + 300_000);
  });
});

describe('browserClock', () => {
  it('runs once after a time, again and again every period, and not once cancelled', () => {
    const once = vi.fn();
    const often = vi.fn();
    const never = vi.fn();
    browserClock.after(1_000, once);
    const stop = browserClock.every(1_000, often);
    browserClock.after(1_000, never)();
    vi.advanceTimersByTime(3_000);
    expect(once).toHaveBeenCalledTimes(1);
    expect(often).toHaveBeenCalledTimes(3);
    expect(never).not.toHaveBeenCalled();
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
