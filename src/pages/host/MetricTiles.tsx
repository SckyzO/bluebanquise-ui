import { Sparkline } from '@sckyzo/cosmos-charts';
import { ErrorState, KpiCard } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { RefreshError } from '../../components/RefreshError';
import { refreshErrorOf } from '../../data/refreshError';
import type { RangeAnswer } from '../../data/useRangeQuery';
import { AboveThreshold } from './AboveThreshold';
import {
  formatWithLimits,
  limitLines,
  METRICS,
  SPARK_POINTS,
  tileScaleOf,
  type Metric,
} from './metrics';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useMetricCharts, useMetricValue } from './useMetric';

function Tile({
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
  const data = (chart.series?.points ?? []).map((p) => p.v);
  const scale = tileScaleOf(
    metric,
    limits.map((l) => l.at)
  );
  const said = limits.map((l) => l.text).join(', ');
  const sub = last === undefined && current.series !== null ? metric.empty : said || undefined;
  const refreshError = refreshErrorOf(chart, current);
  // A question that failed before any answer: the tile has no line without its value.
  const failure =
    (chart.series === null ? chart.error : null) ??
    (current.series === null ? current.error : null);
  return (
    <KpiCard
      label={metric.title}
      value={
        last === undefined ? (
          '—'
        ) : (
          <>
            {metric.format(last)}
            {level && <AboveThreshold level={level} />}
          </>
        )
      }
      // No answer yet: say nothing, rather than that the series is empty.
      sub={
        refreshError === null ? (
          sub
        ) : (
          <>
            {sub}
            <RefreshError error={refreshError} />
          </>
        )
      }
      intent={intent ?? 'neutral'}
      variant={intent === undefined ? 'outline' : 'tinted'}
      chart={
        failure !== null ? (
          <ErrorState compact title="Could not read this series" description={failure} />
        ) : (
          last !== undefined &&
          data.length > 0 && (
            <Sparkline
              data={data}
              variant="line"
              // The line is the trend: the series averaged, the value stays raw.
              buckets={SPARK_POINTS}
              strokeWidth={1.5}
              height={34}
              min={scale.min}
              max={scale.max}
              referenceLines={limitLines(limits)}
              referenceLinesInTooltip
              label={metric.title}
              formatValue={formatWithLimits(
                metric.format,
                metric.unit ?? '',
                limits.map((l) => l.at)
              )}
              ariaLabel={`${metric.title}, ${phrase}`}
            />
          )
        )
      }
    />
  );
}

/** The Overview's four metric tiles: the Metrics section's queries, a sparkline with no axis each. */
export function MetricTiles({ host, paused }: { host: string; paused: boolean }) {
  const { range } = useTimeRange();
  const charts = useMetricCharts(host, paused);
  const phrase = rangePhrase(range);
  return (
    <OverviewCard
      title="Metrics"
      icon={SECTION_ICONS.metrics}
      fill
      meta={
        // The note is about the range's history: on a narrow card the two wrap together.
        <span className="inline-flex items-center gap-1.5">
          <CardMeta>Prometheus, {phrase}</CardMeta>
          <HistoryNote start={charts.cpu.start} since={charts.cpu.since} />
        </span>
      }
      action={<SectionLink section="metrics">Metrics</SectionLink>}
    >
      <div className="@container">
        <div className="grid grid-cols-2 gap-2.5 @xl:grid-cols-4">
          {METRICS.map((metric) => (
            <Tile
              key={metric.key}
              metric={metric}
              host={host}
              chart={charts[metric.key]}
              paused={paused}
              phrase={phrase}
            />
          ))}
        </div>
      </div>
    </OverviewCard>
  );
}
