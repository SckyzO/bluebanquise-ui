import { useEffect, useState } from 'react';
import { hiddenTab } from '../../app/hidden';
import { LoginRefused } from '../../app/session';
import type { Snapshot } from '../../data/model';
import { ReadError } from '../../data/readError';
import { useSnapshot, useSource, type DataSource } from '../../data/source';
import { StoreError } from '../../store/errors';

const selectRevision = (s: Snapshot) => s.board.revision;

/** How long after a failure the store is asked again. */
const RETRY_MS = 30_000;

/** What the store said to `question`. An `error` beside a `value` is a refresh that failed. */
export type StoreAnswer<T> = { question: string; value: T | null; error: string | null };

/**
 * The role may not read it, or the login is over: what it had is not the reader's any more. A
 * `StoreError` is the demo's store, in the page: a live site gives a `ReadError`.
 */
const isForbidden = (e: unknown) =>
  e instanceof LoginRefused ||
  (e instanceof StoreError && e.kind === 'forbidden') ||
  (e instanceof ReadError && e.kind === 'refused');

/**
 * A no that would be the same again. A request that the store rejects (400) is one too, but it says
 * nothing against what the store gave before.
 */
const isRefusal = (e: unknown) =>
  isForbidden(e) || e instanceof StoreError || (e instanceof ReadError && e.kind === 'rejected');

/**
 * What the store answers to `asked`: the last answer or failure, of an earlier question until this
 * one has its own (`question` says which), null before the first. It asks when `asked` changes and
 * when the board's revision moves, since what was written may be in the answer, and again 30 s after
 * a failure, until the store answers or refuses. A request that another one replaces is given up,
 * through the `signal` of `ask`, as is that of a component that goes away. A hidden tab asks nothing:
 * it gives up the request in flight, and what has no answer yet is asked once when the tab shows
 * again.
 *
 * `question` names what the reader asked, where `asked` may move by itself: a failure keeps the
 * value the same question had, unless the reader may not read it any more. `ask` must be the same
 * function at each render. `asked` null asks nothing.
 */
export function useStoreRead<Q, T>(
  question: string,
  asked: Q | null,
  ask: (source: DataSource, asked: Q, signal: AbortSignal) => Promise<T>
): StoreAnswer<T> | null {
  const source = useSource();
  const revision = useSnapshot(selectRevision);
  // The effect depends on what is asked, not on the identity of an object built per render.
  const key = asked === null ? null : JSON.stringify(asked);
  const [answer, setAnswer] = useState<StoreAnswer<T> | null>(null);
  useEffect(() => {
    if (key === null) return;
    /** The request in flight, or the last one. */
    let asking = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    /** Whether the store has answered, or refused: only another question or revision asks then. */
    let isOver = false;
    const run = () => {
      if (isOver || hiddenTab.now()) return;
      const mine = new AbortController();
      asking = mine;
      ask(source, JSON.parse(key) as Q, mine.signal).then(
        (value) => {
          if (mine.signal.aborted) return;
          isOver = true;
          setAnswer({ question, value, error: null });
        },
        (e: unknown) => {
          if (mine.signal.aborted) return;
          isOver = isRefusal(e);
          if (!isOver) retry = setTimeout(run, RETRY_MS);
          const error = e instanceof Error ? e.message : String(e);
          setAnswer((last) => {
            const kept = !isForbidden(e) && last?.question === question ? last.value : null;
            return { question, value: kept, error };
          });
        }
      );
    };
    const stop = () => {
      clearTimeout(retry);
      asking.abort();
    };
    run();
    const unwatch = hiddenTab.subscribe(() => {
      stop();
      run();
    });
    return () => {
      unwatch();
      stop();
    };
    // `revision` is not read: it says the store may have changed.
  }, [source, ask, question, key, revision]);
  return answer;
}
