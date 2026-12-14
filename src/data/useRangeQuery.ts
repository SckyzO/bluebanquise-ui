import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDirector } from '../app/directorContext';
import type { Series } from './model';
import { stepFor, type RangeMetric } from './range';
import { useSource } from './source';

/** The shortest wait between two queries: the demo samples every 5 s. */
const MIN_REFRESH_MS = 5000;

/** The window of the headline value of a chart: the newest sample, at the demo's own step. */
export const CURRENT_RANGE_MS = 30_000;

type Answer = {
  key: string;
  series: Series | null;
  error: string | null;
  start: number;
  end: number;
};

const NO_SUBSCRIBE = () => () => {};
const NO_RUN = () => 0;

/**
 * One metric over the last `rangeMs`, with the step of that range. While live it asks again every
 * max(5 s, step), the time a point takes to appear, and again when the Director starts a new run.
 * Paused, it asks once and freezes at the end of the answer on screen, so a range picked while
 * paused is drawn up to the same instant. `series` is null until the answer to the current
 * question arrives, and after a failure; `start` and `end` are where the window began and ended.
 */
export function useRangeQuery(
  metric: RangeMetric,
  host: string | undefined,
  rangeMs: number,
  paused: boolean
): { series: Series | null; error: string | null; start: number | null; end: number | null } {
  const source = useSource();
  // A reset of the demo is a new world: what the charts hold is of the old one.
  const director = useDirector();
  const run = useSyncExternalStore(
    director?.subscribe ?? NO_SUBSCRIBE,
    director?.runStart ?? NO_RUN
  );
  const key = `${metric}/${host ?? ''}/${rangeMs}/${run}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const frozenEnd = useRef<number | null>(null);
  // The end of the last answer that was shown: where a pause freezes.
  const shownEnd = useRef<number | null>(null);

  useEffect(() => {
    let current = true;
    const stepMs = stepFor(rangeMs);
    const ask = () => {
      const now = source.getSnapshot().now;
      const end = paused ? (frozenEnd.current ??= shownEnd.current ?? now) : now;
      if (!paused) frozenEnd.current = null;
      const start = end - rangeMs;
      source.queryRange({ metric, host, start, end, stepMs }).then(
        (series) => {
          if (!current) return;
          shownEnd.current = end;
          setAnswer({ key, series, error: null, start, end });
        },
        (e: unknown) => {
          if (!current) return;
          shownEnd.current = end;
          setAnswer({
            key,
            series: null,
            error: e instanceof Error ? e.message : String(e),
            start,
            end,
          });
        }
      );
    };
    ask();
    if (paused) return () => void (current = false);
    const timer = setInterval(ask, Math.max(MIN_REFRESH_MS, stepMs));
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [source, key, metric, host, rangeMs, paused]);

  // An answer to another question (an older range) is not this chart's data.
  return answer?.key === key
    ? { series: answer.series, error: answer.error, start: answer.start, end: answer.end }
    : { series: null, error: null, start: null, end: null };
}
