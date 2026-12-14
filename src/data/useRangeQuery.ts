import { useEffect, useRef, useState } from 'react';
import type { Series } from './model';
import { stepFor, type RangeMetric } from './range';
import { useSource } from './source';

/** The shortest wait between two queries: the demo samples every 5 s. */
const MIN_REFRESH_MS = 5000;

type Answer = { key: string; series: Series | null; error: string | null; start: number };

/**
 * One metric over the last `rangeMs`, with the step of that range. While live it asks again every
 * max(5 s, step), the time a point takes to appear. Paused, it asks once and keeps the end it had,
 * so a range picked while paused is drawn up to the same instant. `series` is null until the
 * answer to the current question arrives, and after a failure; `start` is where the window began.
 */
export function useRangeQuery(
  metric: RangeMetric,
  host: string | undefined,
  rangeMs: number,
  paused: boolean
): { series: Series | null; error: string | null; start: number | null } {
  const source = useSource();
  const key = `${metric}/${host ?? ''}/${rangeMs}`;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const frozenEnd = useRef<number | null>(null);

  useEffect(() => {
    let current = true;
    const stepMs = stepFor(rangeMs);
    const ask = () => {
      const now = source.getSnapshot().now;
      const end = paused ? (frozenEnd.current ??= now) : now;
      if (!paused) frozenEnd.current = null;
      const start = end - rangeMs;
      source.queryRange({ metric, host, start, end, stepMs }).then(
        (series) => {
          if (current) setAnswer({ key, series, error: null, start });
        },
        (e: unknown) => {
          if (current)
            setAnswer({
              key,
              series: null,
              error: e instanceof Error ? e.message : String(e),
              start,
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
    ? { series: answer.series, error: answer.error, start: answer.start }
    : { series: null, error: null, start: null };
}
