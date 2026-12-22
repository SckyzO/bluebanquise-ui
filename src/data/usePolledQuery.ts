import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDirector } from '../app/directorContext';
import { stepFor } from './range';
import { useSource } from './source';

/** The shortest wait between two queries: the demo samples every 5 s. */
export const MIN_REFRESH_MS = 5000;

/** What the hook returns. Times are in ms. */
export type PolledAnswer<T> = {
  value: T | null;
  error: string | null;
  start: number | null;
  end: number | null;
  since: number | null;
};

type Answer<T> = {
  key: string;
  value: T | null;
  error: string | null;
  start: number;
  end: number;
  /** What the caller's `since` gave when this was answered. */
  since: number | null;
};

/** A time kept for one run of the demo: a new run (a Director reset) is another world's. */
type AtRun = { run: number; at: number };

const NO_SUBSCRIBE = () => () => {};
const NO_RUN = () => 0;

/**
 * One query over the last `rangeMs`, with the step of that range. While live it asks again every
 * max(5 s, step), the time a point takes to appear, or every `refreshMs` when it is given, and
 * again when the Director starts a new run.
 * Paused, it asks once and freezes at the end of the answer on screen, so a range picked while
 * paused is drawn up to the same instant. `value` is null until the answer to the current
 * question arrives, and after a failure; `start` and `end` are where the window began and ended,
 * and `since` is taken with the answer: the caller's `since`, called with the value (null after a
 * failure), where the Director says measured history began.
 * `pausedEnd` is where to freeze instead, for a query that must end where another one did (the
 * headline of a chart, at the end of the chart); null leaves it to the query itself.
 *
 * `key` names the question; the core adds the range and the Director's run to it, and an answer
 * to another question is not given. `ask` and `since` are read through a ref, at the time they are
 * needed: a new closure at each render asks nothing new.
 */
export function usePolledQuery<T>(
  key: string,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null,
  ask: (q: { start: number; end: number; stepMs: number }) => Promise<T>,
  since: (value: T | null) => number | null,
  refreshMs?: number
): PolledAnswer<T> {
  const source = useSource();
  // A reset of the demo is a new world: what the charts hold is of the old one.
  const director = useDirector();
  const run = useSyncExternalStore(
    director?.subscribe ?? NO_SUBSCRIBE,
    director?.runStart ?? NO_RUN
  );
  // Only a pause uses it: a live query does not ask again each time the chart answers.
  const freezeAt = paused ? pausedEnd : null;
  const question = `${key}/${rangeMs}/${run}`;
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const frozenEnd = useRef<AtRun | null>(null);
  // The end of the last answer that was shown: where a pause freezes.
  const shownEnd = useRef<AtRun | null>(null);
  // The caller's latest closures, set before any effect of the same commit runs: a new host or
  // metric is asked with its own.
  const latest = useRef({ ask, since });
  useLayoutEffect(() => {
    latest.current = { ask, since };
  });

  useEffect(() => {
    let current = true;
    const stepMs = stepFor(rangeMs);
    const poll = () => {
      const now = source.getSnapshot().now;
      // A freeze or an answer of an older run belongs to another world.
      const own = (kept: AtRun | null) => (kept?.run === run ? kept.at : null);
      let end = now;
      if (paused) {
        frozenEnd.current = { run, at: own(frozenEnd.current) ?? own(shownEnd.current) ?? now };
        end = freezeAt ?? frozenEnd.current.at;
      } else frozenEnd.current = null;
      const start = end - rangeMs;
      // The pair of the question asked: `since` answers for the same host and metric as `ask`.
      const { ask, since } = latest.current;
      ask({ start, end, stepMs }).then(
        (value) => {
          if (!current) return;
          shownEnd.current = { run, at: end };
          setAnswer({
            key: question,
            value,
            error: null,
            start,
            end,
            since: since(value),
          });
        },
        (e: unknown) => {
          if (!current) return;
          shownEnd.current = { run, at: end };
          setAnswer({
            key: question,
            value: null,
            error: e instanceof Error ? e.message : String(e),
            start,
            end,
            since: since(null),
          });
        }
      );
    };
    poll();
    if (paused) return () => void (current = false);
    const timer = setInterval(poll, refreshMs ?? Math.max(MIN_REFRESH_MS, stepMs));
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [source, question, run, rangeMs, paused, freezeAt, refreshMs]);

  // An answer to another question (an older range) is not this query's data.
  return answer?.key === question
    ? {
        value: answer.value,
        error: answer.error,
        start: answer.start,
        end: answer.end,
        since: answer.since,
      }
    : { value: null, error: null, start: null, end: null, since: null };
}
