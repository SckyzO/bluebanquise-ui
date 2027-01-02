import { useContext, useMemo, useState } from 'react';
import { LoginRefusedContext } from '../../app/role';
import { useTimeRange } from '../../app/timeRangeContext';
import type { KpiKey } from '../../config';
import { KPI_METRIC } from '../../data/kpiMetric';
import { refreshErrorOf } from '../../data/refreshError';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';

export type Tile = ReturnType<typeof tileOf>;

/** The pause of a card with several curves: `end` is the instant they all stop at. */
export type Pause = { paused: boolean; end: number | null };

export const LIVE: Pause = { paused: false, end: null };

/**
 * A Prometheus series over the range of the session, times `scale`. Asks nothing while not `asked`.
 */
export function useCurve(kpi: KpiKey, scale: number, { paused, end }: Pause, asked = true) {
  const { rangeMs } = useTimeRange();
  const answer = useRangeQuery(asked ? KPI_METRIC[kpi] : null, undefined, rangeMs, paused, end);
  const { series } = answer;
  const points = useMemo(
    () => (series?.points ?? []).map(({ t, v }) => ({ t, v: v * scale })),
    [series, scale]
  );
  // Whether the last range answered had no point: kept while a new range loads, so that a tile
  // neither goes nor comes back for that time.
  const [noPast, setNoPast] = useState(false);
  if (series !== null && noPast !== (series.points.length === 0)) setNoPast(!noPast);
  return { answer, points, noPast, scale };
}

/**
 * What a tile or a card says of a curve and of its newest value, `current`. One that draws no curve
 * says nothing of its failures or its wait: the range then only says whether the series exists.
 */
export function tileOf(
  { answer: chart, points, noPast, scale }: ReturnType<typeof useCurve>,
  current: RangeAnswer,
  { drawsCurve, refused }: { drawsCurve: boolean; refused: boolean }
) {
  const last = current.series?.points.at(-1)?.v;
  const silent = current.series !== null && last === undefined;
  // The queries whose answers are on screen.
  const drawn = drawsCurve ? [chart, current] : [current];
  // The message of a query that failed with nothing to show.
  const curveError = drawsCurve && chart.series === null ? chart.error : null;
  const valueError = current.series === null ? current.error : null;
  return {
    points,
    start: chart.start,
    since: chart.since,
    // Why there is no curve: the message of its query. Always null for a tile, which draws none.
    curveError,
    // Why there is no value.
    valueError,
    // What is on screen is the last answer: the refresh after it failed.
    refreshError: refreshErrorOf(...drawn),
    // Nothing of the curve has answered yet, and it still can.
    drawing: !refused && chart.series === null && chart.error === null,
    // The same of the value.
    pending: !refused && current.series === null && current.error === null,
    // The value answered, and there is no point: its exporter is down, or there is no such series.
    silent,
    // After a refused login, what is on screen is not of now.
    refused,
    // No point over the range either: the series does not exist (no GPU).
    absent: silent && noPast,
    last: last === undefined ? undefined : last * scale,
  };
}

/**
 * A Prometheus series over the range of the session, and its newest value from a second query of
 * the last 30 s, frozen where the first one ends, so a paused curve and its value show one instant.
 * A tile gives no `curve`: it is always live. A card that draws the series gives its pause. Asks
 * nothing while not `asked`.
 */
export function useTile(
  kpi: KpiKey,
  scale: number,
  curve: Pause | null = null,
  asked = true
): Tile {
  const pause = curve ?? LIVE;
  const refused = useContext(LoginRefusedContext);
  const chart = useCurve(kpi, scale, pause, asked);
  const current = useRangeQuery(
    asked ? KPI_METRIC[kpi] : null,
    undefined,
    CURRENT_RANGE_MS,
    pause.paused,
    pause.end ?? chart.answer.end
  );
  return tileOf(chart, current, { drawsCurve: curve !== null, refused });
}
