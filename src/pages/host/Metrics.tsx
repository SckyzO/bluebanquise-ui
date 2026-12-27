import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { Badge, ErrorState, Link } from '@sckyzo/cosmos-react';
import { useCallback, useContext, useMemo } from 'react';
import { LoginRefusedContext } from '../../app/role';
import type { Snapshot } from '../../data/model';
import { refreshErrorOf } from '../../data/refreshError';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import { levelOf, ruleAlertsKnown, ruleNote } from '../../data/thresholds';
import { CURRENT_RANGE_MS, useRangeQuery, type RangeAnswer } from '../../data/useRangeQuery';
import { rulesParams } from '../../app/rulesTab';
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
  bands,
  formatTick,
  formatWithLimits,
  limitsOf,
  METRICS,
  rangeStats,
  timeTicks,
  type Metric,
} from './metrics';
import { useAtPause, useThresholds, type HostThresholds } from './useThresholds';

const DAY_MS = 86_400_000;

const TONES = {
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
};
// The colours the chart gives its lines.
const KEYS = {
  warning: 'border-(--color-status-warn)',
  danger: 'border-(--color-status-crit)',
};

// The names of the thresholds in the chart's tooltip.
const NAMES = { warning: 'Warning', critical: 'Critical' };

/**
 * Which rule watches the chart, with a link to its row in the Rules tab, and what Prometheus says of
 * its alert on this host. It reads the snapshot by itself: "fires in 2 min" counts down between two
 * answers of the chart, which does not draw again. `held` is the snapshot of the pause, null while
 * live.
 */
function RuleText({
  host,
  answer,
  held,
}: {
  host: string;
  answer: HostThresholds;
  held: Snapshot | null;
}) {
  const live = useSnapshot(selectSnapshot);
  if (answer.state === 'unknown') return 'Thresholds unknown: Prometheus did not give its rules';
  const s = held ?? live;
  const { badge, rule, text } = ruleNote({
    thresholds: answer.thresholds,
    ruleAlerts: s.ruleAlerts.filter((a) => a.host === host),
    alerts: s.alerts,
    alertsKnown: ruleAlertsKnown(s),
    now: s.now,
  });
  return (
    <>
      {badge !== null && (
        <>
          <Badge
            intent={badge === 'Firing' ? 'danger' : 'neutral'}
            appearance="outline"
            className="me-0.75"
          >
            {badge}
          </Badge>{' '}
        </>
      )}
      {rule !== null && (
        <Link href={`/alerts?${rulesParams({ q: rule })}`} className="text-xs">
          {rule}
        </Link>
      )}
      {text}
    </>
  );
}

/**
 * One series of the section: its title, its thresholds when alert rules set some, and the newest
 * sample, then the min, average and max over the range with what the rules say of the host, then the
 * chart, with its axes, and each threshold as a dashed line over the band it starts.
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
  const source = useSource();
  // Held here and not by the text, which goes away while a new range is asked.
  const held = useAtPause(source.getSnapshot, paused);
  const answer = useThresholds(host, metric.key, chart, rangeMs, paused);
  const thresholds = answer?.state === 'known' ? answer.thresholds : null;
  const limits = limitsOf(metric, thresholds);
  const level = thresholds && levelOf(thresholds, last);
  const intent = limits.find((l) => l.level === level)?.intent;
  const stats = rangeStats(data);
  // The value answered with no point: a host that has just died still has the curve of its past.
  const silent = current.series !== null && last === undefined;
  const lastDrawn = times.at(-1);
  // Why there is no curve, and why there is no value: the message of a question that failed before
  // any answer.
  const chartError = chart.series === null ? chart.error : null;
  const valueError = current.series === null ? current.error : null;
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
        {limits.map((l) => (
          <span
            key={l.level}
            className="inline-flex items-center gap-1.5 text-xs text-(--color-text-secondary)"
          >
            <span aria-hidden="true" className={`w-4 border-t-2 border-dashed ${KEYS[l.intent]}`} />
            {l.text}
          </span>
        ))}
        <span className="ms-auto flex items-baseline gap-1.5">
          <b
            data-intent={intent}
            className={`text-2xl font-semibold tabular-nums ${
              intent === undefined ? 'text-(--color-text-primary)' : TONES[intent]
            }`}
          >
            {last === undefined ? '—' : f(last)}
            {level && <AboveThreshold level={level} />}
          </b>
          {readAt !== null && (
            <span className="text-xs text-(--color-text-secondary)">{readAt}</span>
          )}
        </span>
      </div>
      {stats !== null && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-(--color-text-secondary)">
          <p className="tabular-nums">
            {`min ${f(stats.min)} · avg ${f(stats.avg)} · max ${f(stats.max)}`}
          </p>
          {answer !== null && !silent && (
            // The badge is taller than the line: the margins keep the chart where it is without one.
            <p className="-my-1">
              <RuleText host={host} answer={answer} held={held} />
            </p>
          )}
        </div>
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
                min={axisFloor(
                  metric,
                  data,
                  limits.map((l) => l.at)
                )}
                max={metric.max}
                formatValue={formatWithLimits(
                  f,
                  metric.unit ?? '',
                  limits.map((l) => l.at)
                )}
                xTitle={timeZone === 'UTC' ? 'Time (UTC)' : undefined}
                // No label: the legend names the lines, which can be too close for two.
                referenceLines={limits.map(({ level, at, intent }) => ({
                  value: at,
                  name: NAMES[level],
                  intent,
                  dashed: true,
                }))}
                referenceLinesInTooltip
                referenceBands={bands(metric, data, {
                  warning: thresholds?.warning?.at ?? null,
                  critical: thresholds?.critical?.at ?? null,
                })}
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
