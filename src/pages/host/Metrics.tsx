import { Sparkline } from '@sckyzo/cosmos-charts';
import { SparkAxis } from '../../components/SparkAxis';
import type { HostMetric } from '../../data/range';
import type { Series } from '../../data/model';
import { useRangeQuery } from '../../data/useRangeQuery';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { HistoryNote } from '../../components/HistoryNote';
import { useConfig } from '../../config';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { grafanaUrl } from '../../app/links';
import { Panel } from '../../components/Panel';

type Metric = {
  key: HostMetric;
  title: string;
  /** What a value looks like, unit included. */
  format: (v: number) => string;
  min?: number;
  max?: number;
  /** Said when the series has no point. */
  empty: string;
};

const METRICS: Metric[] = [
  { key: 'cpu', title: 'Load (1 min)', format: (v) => v.toFixed(1), empty: 'No sample' },
  {
    key: 'memory',
    title: 'Memory used',
    format: (v) => `${v.toFixed(0)} %`,
    min: 0,
    max: 100,
    empty: 'No sample',
  },
  {
    key: 'temperature',
    title: 'Temperature',
    format: (v) => `${v.toFixed(0)} °C`,
    empty: 'No sample',
  },
  {
    key: 'powerW',
    title: 'Power (BMC)',
    format: (v) => `${v.toFixed(0)} W`,
    empty: 'No sample: the BMC does not answer',
  },
];

function MetricCard({
  metric,
  series,
  phrase,
}: {
  metric: Metric;
  series: Series | null;
  phrase: string;
}) {
  const points = series?.points ?? [];
  const data = points.map((p) => p.v);
  const last = data.at(-1);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-(--color-text-secondary)">{metric.title}</span>
        <b className="font-mono">{last === undefined ? '—' : metric.format(last)}</b>
      </div>
      {last === undefined ? (
        // No answer yet: say nothing, rather than that the series is empty.
        series !== null && (
          <p className="mt-2 text-xs text-(--color-text-secondary)">{metric.empty}</p>
        )
      ) : (
        <Sparkline
          data={data}
          height={70}
          min={metric.min}
          max={metric.max}
          label={metric.title}
          formatValue={metric.format}
          ariaLabel={`${metric.title}, ${phrase}`}
        />
      )}
      {last !== undefined && <SparkAxis points={points} />}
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
      sub={`Prometheus · ${phrase}`}
      action={
        <div className="flex items-center gap-3">
          <HistoryNote metric="cpu" host={host} start={cpu.start} />
          <ExternalLinkButton label="Open in Grafana" url={grafanaUrl(links, host)} />
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        {METRICS.map((metric) => (
          <MetricCard
            key={metric.key}
            metric={metric}
            series={answers[metric.key].series}
            phrase={phrase}
          />
        ))}
      </div>
    </Panel>
  );
}
