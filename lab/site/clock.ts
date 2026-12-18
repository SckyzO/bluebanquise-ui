import { catchUp, pumpDelay, TICK_MS } from '../../src/sim/drive';
import { advance, type World } from '../../src/sim/world';

// The site's world on the real clock, driven as the browser's simulator drives it (src/sim/index.ts):
// a tick every second, and a pump for the work scheduled between two ticks. Unlike the browser, it
// never stops for want of a listener.

type Clock = {
  /** Arms the pump again, for a timer added outside the clock: a write. */
  rearm(): void;
  /** Stops the ticks and the pump; a later rearm() arms nothing. */
  stop(): void;
};

/** Starts the clock. `onChange` runs after each tick and each pump. */
export function startClock(world: World, onChange: () => void): Clock {
  let interval: ReturnType<typeof setInterval> | undefined;
  let pump: ReturnType<typeof setTimeout> | undefined;
  // World time of the last tick: ticks are exactly TICK_MS apart in world time, whenever the real
  // timers fire.
  let lastTick = world.now;

  // Work scheduled between two ticks (a drain step every 160 ms…) runs when it is due.
  function arm() {
    clearTimeout(pump);
    pump = undefined;
    const delay = pumpDelay(world, Date.now());
    if (interval === undefined || delay === null) return;
    pump = setTimeout(() => {
      pump = undefined;
      const now = Date.now();
      lastTick = catchUp(world, lastTick, now);
      advance(world, now);
      onChange();
      arm();
    }, delay);
  }

  interval = setInterval(() => {
    lastTick = catchUp(world, lastTick, Date.now());
    onChange();
    arm();
  }, TICK_MS);
  arm();

  return {
    rearm: arm,
    stop() {
      clearInterval(interval);
      clearTimeout(pump);
      interval = undefined;
      pump = undefined;
    },
  };
}
