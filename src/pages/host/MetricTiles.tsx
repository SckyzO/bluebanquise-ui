import { Sparkline } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { METRICS, smooth, type Metric } from './metrics';
import { CardMeta, OverviewCard } from './OverviewCard';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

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
  // The value is the newest sample, whatever the range, as in the Metrics tab.
  const current = useRangeQuery(metric.key, host, CURRENT_RANGE_MS, paused, chart.end);
  // The line is the trend: the series averaged, the value stays raw.
  const data = smooth((chart.series?.points ?? []).map((p) => p.v));
  const last = current.series?.points.at(-1)?.v;
  return (
    <div className="py-row-8 min-w-0 rounded-xl border border-(--color-border) px-2.5">
      <div className="text-xs text-(--color-text-secondary)">{metric.title}</div>
      <div className="text-lg leading-tight font-semibold tabular-nums">
        {last === undefined ? '—' : metric.format(last)}
      </div>
      {chart.error !== null ? (
        <ErrorState compact title="Could not read this series" description={chart.error} />
      ) : last === undefined ? (
        // No answer yet: say nothing, rather than that the series is empty.
        current.series !== null && (
          <p className="mt-1 text-xs text-(--color-text-secondary)">{metric.empty}</p>
        )
      ) : (
        data.length > 0 && (
          <Sparkline
            data={data}
            variant="line"
            height={34}
            min={metric.min}
            max={metric.max}
            label={metric.title}
            formatValue={metric.format}
            ariaLabel={`${metric.title}, ${phrase}`}
          />
        )
      )}
    </div>
  );
}

/** The Overview's four metric tiles: the Metrics tab's queries, a sparkline with no axis each. */
export function MetricTiles({
  host,
  paused,
  onTab,
}: {
  host: string;
  paused: boolean;
  onTab: (tab: HostTab) => void;
}) {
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
      meta={
        // The note is about the range's history: on a narrow card the two wrap together.
        <span className="inline-flex items-center gap-1.5">
          <CardMeta>Prometheus, {phrase}</CardMeta>
          <HistoryNote start={cpu.start} since={cpu.since} />
        </span>
      }
      action={
        <TabLink tab="metrics" onTab={onTab}>
          Metrics tab
        </TabLink>
      }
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
