// How a clock drives the world. The caller owns the clock and the timers: it gives `now`, so this
// file is pure and the browser and the lab's site share it.
import { STEPS } from './steps';
import { advance, nextDue, tick, type World } from './world';

export const TICK_MS = 1000;
// Ticks replayed at most after a sleep: a background tab runs its timers about once a minute, so a
// minute is replayed tick by tick. A longer gap (no listener, a laptop asleep) jumps the clock.
export const MAX_CATCH_UP = 60;

/**
 * Runs every tick due by `now` after `lastTick`, at most MAX_CATCH_UP of them, and returns the
 * world time of the last. Ticks are exactly TICK_MS apart in world time, whenever the real timers
 * fire. Past the limit, the clock jumps to `now` and that is returned: the timers scheduled in the
 * gap still run, in order, but the ticks of the gap do not, and the next tick comes TICK_MS after
 * `now`.
 */
export function catchUp(world: World, lastTick: number, now: number): number {
  for (let n = 0; lastTick + TICK_MS <= now; n++) {
    if (n === MAX_CATCH_UP) {
      advance(world, now);
      return now;
    }
    lastTick += TICK_MS;
    tick(world, lastTick, STEPS);
  }
  return lastTick;
}

/** Milliseconds until the next timer of the world (a drain step every 160 ms…): 0 when it is
 * overdue, null when none waits. */
export function pumpDelay(world: World, now: number): number | null {
  const due = nextDue(world);
  return due === null ? null : Math.max(0, due - now);
}
