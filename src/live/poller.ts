// One read of the live source, repeated: its last answer, the time of it, its failure.
import { LoginRefused } from '../app/session';
import type { FailureKind } from '../data/model';
import { holds, isSilence, NO_PART, type Part } from '../data/normalize/parts';
import { ReadError } from '../data/readError';
import type { Clock } from './clock';

export type Poller<T> = {
  /** The same object until the next answer or failure. */
  part(): Part<T>;
  /** Reads at once, then again and again. */
  start(): void;
  /** Stops the read in flight too, which is not a failure. The part stays. */
  stop(): void;
  /** Reads now rather than at the end of the period. */
  refresh(): void;
  /**
   * Drops the read in flight, starts one now, a wait or not, and resolves when it ends, answered or
   * not. At once when the poller is stopped.
   */
  reread(): Promise<void>;
  /** Drops the part: what was read before says nothing any more. A wait goes on. */
  forget(): void;
  /** As for `Tally`. */
  isLost(): boolean;
  /** As for `Tally`. */
  doubt(): void;
  /**
   * Reads now, as `refresh`, and in place of the read in flight: it left while BBUI did not answer.
   */
  retry(): void;
};

/** How long after a failure a read is tried again, when its period is longer. */
export const RETRY_MS = 30_000;
/**
 * A question that leaves later than that after the last answer says nothing of the time between:
 * nobody asked. The 5 s are for the timers that come late.
 */
export const NEXT_MS = RETRY_MS + 5_000;
/**
 * A question that ends later than that after it was due, or after it left, was not out all that
 * time: the tab was hidden, or the machine slept. In minutes, since a hidden tab can slow the
 * timers to one a minute, that of the question and that of its time limit.
 */
export const GAP_MS = 180_000;

/**
 * The failures that make one row. A 404 is apart from the other refusals: two in a row say that a
 * pack is not installed, where a 403 says that it is.
 */
const rowOf = (kind: FailureKind) =>
  isSilence(kind) ? 'silence' : kind === 'absent' ? 'absent' : 'refusal';

export type Tally<T> = {
  /** The same object until the next answer or failure. */
  part(): Part<T>;
  answered(data: T): void;
  /**
   * Notes the failure of a question that was due at `dueAt` and left at `leftAt`, on the browser's
   * clock. Gives the least time before the next one when asking costs the reader something, else
   * null.
   */
  failed(error: unknown, at: { leftAt: number; dueAt: number }): number | null;
  /** Whether its last failure was of BBUI itself, and nothing else is known of the tool. */
  isLost(): boolean;
  /**
   * BBUI answers again: when it was what failed, nothing is known of the tool until it is asked.
   */
  doubt(): void;
  /** Drops the part: what was read before says nothing any more. */
  forget(): void;
};

const UNSURE = { unsure: true } as const;

/** The last answer of a read and its failures in a row, dated and counted, whoever repeats it. */
export function createTally<T>({
  clock,
  now,
  confirmAbsent = false,
}: {
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /**
   * For the reads of a pack: a 404 after an answer waits for a second one in a row, which says that
   * the pack is not installed. Apache may give a lone one while it reloads, so that one leaves the
   * part as it was, the failure it had included.
   */
  confirmAbsent?: boolean;
}): Tally<T> {
  let part: Part<T> = NO_PART;
  /**
   * How many of the failures since the last answer are this read's own, counted as in `count`: not
   * one that was not sent, while another read of its pack has the pack left alone.
   */
  let own = 0;
  /** Whether BBUI itself was what failed, once since the last answer. */
  let lost = false;
  /** Whether BBUI has answered again since, and this read has not been asked after it. */
  let isDoubted = false;
  /**
   * The silences in a row of the tool itself: when the last one was, on the browser's clock, and
   * whether BBUI has failed since. null for none.
   */
  let tool: { since: number; count: number; failedAt: number; isCut: boolean } | null = null;
  /** Since when a 404 waits for a second one; null when none does. */
  let absentSince: number | null = null;

  /**
   * Since when a source gives nothing, at its first failure: its last answer, which is the time of
   * its tile, or else the question, `leftAt` on the browser's clock. The host list is read every
   * ten minutes, and most reads stop while a tab is hidden or a machine sleeps. When the machine
   * slept on the question, it is the failure: nothing was known in between.
   */
  function silentSince(leftAt: number): number {
    // Both clocks can be set, or corrected, while the question is out.
    const outMs = Math.max(0, clock.now() - leftAt);
    if (outMs > GAP_MS) return now();
    const left = now() - outMs;
    const { at } = part;
    return at !== null && left >= at && left - at <= NEXT_MS ? at : left;
  }

  /** Counts a failure of the tool itself: `asked` is as for the row of all. */
  function toolFailed(
    { kind, unasked, ofBbui }: ReadError,
    tries: number,
    leftAt: number,
    asked: boolean
  ) {
    if (ofBbui) {
      lost = true;
      if (tool !== null) tool.isCut = true;
    } else if (!isSilence(kind)) {
      // A refusal is an answer: the tool is there.
      tool = null;
      lost = false;
    } else if (!unasked) {
      const at = clock.now();
      const before = tool?.isCut && at - tool.failedAt > GAP_MS ? null : tool;
      // As the row of all: dated anew after a time when nobody asked, and counted if it held.
      const count = before !== null && (asked || before.count > 1) ? before.count : 0;
      const since = asked && count > 0 ? before!.since : silentSince(leftAt);
      tool = { since, count: count + tries, failedAt: at, isCut: false };
    }
  }

  function failed(error: unknown, { leftAt, dueAt }: { leftAt: number; dueAt: number }) {
    // Not a failure of the source but a fault in the code that reads it: the console has it whole.
    if (!(error instanceof ReadError)) console.error(error);
    const read =
      error instanceof ReadError
        ? error
        : new ReadError('unreadable', 'BBUI failed to read the answer.');
    const { kind, message, waitMs, refusedLogin, unasked } = read;
    const asked = clock.now() - dueAt <= GAP_MS;
    const waited = asked ? absentSince : null;
    absentSince = null;
    if (
      confirmAbsent &&
      kind === 'absent' &&
      waited === null &&
      part.data !== null &&
      part.failure?.kind !== 'absent'
    ) {
      absentSince = silentSince(leftAt);
      // The row from before a time when nobody asked is dated here, since the next question comes
      // on time.
      if (!asked) {
        const { failure } = part;
        part = { ...part, failure: holds(failure) ? { ...failure, since: absentSince } : null };
      }
      return null;
    }
    // A tool that refused for an hour and goes silent has been silent for one read.
    const isFirst = isDoubted && !unasked;
    // One of BBUI again says nothing yet: those of before are over.
    const isAnew = isFirst && read.ofBbui;
    const row =
      !isAnew && part.failure !== null && rowOf(part.failure.kind) === rowOf(kind)
        ? part.failure
        : null;
    // After a time when nobody asked, a row is dated anew. One that held still does: the banner of
    // an outage must not go away when the reader comes back to the tab.
    const { since, count } =
      row !== null && asked
        ? row
        : { since: waited ?? silentSince(leftAt), count: holds(row) ? row.count : 0 };
    // One that no second try will confirm soon counts for two: it shows at once (`holds`). So does
    // the 404 that confirms another.
    const tries = waitMs !== undefined || (kind === 'absent' && waited !== null) ? 2 : 1;
    if (!asked && own < 2) own = 0;
    // Whatever came before: a refusal, then a silence, are two failures of this read.
    if (!unasked) own += isSilence(kind) ? tries : 2;
    toolFailed(read, tries, leftAt, asked);
    const failure = { kind, message, since, count: count + tries, refusedLogin };
    const unsent = holds(failure) && own < 2 && { unasked: true as const };
    const toolSince = !read.ofBbui && tool !== null && tool.count > 1 ? tool.since : null;
    const isUnsure = toolSince === null && (!read.ofBbui || isDoubted);
    const alone = lost && { toolSince, ...(isUnsure && UNSURE) };
    if (isFirst) isDoubted = false;
    const fault = read.bbuiError && { bbuiError: true as const };
    part = { ...part, failure: { ...failure, ...unsent, ...alone, ...fault } };
    return waitMs ?? null;
  }

  /** What was known of the tool itself is over. */
  function forgetTool() {
    tool = null;
    lost = false;
    isDoubted = false;
  }

  return {
    part: () => part,
    answered(data) {
      part = { data, at: now(), failure: null };
      own = 0;
      forgetTool();
      absentSince = null;
    },
    failed,
    isLost: () => part.failure?.toolSince === null && !part.failure.unsure,
    doubt() {
      const { failure } = part;
      if (failure?.toolSince !== null) return;
      isDoubted = true;
      part = { ...part, failure: { ...failure, ...UNSURE } };
    },
    forget() {
      part = NO_PART;
      own = 0;
      forgetTool();
      absentSince = null;
    },
  };
}

/**
 * Repeats `read`, one period after the end of the one before, so never two at once. It ends for
 * good when the login is refused: nothing reads again until the page loads anew.
 */
export function createPoller<T>({
  read,
  periodMs,
  clock,
  now,
  confirmAbsent,
  failingMs = Math.min(periodMs, RETRY_MS),
  changed,
}: {
  read(signal: AbortSignal): Promise<T>;
  periodMs: number;
  /** The browser's own, which holds the waits: a correction would stretch or cut them. */
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /** As for `createTally`. */
  confirmAbsent?: boolean;
  /** How long after a failure that holds it is tried again: as after any other, unless given. */
  failingMs?: number;
  /** Called after each answer and each failure. */
  changed(): void;
}): Poller<T> {
  const tally = createTally<T>({ clock, now, confirmAbsent });
  let state: 'stopped' | 'running' | 'over' = 'stopped';
  let reading: AbortController | null = null;
  let cancelNext = () => {};
  // For `ms` from `since` a read costs the reader something: neither refresh() nor start() brings
  // it forward.
  let hold = { since: 0, ms: 0 };
  // Never more than the hold itself, even when the clock has gone back since.
  const heldMs = () => hold.ms - Math.max(0, clock.now() - hold.since);
  /** When the read after the last failure was due, on the browser's clock. */
  let dueAt = 0;
  /** The calls of `reread` that wait for a read to end. */
  let waiting: (() => void)[] = [];

  function settle() {
    for (const resolve of waiting) resolve();
    waiting = [];
  }

  const readAfter = (ms: number) => {
    cancelNext = clock.after(ms, () => void run());
  };

  async function run(): Promise<void> {
    const mine = new AbortController();
    reading = mine;
    hold = { since: 0, ms: 0 };
    let waitMs = periodMs;
    const leftAt = clock.now();
    try {
      const data = await read(mine.signal);
      if (mine.signal.aborted) return;
      tally.answered(data);
    } catch (error) {
      if (mine.signal.aborted) return;
      if (error instanceof LoginRefused) {
        state = 'over';
        settle();
        return;
      }
      const leastMs = tally.failed(error, { leftAt, dueAt });
      if (leastMs !== null) hold = { since: clock.now(), ms: leastMs };
      const retryMs = holds(tally.part().failure) ? failingMs : Math.min(periodMs, RETRY_MS);
      waitMs = leastMs ?? retryMs;
      dueAt = clock.now() + waitMs;
    }
    reading = null;
    readAfter(waitMs);
    // Who waits resumes after `changed`, whose own `reread` is not settled by this read.
    settle();
    changed();
  }

  return {
    part: tally.part,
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
      settle();
    },
    refresh() {
      if (state !== 'running' || reading !== null || heldMs() > 0) return;
      cancelNext();
      void run();
    },
    reread() {
      if (state !== 'running') return Promise.resolve();
      cancelNext();
      reading?.abort();
      return new Promise((resolve) => {
        waiting.push(resolve);
        void run();
      });
    },
    forget: tally.forget,
    isLost: tally.isLost,
    doubt: tally.doubt,
    retry() {
      if (state !== 'running' || (reading === null && heldMs() > 0)) return;
      cancelNext();
      reading?.abort();
      void run();
    },
  };
}
