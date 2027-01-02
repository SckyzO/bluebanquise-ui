import { LineAreaChart, type LineAreaChartProps } from '@sckyzo/cosmos-charts';
import { useMemo } from 'react';
import { useTimeRange } from '../../app/timeRangeContext';
import { useTimeAxis } from '../../components/timeAxis';
import type { Series } from '../../data/model';
import { axisFloor, formatWithLimits, limitLines, type Limit, type Metric } from './metrics';

/**
 * The curve of a metric with its axes, and each of its thresholds as a dashed line: in the Metrics
 * section and on the Overview.
 */
export function MetricChart({
  metric,
  points,
  limits,
  phrase,
  ...rest
}: {
  metric: Metric;
  points: Series['points'];
  limits: Limit[];
  /** The range, as the name of the chart says it. */
  phrase: string;
} & Pick<LineAreaChartProps, 'height' | 'xTitle' | 'referenceBands'>) {
  const { rangeMs } = useTimeRange();
  const data = useMemo(() => points.map((p) => p.v), [points]);
  const times = useMemo(() => points.map((p) => p.t), [points]);
  const { categories, xTicks, formatXTick } = useTimeAxis(times, rangeMs);
  const at = limits.map((l) => l.at);
  return (
    <LineAreaChart
      series={[{ name: metric.title, data }]}
      categories={categories}
      xTicks={xTicks}
      formatXTick={formatXTick}
      variant="area"
      min={axisFloor(metric, data, at)}
      max={metric.max}
      formatValue={formatWithLimits(metric.format, metric.unit ?? '', at)}
      // No label: the legend names the lines, which can be too close for two.
      referenceLines={limitLines(limits)}
      referenceLinesInTooltip
      ariaLabel={`${metric.title}, ${phrase}`}
      {...rest}
    />
  );
}
