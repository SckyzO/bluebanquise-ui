import { ErrorState } from '@sckyzo/cosmos-react';
import { grafanaUrl } from '../../app/links';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { HistoryNote } from '../../components/HistoryNote';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { useConfig } from '../../config';
import type { GpuSeries, InventoryHost, ProbeConfig } from '../../data/model';
import type { GpuMetric } from '../../data/range';
import { refreshErrorOf } from '../../data/refreshError';
import { useGpuNow, useGpuRange } from '../../data/useGpuQuery';
import type { PolledAnswer } from '../../data/usePolledQuery';
import { CURRENT_RANGE_MS, useRangeQuery } from '../../data/useRangeQuery';
import { GpuChartCard } from './GpuChartCard';
import { GB, GPU_CHARTS, gpuTempThreshold, modelsText } from './gpus';
import { GpuTable } from './GpuTable';

/**
 * The GPUs section of a host with GPUs: the table of each GPU now, then one chart per metric over
 * the page's range, one line per GPU. It follows the range and the Pause as Metrics does; the table
 * and the BMC's power are read at the end the charts show.
 */
export function Gpus({
  host,
  inventory,
  config,
  paused,
}: {
  host: string;
  inventory: InventoryHost;
  /** null while the Supervision pack is not read: the GPUs then have no threshold. */
  config: ProbeConfig | null;
  paused: boolean;
}) {
  const { links } = useConfig();
  const { range, rangeMs } = useTimeRange();
  // One query per chart: a fixed set, so the hooks are written out.
  const temperature = useGpuRange('gpuTemperature', host, rangeMs, paused);
  const memoryTemperature = useGpuRange('gpuMemoryTemperature', host, rangeMs, paused);
  const utilization = useGpuRange('gpuUtilization', host, rangeMs, paused);
  const memoryUsed = useGpuRange('gpuMemoryUsed', host, rangeMs, paused);
  const power = useGpuRange('gpuPowerW', host, rangeMs, paused);
  const smClock = useGpuRange('gpuSmClock', host, rangeMs, paused);
  const answers: Record<GpuMetric, PolledAnswer<GpuSeries[]>> = {
    gpuTemperature: temperature,
    gpuMemoryTemperature: memoryTemperature,
    gpuUtilization: utilization,
    gpuMemoryUsed: memoryUsed,
    gpuPowerW: power,
    gpuSmClock: smClock,
  };
  const now = useGpuNow(host, rangeMs, paused, temperature.end);
  const bmc = useRangeQuery('powerW', host, CURRENT_RANGE_MS, paused, temperature.end);
  const threshold = config === null ? null : gpuTempThreshold(config);
  const phrase = rangePhrase(range);

  const gpus = now.value ?? [];
  const listed = inventory.gpus?.length ?? 0;
  const capacities = gpus.flatMap((g) =>
    g.memoryCapacityBytes === null ? [] : [g.memoryCapacityBytes]
  );
  const capacityGB = capacities.length === 0 ? null : Math.max(...capacities) / GB;
  // Until the GPUs answer, the models the inventory lists, so that the line does not change at the
  // first answer.
  const models = now.value === null ? (inventory.gpus ?? []) : gpus.map((g) => g.model);
  const sub = [
    modelsText(models, false),
    `dcgm-exporter, ${phrase}`,
    'now, then min and max over the range',
  ]
    .filter((part) => part !== '')
    .join(' · ');
  // The panel's body: what failed, nothing before the first answer, the exporter's silence over the
  // charts that still have a past or could not be read, or the GPUs.
  const drawn = gpus.length > 0;
  const shown = drawn
    ? GPU_CHARTS
    : GPU_CHARTS.filter(({ key }) => {
        const { value, error } = answers[key];
        return value === null ? error !== null : value.some((g) => g.series.points.length > 0);
      });
  // Three charts a row from 117.5 rem of the section's width (the mockup's 1880 px of content), two
  // from 56 rem, where a chart has room for its axis, one under it.
  const charts = (
    <div className="@container/gpus">
      <div
        className={`grid grid-cols-1 gap-4 @min-[56rem]/gpus:grid-cols-2 @min-[117.5rem]/gpus:grid-cols-3 ${drawn ? 'p-4' : 'pt-4'}`}
      >
        {shown.map((chart) => (
          <GpuChartCard
            key={chart.key}
            chart={chart}
            answer={answers[chart.key]}
            now={gpus}
            threshold={chart.key === 'gpuTemperature' ? threshold : null}
            capacityGB={chart.key === 'gpuMemoryUsed' ? capacityGB : null}
            phrase={phrase}
          />
        ))}
      </div>
    </div>
  );
  return (
    <Panel
      title="GPUs"
      sub={
        <>
          {sub}
          {gpus.length > 0 && gpus.length < listed && (
            <span className="block text-red-700 dark:text-red-400">
              {`GPU count ${gpus.length} of ${listed}`}
            </span>
          )}
        </>
      }
      help={<HistoryNote start={temperature.start} since={temperature.since} />}
      action={<ExternalLinkButton label="Open in Grafana" url={grafanaUrl(links, host)} />}
      flush={drawn || (now.error === null && now.value === null)}
    >
      {now.value === null ? (
        now.error !== null && (
          <ErrorState compact title="Could not read the GPUs" description={now.error} />
        )
      ) : gpus.length === 0 ? (
        <>
          <p className="text-sm text-(--color-text-secondary)">
            {`No answer from dcgm-exporter on ${host}: the GPUs have no numbers now.`}
          </p>
          <RefreshError error={now.error} className="mt-1" />
          {shown.length > 0 && charts}
        </>
      ) : (
        <>
          <RefreshError error={now.error ?? refreshErrorOf(bmc)} className="px-4 pt-3" />
          <GpuTable gpus={gpus} threshold={threshold} bmcW={bmc.series?.points.at(-1)?.v} />
          {charts}
        </>
      )}
    </Panel>
  );
}
