// Whether BBUI itself answers, whatever it is asked: a BBUI that restarts, or a network that is cut,
// says nothing of the services behind it.
import type { BbuiOutage } from '../data/model';
import type { Clock } from './clock';
import { GAP_MS, NEXT_MS } from './poller';

/**
 * How long it gives nothing before it counts as silent, from the first question that failed. Its
 * store is asked that often: one question that fails says nothing, nor do several of one moment.
 */
const SILENT_MS = 10_000;

export type BbuiWatch = {
  /** It gave a good answer, the refusal of a question or of a login included. */
  answered(): void;
  /**
   * A question that left at `leftAt`, on the browser's clock, got none. It says nothing when it left
   * before the last good answer. `isError`: whether BBUI did answer, with an error of its own; null
   * when that is not known.
   */
  failed(leftAt: number, isError: boolean | null): void;
  /** null while it answers, and while one question alone has failed. */
  outage(): BbuiOutage | null;
  /** Whether the last question failed, and it is too soon to say that it is silent. */
  mayBeOut(): boolean;
  /** Calls `listener` at the first answer after each outage. */
  onReturn(listener: () => void): void;
};

export function createBbuiWatch({
  clock,
  now,
}: {
  clock: Clock;
  /** The site's time, which dates the outage. */
  now(): number;
}): BbuiWatch {
  /** When it last answered, on both clocks; null before the first time. */
  let last: { at: number; siteAt: number } | null = null;
  /** The questions that failed since: `from` and `failedAt` are on the browser's clock. */
  let row: {
    from: number;
    failedAt: number;
    isSilent: boolean;
    /** What those that say it got: one silence is enough. null while none has said. */
    gotErrors: boolean | null;
    since: number;
  } | null = null;
  let outage: BbuiOutage | null = null;
  const listeners: (() => void)[] = [];

  return {
    answered() {
      const wasSilent = outage !== null;
      last = { at: clock.now(), siteAt: now() };
      row = null;
      outage = null;
      if (wasSilent) for (const listener of listeners) listener();
    },
    failed(leftAt, isError) {
      if (last !== null && last.at > leftAt) return;
      const at = clock.now();
      // Either way: the browser's clock can be set back. And the machine may have slept on it.
      const from = at - leftAt > GAP_MS ? at : Math.min(leftAt, at);
      // After a time when nobody asked, the outage is dated anew, and one that was told goes on.
      const before = row !== null && at - row.failedAt <= GAP_MS ? row : null;
      const isAsked = last !== null && from - last.at <= NEXT_MS;
      const began = before?.from ?? from;
      const got = row?.gotErrors ?? null;
      row = {
        from: began,
        failedAt: at,
        isSilent: row?.isSilent === true || at - began >= SILENT_MS,
        gotErrors: isError === null ? got : isError && got !== false,
        since: before?.since ?? (isAsked ? last!.siteAt : now() - (at - from)),
      };
      outage = row.isSilent
        ? { since: row.since, failedAt: now(), onlyErrors: row.gotErrors === true }
        : null;
    },
    outage: () => outage,
    mayBeOut: () => row !== null && outage === null,
    onReturn: (listener) => void listeners.push(listener),
  };
}
