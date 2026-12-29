import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRun } from '../app/directorContext';
import { ASLEEP_MS, hiddenTab } from '../app/hidden';
import { LoginRefused } from '../app/session';
import { stepFor } from './range';
import { useSource } from './source';

/**
 * How long after a failure a question is asked again, when its turn comes later. The wait doubles
 * at each failure in a row, up to the usual pace: the query of a long range is heavy, and asked
 * every 30 s it would load a Prometheus that is already late.
 */
const RETRY_MS = 30_000;

/**
 * What the hook returns. Times are in ms. An `error` beside a `value` is a refresh that failed: the
 * value is the last answer, and the times are its own. A refused login is no `error`: the banner
 * over the page says it, once for all the queries.
 */
export type PolledAnswer<T> = {
  value: T | null;
  error: string | null;
  start: number | null;
  end: number | null;
  since: number | null;
};

/** A time kept for one run of the demo: a new run (a Director reset) is another world's. */
type AtRun = { run: number; end: number };

type Answer<T> = AtRun & {
  key: string;
  value: T | null;
  error: string | null;
  start: number;
  /** What the caller's `since` gave when this was answered. */
  since: number | null;
};

/**
 * One query over the last `rangeMs`, with the step of that range. While live it asks again every
 * `refreshMs`, sooner after a failure (`RETRY_MS`), and when the Director starts a new run. While a
 * question waits for its answer it is not asked again; another question does not wait for it, and
 * gives it up through the `signal` of `ask`, as does a component that goes away. A hidden tab asks
 * nothing: it gives up the question in flight, and asks at once when it shows again. So it does when
 * the machine wakes, at the first snapshot after the sleep.
 * Paused, it asks once and freezes at the end of the answer on screen, so a range picked while
 * paused is drawn up to the same instant. `value` is null until the current question is answered:
 * a failure after that keeps the last value, with its window. `start` and `end` are where the
 * window began and ended, and `since` is taken with the answer: the caller's `since`, called with
 * the value (null after a failure), where the Director says measured history began.
 * `pausedEnd` is where to freeze instead, for a query that must end where another one did (the
 * headline of a chart, at the end of the chart); null leaves it to the query itself.
 *
 * `key` names the question; the core adds the range and the Director's run to it, and an answer
 * to another question is not given. `ask` and `since` are read through a ref, at the time they are
 * needed: a new closure at each render asks nothing new. A null `key` is no question: nothing is
 * asked, what is in flight is given up, and the last answer and the instant of a freeze are forgotten.
 */
export function usePolledQuery<T>(
  key: string | null,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null,
  ask: (q: { start: number; end: number; stepMs: number; signal: AbortSignal }) => Promise<T>,
  since: (value: T | null) => number | null,
  refreshMs: number
): PolledAnswer<T> {
  const source = useSource();
  // A reset of the demo is a new world: what the charts hold is of the old one.
  const run = useRun();
  // Only a pause uses it: a live query does not ask again each time the chart answers.
  const freezeAt = paused ? pausedEnd : null;
  const question = key === null ? null : `${key}/${rangeMs}/${run}`;
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  // Or the same question, asked again later, would first show it.
  if (question === null && answer !== null) setAnswer(null);
  const frozenEnd = useRef<AtRun | null>(null);
  // The answer on screen: a pause freezes at its end, and a failure keeps its value.
  const shown = useRef<Answer<T> | null>(null);
  // The caller's latest closures, set before any effect of the same commit runs: a new host or
  // metric is asked with its own.
  const latest = useRef({ ask, since });
  useLayoutEffect(() => {
    latest.current = { ask, since };
  });

  useEffect(() => {
    if (question === null) {
      shown.current = null;
      frozenEnd.current = null;
      return;
    }
    /** The question in flight. */
    let asking: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    /** The question after a failure: the next one drops it when it comes first. */
    let retry: ReturnType<typeof setTimeout> | undefined;
    /** How many questions in a row have failed. */
    let failures = 0;
    const stepMs = stepFor(rangeMs);
    const show = (next: Answer<T>) => {
      shown.current = next;
      setAnswer(next);
    };
    const poll = () => {
      if (asking !== null) return;
      clearTimeout(retry);
      const mine = new AbortController();
      asking = mine;
      const now = source.getSnapshot().now;
      // A freeze or an answer of an older run belongs to another world.
      const own = (kept: AtRun | null) => (kept?.run === run ? kept.end : null);
      let end = now;
      if (paused) {
        frozenEnd.current = { run, end: own(frozenEnd.current) ?? own(shown.current) ?? now };
        end = freezeAt ?? frozenEnd.current.end;
      } else frozenEnd.current = null;
      const start = end - rangeMs;
      // The pair of the question asked: `since` answers for the same host and metric as `ask`.
      const { ask, since } = latest.current;
      ask({ start, end, stepMs, signal: mine.signal }).then(
        (value) => {
          if (mine.signal.aborted) return;
          asking = null;
          failures = 0;
          show({ key: question, run, value, error: null, start, end, since: since(value) });
        },
        (e: unknown) => {
          if (mine.signal.aborted) return;
          asking = null;
          if (!paused) retry = setTimeout(poll, Math.min(RETRY_MS * 2 ** failures, refreshMs));
          failures += 1;
          const error =
            e instanceof LoginRefused ? null : e instanceof Error ? e.message : String(e);
          const last = shown.current;
          show(
            last?.key === question && last.value !== null
              ? { ...last, error }
              : { key: question, run, value: null, error, start, end, since: since(null) }
          );
        }
      );
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
      clearTimeout(retry);
      failures = 0;
      asking?.abort();
      asking = null;
    };
    if (paused) {
      poll();
      return stop;
    }
    /** When the source last published, on the browser's clock. */
    let publishedAt = Date.now();
    const start = () => {
      if (hiddenTab.now()) return;
      poll();
      timer = setInterval(poll, refreshMs);
    };
    start();
    const restart = () => {
      stop();
      start();
    };
    const unwatch = hiddenTab.subscribe(restart);
    // A source publishes every few seconds, and first of all after a sleep: the question then goes
    // up to the new time. Counted from there and not from a tab that shows again, it does not
    // depend on who hears of the tab first. Either way: the browser's
    // clock can be set back.
    const unsubscribe = source.subscribe(() => {
      const slept = Math.abs(Date.now() - publishedAt) > ASLEEP_MS;
      publishedAt = Date.now();
      // Not in a hidden tab, nor in one that is about to start by itself.
      if (slept && timer !== undefined) restart();
    });
    return () => {
      unsubscribe();
      unwatch();
      stop();
    };
  }, [source, question, run, rangeMs, paused, freezeAt, refreshMs]);

  // An answer to another question (an older range) is not this query's data.
  return answer !== null && answer.key === question
    ? {
        value: answer.value,
        error: answer.error,
        start: answer.start,
        end: answer.end,
        since: answer.since,
      }
    : { value: null, error: null, start: null, end: null, since: null };
}
