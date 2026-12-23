// One read of the live source, repeated: its last answer, the time of it, its failure.
import { LoginRefused } from '../app/session';
import { isSilence, NO_PART, type Part } from '../data/normalize/parts';
import type { Clock } from './clock';
import { ReadError } from './http';

export type Poller<T> = {
  /** The same object until the next answer or failure. */
  part(): Part<T>;
  /** Reads at once, then again and again. */
  start(): void;
  /** Stops the read in flight too, which is not a failure. The part stays. */
  stop(): void;
  /** Reads now rather than at the end of the period. */
  refresh(): void;
};

/** How long after a failure a read is tried again, when its period is longer. */
export const RETRY_MS = 30_000;
/**
 * A question that leaves later than that after the last answer says nothing of the time between:
 * nobody asked. The 5 s are for the timers that come late.
 */
const NEXT_MS = RETRY_MS + 5_000;

/**
 * Repeats `read`, one period after the end of the one before, so never two at once. It ends for
 * good when the login is refused: nothing reads again until the page loads anew.
 */
export function createPoller<T>({
  read,
  periodMs,
  clock,
  now,
  changed,
}: {
  read(signal: AbortSignal): Promise<T>;
  periodMs: number;
  /** The browser's own, which holds the waits: a correction would stretch or cut them. */
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /** Called after each answer and each failure. */
  changed(): void;
}): Poller<T> {
  let part: Part<T> = NO_PART;
  let state: 'stopped' | 'running' | 'over' = 'stopped';
  let reading: AbortController | null = null;
  let cancelNext = () => {};
  // For `ms` from `since` a read costs the reader something: neither refresh() nor start() brings
  // it forward.
  let hold = { since: 0, ms: 0 };
  // Never more than the hold itself, even when the clock has gone back since.
  const heldMs = () => hold.ms - Math.max(0, clock.now() - hold.since);

  const readAfter = (ms: number) => {
    cancelNext = clock.after(ms, () => void run());
  };

  /**
   * Since when a source gives nothing, at its first failure: its last answer, which is the time of
   * its tile, or else the question, `leftAt` on the browser's clock. The host list is read every
   * ten minutes, and most reads stop while a tab is hidden or a machine sleeps.
   */
  function silentSince(leftAt: number): number {
    // Both clocks can be set, or corrected, while the question is out.
    const left = now() - Math.max(0, clock.now() - leftAt);
    const { at } = part;
    return at !== null && left >= at && left - at <= NEXT_MS ? at : left;
  }

  /** Notes the failure, and gives the time before the next read. */
  function fail(error: unknown, leftAt: number): number {
    // Not a failure of the source but a fault in the code that reads it: the console has it whole.
    if (!(error instanceof ReadError)) console.error(error);
    const { kind, message, waitMs } =
      error instanceof ReadError
        ? error
        : new ReadError('unreadable', 'BBUI failed to read the answer.');
    // A tool that refused for an hour and goes silent has been silent for one read.
    const { since, count } =
      part.failure !== null && isSilence(part.failure.kind) === isSilence(kind)
        ? part.failure
        : { since: silentSince(leftAt), count: 0 };
    // One that no second try will confirm soon counts for two: it shows at once (`holds`).
    const tries = waitMs === undefined ? 1 : 2;
    part = { ...part, failure: { kind, message, since, count: count + tries } };
    if (waitMs === undefined) return Math.min(periodMs, RETRY_MS);
    hold = { since: clock.now(), ms: Math.max(periodMs, waitMs) };
    return hold.ms;
  }

  async function run(): Promise<void> {
    const mine = new AbortController();
    reading = mine;
    hold = { since: 0, ms: 0 };
    let waitMs = periodMs;
    const leftAt = clock.now();
    try {
      const data = await read(mine.signal);
      if (mine.signal.aborted) return;
      part = { data, at: now(), failure: null };
    } catch (error) {
      if (mine.signal.aborted) return;
      if (error instanceof LoginRefused) {
        state = 'over';
        return;
      }
      waitMs = fail(error, leftAt);
    }
    reading = null;
    readAfter(waitMs);
    changed();
  }

  return {
    part: () => part,
    start() {
      if (state !== 'stopped') return;
      state = 'running';
      const ms = heldMs();
      if (ms > 0) {
        // What is left counts from here: a clock that went back must not begin the hold anew.
        hold = { since: clock.now(), ms };
        readAfter(ms);
      } else void run();
    },
    stop() {
      if (state !== 'running') return;
      state = 'stopped';
      cancelNext();
      reading?.abort();
      reading = null;
    },
    refresh() {
      if (state !== 'running' || reading !== null || heldMs() > 0) return;
      cancelNext();
      void run();
    },
  };
}
