import { useMemo } from 'react';
import { useTimeRange } from '../../app/timeRangeContext';
import { levelOf } from '../../data/thresholds';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { limitsOf, type Metric } from './metrics';
import { useThresholds } from './useThresholds';

/** The curve of each of the host's metrics, over the range of the page. */
export function useMetricCharts(host: string, paused: boolean): Record<Metric['key'], RangeAnswer> {
  const { rangeMs } = useTimeRange();
  // One query per series: a fixed set, so the hooks are written out.
  const cpu = useRangeQuery('cpu', host, rangeMs, paused);
  const memory = useRangeQuery('memory', host, rangeMs, paused);
  const temperature = useRangeQuery('temperature', host, rangeMs, paused);
  const powerW = useRangeQuery('powerW', host, rangeMs, paused);
  return { cpu, memory, temperature, powerW };
}

/** The value of a metric now, `last`, and where it stands against the thresholds of its chart. */
export function useMetricValue(metric: Metric, host: string, chart: RangeAnswer, paused: boolean) {
  const { rangeMs } = useTimeRange();
  // The value is the newest sample, whatever the range: a long range steps over the last minutes.
  const current = useRangeQuery(metric.key, host, CURRENT_RANGE_MS, paused, chart.end);
  const last = current.series?.points.at(-1)?.v;
  const answer = useThresholds(host, metric.key, chart, rangeMs, paused);
  const thresholds = answer?.state === 'known' ? answer.thresholds : null;
  const warning = thresholds?.warning?.at ?? null;
  const critical = thresholds?.critical?.at ?? null;
  // The same list while the thresholds are the same: the rules are read again and again, and a chart
  // given a new list is drawn again.
  const limits = useMemo(
    () => limitsOf(metric, { warning, critical }),
    [metric, warning, critical]
  );
  const level = thresholds && levelOf(thresholds, last);
  const intent = limits.find((l) => l.level === level)?.intent;
  return { current, last, answer, limits, level, intent };
}
