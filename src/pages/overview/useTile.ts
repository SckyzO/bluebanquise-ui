import { useContext, useMemo, useState } from 'react';
import { LoginRefusedContext } from '../../app/role';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import type { KpiKey } from '../../config';
import { KPI_METRIC } from '../../data/kpiMetric';
import { refreshErrorOf } from '../../data/refreshError';
import { CURRENT_RANGE_MS, useRangeQuery } from '../../data/useRangeQuery';

export type Tile = ReturnType<typeof useTile>;

/**
 * A Prometheus series over the range of the page, as a tile reads it: the sparkline's points, and a
 * headline from a second query of the last 30 s, frozen where the first one ends, so a paused tile shows one instant.
 * A tile with no `spark` draws no chart: the range then only says whether the series exists, and
 * what the tile says of a failure or a wait is the headline's alone.
 */
export function useTile(kpi: KpiKey, paused: boolean, scale: number, spark = true) {
  const metric = KPI_METRIC[kpi];
  const { range, rangeMs } = useTimeRange();
  const refused = useContext(LoginRefusedContext);
  const chart = useRangeQuery(metric, undefined, rangeMs, paused);
  const current = useRangeQuery(metric, undefined, CURRENT_RANGE_MS, paused, chart.end);
  const series = chart.series;
  const { points, data } = useMemo(() => {
    const kept = series?.points ?? [];
    return { points: kept, data: kept.map((p) => p.v * scale) };
  }, [series, scale]);
  const last = current.series?.points.at(-1)?.v;
  // Whether the last range answered had no point: kept while a new range loads, so that a tile
  // neither goes nor comes back for that time.
  const [noPast, setNoPast] = useState(false);
  if (series !== null && noPast !== (series.points.length === 0)) setNoPast(!noPast);
  const silent = current.series !== null && last === undefined;
  // The queries whose answers the tile shows.
  const drawn = spark ? [chart, current] : [current];
  // The message of a query that failed with nothing to show.
  const chartError = spark && chart.series === null ? chart.error : null;
  const currentError = current.series === null ? current.error : null;
  const failure = chartError ?? currentError;
  return {
    spark,
    phrase: rangePhrase(range),
    points,
    data,
    // Where the sparkline ends when that is not now: it is paused, its refresh failed, or the
    // login is refused.
    pausedAt: paused || refused || (spark && chart.error !== null) ? chart.end : null,
    start: chart.start,
    since: chart.since,
    // Why the tile has no value or no sparkline: the message of the query that failed.
    failure,
    // The sparkline's alone: the chart is unreadable without its series.
    error: chartError,
    // What the sparkline or the headline shows is its last answer: the refresh after it failed.
    refreshError: refreshErrorOf(...drawn),
    // None of what the tile shows has answered yet, and it still can.
    pending: !refused && drawn.every((q) => q.series === null) && failure === null,
    // The headline answered, and there is no point: its exporter is down, or there is no such series.
    silent,
    // No point over the range either: the series does not exist (no GPU).
    absent: silent && noPast,
    last: last === undefined ? undefined : last * scale,
  };
}
