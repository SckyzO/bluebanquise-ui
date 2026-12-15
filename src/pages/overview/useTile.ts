import { useMemo } from 'react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import type { KpiKey } from '../../config';
import { KPI_METRIC } from '../../data/kpiMetric';
import { CURRENT_RANGE_MS, useRangeQuery } from '../../data/useRangeQuery';

export type Tile = ReturnType<typeof useTile>;

/**
 * A Prometheus series over the range of the page, as a tile reads it: the sparkline's points, and a
 * headline from a second query of the last 30 s, frozen where the first one ends, so a paused tile shows one instant.
 */
export function useTile(kpi: KpiKey, paused: boolean, scale: number) {
  const metric = KPI_METRIC[kpi];
  const { range, rangeMs } = useTimeRange();
  const chart = useRangeQuery(metric, undefined, rangeMs, paused);
  const current = useRangeQuery(metric, undefined, CURRENT_RANGE_MS, paused, chart.end);
  const series = chart.series;
  const { points, data } = useMemo(() => {
    const kept = series?.points ?? [];
    return { points: kept, data: kept.map((p) => p.v * scale) };
  }, [series, scale]);
  const last = current.series?.points.at(-1)?.v;
  const failed = chart.error !== null || current.error !== null;
  return {
    phrase: rangePhrase(range),
    points,
    data,
    pausedAt: paused ? chart.end : null,
    start: chart.start,
    since: chart.since,
    // The query that failed: the sparkline's, or the headline's.
    failed,
    // The message of the sparkline's query: the chart is unreadable without its series.
    error: chart.error,
    // Neither the sparkline nor the headline has answered yet.
    pending: chart.series === null && current.series === null && !failed,
    // The headline answered, and there is no point: the series does not exist (no GPU).
    absent: current.series !== null && current.series.points.length === 0,
    last: last === undefined ? undefined : last * scale,
  };
}
