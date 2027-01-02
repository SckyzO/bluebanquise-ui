import { LineAreaChart, type LineAreaChartProps } from '@sckyzo/cosmos-charts';
import { memo, useMemo } from 'react';
import { useTimeRange } from '../../app/timeRangeContext';
import { useTimeAxis } from '../../components/timeAxis';
import type { Series } from '../../data/model';
import { axisFloor, bands, formatWithLimits, limitLines, type Limit, type Metric } from './metrics';

/**
 * The curve of a metric with its axes, and each of its thresholds as a dashed line: in the Metrics
 * section and on the Overview. Memoized, since drawing it is most of the work of the page: it is
 * drawn again for new points, and not because the page or another metric has news.
 */
export const MetricChart = memo(function MetricChart({
  metric,
  points,
  limits,
  phrase,
  hasZones = false,
  ...rest
}: {
  metric: Metric;
  points: Series['points'];
  limits: Limit[];
  /** The range, as the name of the chart says it. */
  phrase: string;
  /** Tints what is above each threshold. */
  hasZones?: boolean;
} & Pick<LineAreaChartProps, 'height' | 'xTitle'>) {
  const { rangeMs } = useTimeRange();
  const data = useMemo(() => points.map((p) => p.v), [points]);
  const times = useMemo(() => points.map((p) => p.t), [points]);
  const { categories, xTicks, formatXTick } = useTimeAxis(times, rangeMs);
  const at = limits.map((l) => l.at);
  const atOf = (level: Limit['level']) => limits.find((l) => l.level === level)?.at ?? null;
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
      referenceBands={
        hasZones
          ? bands(metric, data, { warning: atOf('warning'), critical: atOf('critical') })
          : undefined
      }
      ariaLabel={`${metric.title}, ${phrase}`}
      {...rest}
    />
  );
});
