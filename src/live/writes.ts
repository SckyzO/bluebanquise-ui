// What the reader writes to BBUI's store, and how it ends when they log out: a write under way has
// a little time to be answered, since one that is cut may be saved or not.
import type { Awaitable } from '../store/operations';
import type { Clock } from './clock';
import type { Http } from './http';

/** How long Log out waits for the writes under way. */
export const LOG_OUT_WAIT_MS = 5_000;

export type Writes = {
  /** As that of `Http`, for the requests that `run` waits for. */
  send: Http['send'];
  /**
   * Runs a write of the reader, from its request to its answer: what it resolves with was saved.
   * One that Log out cuts, or that is asked after the click, never settles: the page is about to
   * go, and says it in its place.
   */
  run<T>(write: () => Awaitable<T>): Promise<T>;
};

/** What the store needs: Log out cuts the reads of `send` at once, and lets `writes` end. */
export type HttpWithWrites = Http & { writes: Writes };

/** `send` goes on after Log out has ended the reads. */
export function createWrites({ send, clock }: { send: Http['send']; clock: Clock }): Writes & {
  /**
   * No write leaves from now on. Resolves when those under way have ended, or are cut after 5 s;
   * null when there is none, and nothing to wait for.
   */
  end(): Promise<void> | null;
  /** Whether all that was under way at `end`, or asked since, was saved. */
  allSaved(): boolean;
} {
  const cut = new AbortController();
  let underWay = 0;
  let isEnding = false;
  let allSaved = true;
  /** Called when no write is under way any more. */
  let ended = () => {};
  const silence = () => new Promise<never>(() => {});

  return {
    send: (path, init, limitMs) => send(path, { ...init, signal: cut.signal }, limitMs),
    async run(write) {
      if (isEnding) {
        allSaved = false;
        return silence();
      }
      underWay += 1;
      try {
        return await write();
      } catch (error) {
        if (isEnding) allSaved = false;
        if (cut.signal.aborted) return silence();
        throw error;
      } finally {
        underWay -= 1;
        if (underWay === 0) ended();
      }
    },
    end() {
      isEnding = true;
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
