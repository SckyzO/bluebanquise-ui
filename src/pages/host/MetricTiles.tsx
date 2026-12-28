import { Sparkline } from '@sckyzo/cosmos-charts';
import { ErrorState, KpiCard } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { RefreshError } from '../../components/RefreshError';
import { refreshErrorOf } from '../../data/refreshError';
import { levelOf } from '../../data/thresholds';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { AboveThreshold } from './AboveThreshold';
import {
  formatWithLimits,
  LIMIT_NAMES,
  limitsOf,
  METRICS,
  SPARK_POINTS,
  tileScaleOf,
  type Metric,
} from './metrics';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useThresholds } from './useThresholds';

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
  const { rangeMs } = useTimeRange();
  // The value is the newest sample, whatever the range, as in the Metrics section.
  const current = useRangeQuery(metric.key, host, CURRENT_RANGE_MS, paused, chart.end);
  const data = (chart.series?.points ?? []).map((p) => p.v);
  const last = current.series?.points.at(-1)?.v;
  const answer = useThresholds(host, metric.key, chart, rangeMs, paused);
  const thresholds = answer?.state === 'known' ? answer.thresholds : null;
  const level = thresholds && levelOf(thresholds, last);
  const limits = limitsOf(metric, thresholds);
  const intent = limits.find((l) => l.level === level)?.intent;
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
            // The tooltip, which would wrap to the width of the tile, stays on one line, above the
            // charts of the next tiles.
            <div className="relative whitespace-nowrap hover:z-10">
              <Sparkline
                data={data}
                variant="line"
                // The line is the trend: the series averaged, the value stays raw.
                buckets={SPARK_POINTS}
                strokeWidth={1.5}
                height={34}
                min={scale.min}
                max={scale.max}
                referenceLines={limits.map(({ level, at, intent }) => ({
                  value: at,
                  name: LIMIT_NAMES[level],
                  intent,
                  dashed: true,
                }))}
                referenceLinesInTooltip
                label={metric.title}
                formatValue={formatWithLimits(
                  metric.format,
                  metric.unit ?? '',
                  limits.map((l) => l.at)
                )}
                ariaLabel={`${metric.title}, ${phrase}`}
              />
            </div>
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
      overflow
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
        {/* On two columns, a tooltip of the right one has no room on its right: it opens on the left
            of the point, 12 px away as on the right. */}
        <div className="grid grid-cols-2 gap-2.5 @xl:grid-cols-4 @max-xl:[&>:nth-child(even)_.recharts-tooltip-wrapper]:translate-x-[calc(-100%-24px)]">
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
