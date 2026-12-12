import { Sparkline } from '@sckyzo/cosmos-charts';
import { SparkAxis } from '../../components/SparkAxis';
import type { HostDetail, Series } from '../../data/model';
import { useConfig } from '../../config';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { grafanaUrl } from '../../app/links';
import { Panel } from '../../components/Panel';

type Metric = {
  key: keyof HostDetail['metrics'];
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

function MetricCard({ metric, series }: { metric: Metric; series: Series }) {
  const data = series.points.map((p) => p.v);
  const last = data.at(-1);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-(--color-text-secondary)">{metric.title}</span>
        <b className="font-mono">{last === undefined ? '—' : metric.format(last)}</b>
      </div>
      {last === undefined ? (
        <p className="mt-2 text-xs text-(--color-text-secondary)">{metric.empty}</p>
      ) : (
        <Sparkline
          data={data}
          height={70}
          min={metric.min}
          max={metric.max}
          label={metric.title}
          formatValue={metric.format}
          ariaLabel={`${metric.title}, last 15 minutes`}
        />
      )}
      {last !== undefined && <SparkAxis points={series.points} />}
    </div>
  );
}

export function Metrics({ detail }: { detail: HostDetail }) {
  const { links } = useConfig();
  return (
    <Panel
      title="Metrics"
      sub="Prometheus · last 15 minutes"
      action={
        <ExternalLinkButton label="Open in Grafana" url={grafanaUrl(links, detail.host.name)} />
      }
    >
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
        {METRICS.map((metric) => (
          <MetricCard key={metric.key} metric={metric} series={detail.metrics[metric.key]} />
        ))}
      </div>
    </Panel>
  );
}
