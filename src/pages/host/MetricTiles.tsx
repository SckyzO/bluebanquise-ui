import { Sparkline } from '@sckyzo/cosmos-charts';
import { ErrorState, KpiCard } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { RefreshError } from '../../components/RefreshError';
import { refreshErrorOf } from '../../data/refreshError';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { AboveThreshold } from './AboveThreshold';
import { METRICS, overThreshold, smooth, tileScaleOf, type Metric } from './metrics';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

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
  // The value is the newest sample, whatever the range, as in the Metrics section.
  const current = useRangeQuery(metric.key, host, CURRENT_RANGE_MS, paused, chart.end);
  // The line is the trend: the series averaged, the value stays raw.
  const data = smooth((chart.series?.points ?? []).map((p) => p.v));
  const scale = tileScaleOf(metric);
  const last = current.series?.points.at(-1)?.v;
  const over = overThreshold(metric, last);
  const empty = last === undefined && current.series !== null ? metric.empty : undefined;
  const sub =
    metric.warnAbove === undefined ? empty : `warn above ${metric.format(metric.warnAbove)}`;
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
            {over && <AboveThreshold />}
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
      intent={over ? 'warning' : 'neutral'}
      chart={
        failure !== null ? (
          <ErrorState compact title="Could not read this series" description={failure} />
        ) : (
          last !== undefined &&
          data.length > 0 && (
            <Sparkline
              data={data}
              variant="line"
              height={34}
              min={scale.min}
              max={scale.max}
              referenceLines={
                metric.warnAbove === undefined
                  ? undefined
                  : [{ value: metric.warnAbove, intent: 'warning', dashed: true }]
              }
              label={metric.title}
              formatValue={metric.format}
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
  const { range, rangeMs } = useTimeRange();
  // One query per series: a fixed set, so the hooks are written out.
  const cpu = useRangeQuery('cpu', host, rangeMs, paused);
  const memory = useRangeQuery('memory', host, rangeMs, paused);
  const temperature = useRangeQuery('temperature', host, rangeMs, paused);
  const powerW = useRangeQuery('powerW', host, rangeMs, paused);
  const answers = { cpu, memory, temperature, powerW };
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
          <HistoryNote start={cpu.start} since={cpu.since} />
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
              chart={answers[metric.key]}
              paused={paused}
              phrase={phrase}
            />
          ))}
        </div>
      </div>
    </OverviewCard>
  );
}
