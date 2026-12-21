import { useDirector } from '../app/directorContext';
import type { Series } from './model';
import type { RangeMetric } from './range';
import { useSource } from './source';
import { usePolledQuery } from './usePolledQuery';

/** The window of the headline value of a chart: the newest sample, at the demo's own step. */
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
 * One metric over the last `rangeMs`, polled by `usePolledQuery`: asked again while live, frozen
 * while paused, at `pausedEnd` when it is given. `since` is where the Director said measured
 * history of the metric began, taken with the answer.
 */
export function useRangeQuery(
  metric: RangeMetric,
  host: string | undefined,
  rangeMs: number,
  paused: boolean,
  pausedEnd: number | null = null
): RangeAnswer {
  const source = useSource();
  const director = useDirector();
  const { value, ...rest } = usePolledQuery(
    `${metric}/${host ?? ''}`,
    rangeMs,
    paused,
    pausedEnd,
    ({ start, end, stepMs }) => source.queryRange({ metric, host, start, end, stepMs }),
    () => director?.measuredSince(metric, host) ?? null
  );
  return { series: value, ...rest };
}
