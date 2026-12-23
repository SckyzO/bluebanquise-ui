// One read of the live source, repeated: its last answer, the time of it, its failure.
import { LoginRefused } from '../app/session';
import { NO_PART, type Part } from '../data/normalize/parts';
import type { Clock } from './clock';
import { ReadError, UNREADABLE } from './http';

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
 * Repeats `read`, one period after the end of the one before, so never two at once. It ends for
 * good when the login is refused: nothing reads again until the page loads anew.
 */
export function createPoller<T>({
  read,
  periodMs,
  clock,
  changed,
}: {
  read(signal: AbortSignal): Promise<T>;
  periodMs: number;
  clock: Clock;
  /** Called after each answer and each failure. */
  changed(): void;
}): Poller<T> {
  let part: Part<T> = NO_PART;
  let state: 'stopped' | 'running' | 'over' = 'stopped';
  let reading: AbortController | null = null;
  let cancelNext = () => {};
  // Until then a read costs the reader something: neither refresh() nor start() brings it forward.
  let heldUntil = 0;

  const readAfter = (ms: number) => {
    cancelNext = clock.after(ms, () => void run());
  };

  /** Notes the failure, and gives the time before the next read. */
  function fail(error: unknown): number {
    // Not a failure of the source but a fault in the code that reads it: the console has it whole.
    if (!(error instanceof ReadError)) console.error(error);
    const { kind, message, waitMs } =
      error instanceof ReadError ? error : new ReadError('unreadable', UNREADABLE);
    const now = clock.now();
    const { since, count } = part.failure ?? { since: now, count: 0 };
    part = { ...part, failure: { kind, message, since, count: count + 1 } };
    if (waitMs === undefined) return Math.min(periodMs, RETRY_MS);
    const held = Math.max(periodMs, waitMs);
    heldUntil = now + held;
    return held;
  }

  async function run(): Promise<void> {
    const mine = new AbortController();
    reading = mine;
    let waitMs = periodMs;
    try {
      const data = await read(mine.signal);
      if (mine.signal.aborted) return;
      part = { data, at: clock.now(), failure: null };
    } catch (error) {
      if (mine.signal.aborted) return;
      if (error instanceof LoginRefused) {
        state = 'over';
        return;
      }
      waitMs = fail(error);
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
      const held = heldUntil - clock.now();
      if (held > 0) readAfter(held);
      else void run();
    },
    stop() {
      if (state !== 'running') return;
      state = 'stopped';
      cancelNext();
      reading?.abort();
      reading = null;
    },
    refresh() {
      if (state !== 'running' || reading !== null || clock.now() < heldUntil) return;
      cancelNext();
      void run();
    },
  };
}
