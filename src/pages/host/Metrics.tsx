import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { ErrorState } from '@sckyzo/cosmos-react';
import { useCallback, useContext, useMemo } from 'react';
import { LoginRefusedContext } from '../../app/role';
import { refreshErrorOf } from '../../data/refreshError';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { formatAxis, useTimeZone, zoneSuffix } from '../../app/time';
import { HistoryNote } from '../../components/HistoryNote';
import { useConfig } from '../../config';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { grafanaUrl } from '../../app/links';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { AboveThreshold } from './AboveThreshold';
import {
  axisCategories,
  axisFloor,
  formatTick,
  METRICS,
  overThreshold,
  rangeStats,
  timeTicks,
  warnBand,
  type Metric,
} from './metrics';

const DAY_MS = 86_400_000;

/**
 * One series of the section: its title, its threshold when it has one, and the newest sample, then
 * the min, average and max over the range, then the chart, with its axes, and the threshold as a
 * dashed line over the band it starts.
 */
function MetricCard({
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
  const timeZone = useTimeZone();
  const refused = useContext(LoginRefusedContext);
  // The value is the newest sample, whatever the range: a long range steps over the last minutes.
  const current = useRangeQuery(metric.key, host, CURRENT_RANGE_MS, paused, chart.end);
  const points = useMemo(() => chart.series?.points ?? [], [chart.series]);
  const data = useMemo(() => points.map((p) => p.v), [points]);
  const times = useMemo(() => points.map((p) => p.t), [points]);
  const categories = useMemo(
    () => axisCategories(times, rangeMs, timeZone),
    [times, rangeMs, timeZone]
  );
  // The axis labels round times (every 5 minutes over 30); the tooltip writes the full category.
  const ticks = useMemo(() => {
    const category = new Map(times.map((t, i) => [t, categories[i]!]));
    return new Map(
      timeTicks(times, rangeMs, timeZone).map((t) => [
        category.get(t)!,
        formatTick(t, rangeMs, timeZone),
      ])
    );
  }, [times, categories, rangeMs, timeZone]);
  const xTicks = useMemo(() => [...ticks.keys()], [ticks]);
  const formatXTick = useCallback(
    (category: string | number) => ticks.get(String(category)) ?? String(category),
    [ticks]
  );
  const last = current.series?.points.at(-1)?.v;
  const over = overThreshold(metric, last);
  const stats = rangeStats(data);
  // The value answered with no point: a host that has just died still has the curve of its past.
  const silent = current.series !== null && last === undefined;
  const lastDrawn = times.at(-1);
  // Why there is no curve, and why there is no value: the message of a question that failed before
  // any answer.
  const chartError = chart.series === null ? chart.error : null;
  const valueError = current.series === null ? current.error : null;
  const band = warnBand(metric, data);
  // Paused, the time the chart ends at, which the value is read up to; nothing before the chart's
  // first answer, as there is no such time yet. A value that could not be refreshed, or that stays
  // after a refused login, has its own.
  const old = current.series !== null && (refused || current.error !== null);
  const end = old ? current.end : chart.end;
  const at = (t: number, spanMs: number) =>
    `${formatAxis(t, spanMs, timeZone)}${zoneSuffix(timeZone)}`;
  const readAt =
    silent && lastDrawn !== undefined
      ? `last point ${at(lastDrawn, rangeMs)}`
      : valueError !== null
        ? null
        : !paused && !old
          ? 'now'
          : end === null
            ? null
            : at(end, DAY_MS);
  const f = metric.format;
  return (
    <div
      data-metric={metric.key}
      className="min-w-0 rounded-xl border border-(--color-border) bg-white p-4 dark:bg-gray-900"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-(--color-text-primary)">{metric.title}</h3>
        {metric.warnAbove !== undefined && (
          <span className="inline-flex items-center gap-1.5 text-xs text-(--color-text-secondary)">
            <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-amber-500" />
            {`warn above ${f(metric.warnAbove)}`}
          </span>
        )}
        <span className="ms-auto flex items-baseline gap-1.5">
          <b
            data-intent={over ? 'warning' : undefined}
            className={`text-2xl font-semibold tabular-nums ${
              over ? 'text-amber-700 dark:text-amber-400' : 'text-(--color-text-primary)'
            }`}
          >
            {last === undefined ? '—' : f(last)}
            {over && <AboveThreshold />}
          </b>
          {readAt !== null && (
            <span className="text-xs text-(--color-text-secondary)">{readAt}</span>
          )}
        </span>
      </div>
      {stats !== null && (
        <p className="mt-1 text-xs text-(--color-text-secondary) tabular-nums">
          {`min ${f(stats.min)} · avg ${f(stats.avg)} · max ${f(stats.max)}`}
        </p>
      )}
      <RefreshError
        // With no curve either, the error in its place says it.
        error={refreshErrorOf(chart, current) ?? (chartError === null ? valueError : null)}
        className="mt-1"
      />
      {chartError !== null ? (
        <ErrorState compact title="Could not read this series" description={chartError} />
      ) : (
        <>
          {/* No answer yet: say nothing, rather than that the series is empty. */}
          {silent && <p className="mt-2 text-xs text-(--color-text-secondary)">{metric.empty}</p>}
          {data.length > 0 && (
            <div className="mt-3">
              <LineAreaChart
                series={[{ name: metric.title, data }]}
                categories={categories}
                xTicks={xTicks}
                formatXTick={formatXTick}
                variant="area"
                height={240}
                min={axisFloor(metric, data)}
                max={metric.max}
                formatValue={f}
                xTitle={timeZone === 'UTC' ? 'Time (UTC)' : undefined}
                referenceLines={
                  metric.warnAbove === undefined
                    ? undefined
                    : [
                        {
                          value: metric.warnAbove,
                          label: `warn above ${f(metric.warnAbove)}`,
                          intent: 'warning',
                          dashed: true,
                        },
                      ]
                }
                referenceBands={band === null ? undefined : [{ ...band, intent: 'warning' }]}
                ariaLabel={`${metric.title}, ${phrase}`}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Metrics({ host, paused }: { host: string; paused: boolean }) {
  const { links } = useConfig();
  const { range, rangeMs } = useTimeRange();
  // One query per series: a fixed set, so the hooks are written out.
  const cpu = useRangeQuery('cpu', host, rangeMs, paused);
  const memory = useRangeQuery('memory', host, rangeMs, paused);
  const temperature = useRangeQuery('temperature', host, rangeMs, paused);
  const powerW = useRangeQuery('powerW', host, rangeMs, paused);
  const answers = { cpu, memory, temperature, powerW };
  const phrase = rangePhrase(range);
  return (
    <Panel
      title="Metrics"
      sub={`Prometheus, ${phrase} · min, average and max over the range`}
      help={<HistoryNote start={cpu.start} since={cpu.since} />}
      action={<ExternalLinkButton label="Open in Grafana" url={grafanaUrl(links, host)} />}
    >
      {/* Two charts a row from 56 rem of the section's width (rem is 16 px): under it, a chart is
          too narrow for its axis. */}
      <div className="@container/metrics">
        <div className="grid grid-cols-1 gap-4 @min-[56rem]/metrics:grid-cols-2">
          {METRICS.map((metric) => (
            <MetricCard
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
    </Panel>
  );
}
