// What the reader writes to BBUI's store, and how it ends when they log out: a write under way has
// a little time to be answered, since one that is cut may be saved or not.
import { StoreError, Unconfirmed } from '../store/errors';
import type { Awaitable } from '../store/operations';
import type { Clock } from './clock';
import type { Http } from './http';

/** How long Log out waits for the writes under way. */
export const LOG_OUT_WAIT_MS = 5_000;

export type Writes = {
  /** That of `Http`, for the requests that `run` waits for. Log out alone cuts them: no signal. */
  send(
    path: string,
    init: Omit<Parameters<Http['send']>[1], 'signal'>,
    limitMs: number
  ): ReturnType<Http['send']>;
  /**
   * Runs a write of the reader: what it resolves with was saved. Saved, with no clear answer, or in
   * conflict with what the store has, it ends once the screens show what is there, which `shown`
   * waits for. After the click on Log out it does not wait for them: the pages may hold another write
   * until this one ends. One that Log out cuts, that is asked after the click, or whose reader has not
   * heard by then of a conflict or of no clear answer, never settles: the page is about to go, and
   * the next one says it.
   */
  run<T>(write: () => Awaitable<T>, shown: () => Promise<void>): Promise<T>;
};

/** What the store needs: Log out cuts the reads of `send` at once, and lets `writes` end. */
export type HttpWithWrites = Http & { writes: Writes };

/**
 * Whether the screens may be wrong after this failure: the write may be saved, or it met something
 * they do not show yet, as a node that someone else took meanwhile.
 */
const isLate = (error: unknown) =>
  error instanceof Unconfirmed || (error instanceof StoreError && error.kind === 'conflict');

/** `send` goes on after Log out has ended the reads. */
export function createWrites({ send, clock }: { send: Http['send']; clock: Clock }): Writes & {
  /**
   * No write leaves from now on. Resolves when those under way have ended, or are cut after 5 s;
   * null when there is none, and nothing to wait for.
   */
  end(): Promise<void> | null;
  /**
   * Whether all that was under way at `end`, or asked since, was saved. A write that failed before
   * `end`, and whose reader has not heard of it yet, was not.
   */
  allSaved(): boolean;
} {
  const cut = new AbortController();
  let underWay = 0;
  /** How many have failed, and wait for the screens to say so. */
  let untold = 0;
  let isEnding = false;
  let allSaved = true;
  /** Called when no write is under way any more. */
  let ended = () => {};
  let release = () => {};
  /** Resolves with `end`. */
  const ending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const silence = () => new Promise<never>(() => {});

  async function answered<T>(write: () => Awaitable<T>): Promise<T> {
    underWay += 1;
    try {
      return await write();
    } finally {
      underWay -= 1;
      if (underWay === 0) ended();
    }
  }

  /** Waits for the screens, unless the page is about to go. */
  async function seen(shown: () => Promise<void>) {
    if (!isEnding) await Promise.race([shown(), ending]);
  }

  return {
    send: (path, init, limitMs) => send(path, { ...init, signal: cut.signal }, limitMs),
    async run(write, shown) {
      if (isEnding) {
        allSaved = false;
        return silence();
      }
      try {
        const given = await answered(write);
        await seen(shown);
        return given;
      } catch (error) {
        if (isEnding) allSaved = false;
        if (isLate(error)) {
          untold += 1;
          await seen(shown);
          untold -= 1;
          // A write that is cut has no clear answer either.
          if (isEnding) return silence();
        }
        throw error;
      }
    },
    end() {
      isEnding = true;
      if (untold > 0) allSaved = false;
      release();
      if (underWay === 0) return null;
      return new Promise((resolve) => {
        const cancel = clock.after(LOG_OUT_WAIT_MS, () => cut.abort());
        ended = () => {
          cancel();
          resolve();
        };
      });
    },
    allSaved: () => allSaved,
  };
}
