import { useRef } from 'react';
import { useTimeZone } from '../../app/time';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { RefreshError } from '../../components/RefreshError';
import { refreshErrorOf } from '../../data/refreshError';
import type { RangeAnswer } from '../../data/useRangeQuery';
import { AboveThreshold } from './AboveThreshold';
import { Toned } from './GpuParts';
import { MetricChart } from './MetricChart';
import { METRICS, type Metric } from './metrics';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useMetricCharts, useMetricValue } from './useMetric';
import { useSize } from './useSize';

const heightOf = ({ height }: { height: number }) => height;
/** The height of a chart until its room is measured. */
const UNMEASURED = 120;

/** A metric's line: its title, its thresholds and its value now, then its chart on the height left. */
function MetricRow({
  metric,
  host,
  chart,
  paused,
  phrase,
}: {
  metric: Metric;
  host: string;
  chart: RangeAnswer;
  paused: boolean;
  phrase: string;
}) {
  const { current, last, limits, level, intent } = useMetricValue(metric, host, chart, paused);
  const room = useRef<HTMLDivElement>(null);
  const height = useSize(room, heightOf) ?? UNMEASURED;
  const points = chart.series?.points ?? [];
  const silent = last === undefined && current.series !== null;
  // A question that failed before any answer: with no curve, or with a curve and no value.
  const chartError = chart.series === null ? chart.error : null;
  const valueError = current.series === null ? current.error : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-(--color-border) pt-2 first:border-t-0 first:pt-0">
      <div className="flex items-baseline gap-2">
        <h3 className="text-2xs font-medium tracking-wide whitespace-nowrap text-(--color-text-secondary) uppercase">
          {metric.title}
        </h3>
        {/* No answer yet: say nothing, rather than that the series is empty. */}
        <span className="min-w-0 text-xs text-(--color-text-secondary)">
          {silent ? metric.empty : limits.map((l) => l.text).join(', ')}
        </span>
        <b className="ms-auto text-lg leading-6 font-semibold whitespace-nowrap">
          <Toned intent={intent}>
            {last === undefined ? '—' : metric.format(last)}
            {level && <AboveThreshold level={level} />}
          </Toned>
        </b>
      </div>
      {/* Short: the height of the card is given, and the next metric is just below. */}
      {chartError !== null ? (
        <RefreshError isShort what="Could not read this series" error={chartError} />
      ) : (
        <RefreshError isShort error={refreshErrorOf(chart, current) ?? valueError} />
      )}
      {/* The chart is out of the flow: its height follows its room, and never makes it. */}
      <div ref={room} className="relative min-h-0 flex-1">
        {points.length > 0 && (
          <div className="absolute inset-0">
            <MetricChart
              metric={metric}
              points={points}
              limits={limits}
              phrase={phrase}
              height={height}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The Overview's four metrics, the queries of the Metrics section: a chart each, with its axes and
 * its thresholds. The four share the height of the card, which its cell gives.
 */
export function MetricsCard({ host, paused }: { host: string; paused: boolean }) {
  const { range } = useTimeRange();
  const timeZone = useTimeZone();
  const charts = useMetricCharts(host, paused);
  const phrase = rangePhrase(range);
  return (
    <OverviewCard
      title="Metrics"
      icon={SECTION_ICONS.metrics}
      holds
      meta={
        // The note is about the range's history: on a narrow card the two wrap together.
        <span className="inline-flex items-center gap-1.5">
          <CardMeta>{`Prometheus, ${phrase}${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}</CardMeta>
          <HistoryNote start={charts.cpu.start} since={charts.cpu.since} />
        </span>
      }
      action={<SectionLink section="metrics">Metrics</SectionLink>}
    >
      <div className="flex h-full flex-col">
        {METRICS.map((metric) => (
          <MetricRow
            key={metric.key}
            metric={metric}
            host={host}
            chart={charts[metric.key]}
            paused={paused}
            phrase={phrase}
          />
        ))}
      </div>
    </OverviewCard>
  );
}
