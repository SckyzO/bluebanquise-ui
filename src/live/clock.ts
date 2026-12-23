// The time and the timers of the live source, passed in so that its tests hold them.

export type Clock = {
  now(): number;
  /** Runs again and again; gives back the function that stops it. */
  every(ms: number, run: () => void): () => void;
  /** Runs once; gives back the function that cancels it. */
  after(ms: number, run: () => void): () => void;
};

export const browserClock: Clock = {
  now: () => Date.now(),
  every(ms, run) {
    const timer = setInterval(run, ms);
    return () => clearInterval(timer);
  },
  after(ms, run) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

// A Date header is in whole seconds, and the answer took some time to come.
const TOLERANCE_MS = 2_000;

/** `now()` corrected once an answer of BBUI is more than 2 s off. */
export function createServerClock(clock: Clock): {
  now(): number;
  /** Takes the `Date` header of an answer of BBUI. */
  heard(date: string | null): void;
} {
  let offset = 0;
  const now = () => clock.now() + offset;
  return {
    now,
    heard(date) {
      const server = Date.parse(date ?? '');
      // A correction that still holds stays as it is: set again at each answer, the time would
      // jump by up to a second, back and forth.
      if (Number.isNaN(server) || Math.abs(server - now()) <= TOLERANCE_MS) return;
      const off = server - clock.now();
      offset = Math.abs(off) > TOLERANCE_MS ? off : 0;
    },
  };
}
