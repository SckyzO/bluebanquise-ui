import { oneLine } from '../../server/oneLine';
import { catchUp, pumpDelay, TICK_MS } from '../../src/sim/drive';
import { advance, type World } from '../../src/sim/world';

// The site's world on the real clock, driven as the browser's simulator drives it (src/sim/index.ts):
// a tick every second, and a pump for the work scheduled between two ticks. Unlike the browser, it
// never stops for want of a listener, and a throw from the world does not end the process.

type Clock = {
  /** Arms the pump again, for a timer added outside the clock: a write. */
  rearm(): void;
  /** Stops the ticks and the pump; a later rearm() arms nothing. */
  stop(): void;
};

/**
 * Starts the clock. `onChange` runs after each tick and each pump. A tick, a timer or `onChange` that throws
 * gives `log` one line, and the clock goes on, as the browser's timers go on after a throw. It ticks
 * the world `getWorld` gives; when that is another one (a reset's), it starts over from it.
 */
export function startClock(
  getWorld: () => World,
  onChange: () => void,
  log: (line: string) => void
): Clock {
  let interval: ReturnType<typeof setInterval> | undefined;
  let pump: ReturnType<typeof setTimeout> | undefined;
  // The world the clock ticks.
  let world = getWorld();
  // World time of the last tick: ticks are exactly TICK_MS apart in world time, whenever the real
  // timers fire.
  let lastTick = world.now;

  /** Follows a renewed world: the ticks go on from its time, and the pump is armed on its timers. */
  function follow(): void {
    const current = getWorld();
    if (current === world) return;
    world = current;
    lastTick = world.now;
  }

  /** Runs the ticks due by `now`. */
  function tickTo(now: number) {
    follow();
    try {
      lastTick = catchUp(world, lastTick, now);
    } catch (error) {
      // The ticks up to the world's clock count as run, the one that threw included: the next tick
      // does not run its steps again, and comes TICK_MS after it.
      lastTick += Math.floor((world.now - lastTick) / TICK_MS) * TICK_MS;
      throw error;
    }
  }

  // In a Node timer, a throw would end the process. A timer leaves the world before it runs, so one
  // that threw does not run again.
  function survive(work: () => void) {
    try {
      work();
    } catch (error) {
      log(`a tick or a timer failed: ${oneLine(error)}`);
    }
  }

  // Work scheduled between two ticks (a drain step every 160 ms…) runs when it is due.
  function arm() {
    follow();
    clearTimeout(pump);
    pump = undefined;
    const delay = pumpDelay(world, Date.now());
    if (interval === undefined || delay === null) return;
    pump = setTimeout(() => {
      pump = undefined;
      survive(() => {
        const now = Date.now();
        tickTo(now);
        advance(world, now);
      });
      survive(onChange);
      arm();
    }, delay);
  }

  interval = setInterval(() => {
    survive(() => tickTo(Date.now()));
    survive(onChange);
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
