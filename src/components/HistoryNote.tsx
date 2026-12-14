import { TooltipHelp } from '@sckyzo/cosmos-react';
import { useDirector } from '../app/directorContext';
import { formatAxis, useTimeZone } from '../app/time';
import type { RangeMetric } from '../data/range';

const DAY_MS = 86_400_000;

/**
 * A chart that reaches back before the measured history of its series draws a generated past
 * there: this hint says so, and from when the history is measured. Only the simulator has a
 * history to speak of, so without the Director there is no note. `start` is where the chart's
 * window begins; `metric` and `host` name the series, whose ring decides where measuring starts.
 */
export function HistoryNote({
  metric,
  host,
  start,
}: {
  metric: RangeMetric;
  host?: string;
  start: number | null;
}) {
  const director = useDirector();
  const timeZone = useTimeZone();
  if (director === null || start === null) return null;
  const since = director.measuredSince(metric, host);
  if (start >= since) return null;
  const text = `Before ${formatAxis(since, DAY_MS, timeZone)}: generated history (demo)`;
  return <TooltipHelp text={text} labels={{ label: text }} />;
}
