import { useDirector } from '../app/directorContext';
import type { Series } from './model';
import { stepFor, type RangeMetric } from './range';
import { useSource } from './source';
import { usePolledQuery } from './usePolledQuery';

/** The window of the headline value of a chart: the newest sample, at the smallest step. */
export const CURRENT_RANGE_MS = 30_000;

/** What the hook returns: `usePolledQuery`'s answer, its value named `series`. */
export type RangeAnswer = {
  series: Series | null;
  error: string | null;
  start: number | null;
  end: number | null;
  since: number | null;
};

/**
 * One metric over the last `rangeMs`, polled by `usePolledQuery`: asked again while live, every
 * step of the range or as often as the source has a new point, whichever is longer, and frozen
 * while paused, at `pausedEnd` when it is given. `since` is where the Director said measured
 * history of the metric began, taken with the answer. With no `metric`, nothing is asked.
 */
export function useRangeQuery(
  metric: RangeMetric | null,
  host: string | undefined,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null = null
): RangeAnswer {
  const source = useSource();
  const director = useDirector();
  const { value, ...rest } = usePolledQuery(
    metric === null ? null : `${metric}/${host ?? ''}`,
    rangeMs,
    paused,
    pausedEnd,
    (window) => source.queryRange({ metric: metric!, host, ...window }),
    () => director?.measuredSince(metric!, host) ?? null,
    Math.max(metric === null ? 0 : source.refreshMs(metric), stepFor(rangeMs))
  );
  return { series: value, ...rest };
}
