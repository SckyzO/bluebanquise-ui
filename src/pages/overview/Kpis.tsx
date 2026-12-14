import { KpiCard, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { Bell, Cpu, Gpu, Power, Server } from 'lucide-react';
import { useMemo, type ElementType, type ReactNode } from 'react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import type { KpiKey } from '../../config';
import type { RangeMetric } from '../../data/range';
import { CURRENT_RANGE_MS, useRangeQuery } from '../../data/useRangeQuery';
import { useSnapshot } from '../../data/source';
import { ExpressionHelp, SimulatedBadge } from '../../components/ExpressionNote';
import { HistoryNote } from '../../components/HistoryNote';
import { KpiRow } from '../../components/KpiRow';
import type { Snapshot } from '../../data/model';
import { freshness } from '../../components/freshness';
import { SparkAxis } from '../../components/SparkAxis';
import { countAlerts, countStates, firingAlerts } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectOperation = (s: Snapshot) => s.sources.operation;
const selectNow = (s: Snapshot) => s.now;

// The visual of a KPI card sits at the top of a band of one height, so the four cards line up.
function KpiVisual({ children }: { children: ReactNode }) {
  return <div className="h-14">{children}</div>;
}

function HostsKpi() {
  const hosts = useSnapshot(selectHosts);
  const counts = countStates(hosts);
  const parts: ProgressBarSegment[] = [
    { label: 'OK', value: counts.ok, intent: 'success' },
    { label: 'Maint.', value: counts.maintenance, intent: 'brand' },
    { label: 'Error', value: counts.error, intent: 'danger' },
    { label: 'Unknown', value: counts.unknown, intent: 'neutral' },
  ];
  const segments = parts.filter((segment) => segment.value > 0);
  return (
    <KpiCard
      label="Hosts OK"
      icon={Server}
      value={`${counts.ok} / ${hosts.length}`}
      intent={counts.error > 0 ? 'danger' : 'neutral'}
      sub={`${hosts.length - counts.ok} need a look`}
      chart={
        <KpiVisual>
          <ProgressBar
            aria-label="Hosts by state"
            size="sm"
            max={hosts.length}
            legend
            segments={segments}
          />
        </KpiVisual>
      }
    />
  );
}

function AlertsKpi() {
  const alerts = useSnapshot(selectAlerts);
  const firing = firingAlerts(alerts);
  const by = (severity: string) => firing.filter((a) => a.severity === severity).length;
  const critical = by('critical');
  const segments: ProgressBarSegment[] = [
    { label: 'Critical', value: critical, intent: 'danger' },
    { label: 'Warning', value: by('warning'), intent: 'warning' },
    { label: 'Info', value: by('info'), intent: 'brand' },
  ];
  return (
    <KpiCard
      label="Firing alerts"
      icon={Bell}
      value={firing.length}
      intent={critical > 0 ? 'danger' : firing.length > 0 ? 'warning' : 'neutral'}
      sub={`${countAlerts(alerts, 'pending')} pending · ${countAlerts(alerts, 'silenced')} silenced`}
      chart={
        <KpiVisual>
          <ProgressBar
            aria-label="Firing alerts by severity"
            size="sm"
            max={Math.max(firing.length, 1)}
            legend
            segments={segments}
          />
        </KpiVisual>
      }
    />
  );
}

/**
 * A Prometheus series over the range of the page, as a tile reads it: the sparkline's points, and a
 * headline from a second query of the last 30 s, frozen where the first one ends (as `PowerChart`
 * does), so a paused tile shows one instant.
 */
function useTile(metric: RangeMetric, paused: boolean, scale: number) {
  const { range, rangeMs } = useTimeRange();
  const chart = useRangeQuery(metric, undefined, rangeMs, paused);
  const current = useRangeQuery(metric, undefined, CURRENT_RANGE_MS, paused, chart.end);
  const series = chart.series;
  const { points, data } = useMemo(() => {
    const kept = series?.points ?? [];
    return { points: kept, data: kept.map((p) => p.v * scale) };
  }, [series, scale]);
  const last = current.series?.points.at(-1)?.v;
  return {
    phrase: rangePhrase(range),
    points,
    data,
    pausedAt: paused ? chart.end : null,
    start: chart.start,
    since: chart.since,
    // The query that failed: the sparkline's, or the headline's.
    failed: chart.error !== null || current.error !== null,
    last: last === undefined ? undefined : last * scale,
  };
}

function TileSub({
  children,
  kpi,
  start,
  since,
}: {
  children: ReactNode;
  kpi?: KpiKey;
  start: number | null;
  since: number | null;
}) {
  return (
    <span className="flex items-center gap-2">
      {children}
      <HistoryNote start={start} since={since} />
      {kpi !== undefined && <ExpressionHelp kpi={kpi} />}
    </span>
  );
}

// The share of the CPUs or of the GPUs of Slurm that jobs hold: one tile, two metrics.
function AllocKpi({
  label,
  icon,
  metric,
  kpi,
  paused,
  sub,
}: {
  label: string;
  icon: ElementType;
  metric: 'cpuAllocRatio' | 'gpuAllocRatio';
  kpi: KpiKey;
  paused: boolean;
  sub: string;
}) {
  const tile = useTile(metric, paused, 100);
  return (
    <KpiCard
      label={label}
      icon={icon}
      value={
        tile.failed ? (
          'No data'
        ) : (
          <span className="inline-flex items-center gap-2">
            {tile.last === undefined ? '—' : `${tile.last.toFixed(1)} %`}
            <SimulatedBadge kpi={kpi} />
          </span>
        )
      }
      sub={
        <TileSub kpi={kpi} start={tile.start} since={tile.since}>
          {tile.failed ? 'The query failed' : sub}
        </TileSub>
      }
      chart={
        <KpiVisual>
          {tile.data.length > 0 && (
            <>
              <Sparkline
                data={tile.data}
                height={40}
                label={label}
                formatValue={(v) => `${v.toFixed(1)} %`}
                ariaLabel={`${label}, ${tile.phrase}`}
              />
              <SparkAxis points={tile.points} pausedAt={tile.pausedAt} />
            </>
          )}
        </KpiVisual>
      }
    />
  );
}

function CpuKpi({ paused }: { paused: boolean }) {
  const jobs = useSnapshot(selectJobs);
  return (
    <AllocKpi
      label="CPU allocated"
      icon={Cpu}
      metric="cpuAllocRatio"
      kpi="cpuAllocated"
      paused={paused}
      sub={`${jobs.running.length} running · ${jobs.pending.length} pending jobs`}
    />
  );
}

function GpuKpi({ paused }: { paused: boolean }) {
  return (
    <AllocKpi
      label="GPU allocated"
      icon={Gpu}
      metric="gpuAllocRatio"
      kpi="gpuAllocated"
      paused={paused}
      sub="of the Slurm GPUs"
    />
  );
}

function PowerKpi({ paused }: { paused: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const tile = useTile('clusterPowerW', paused, 1 / 1000);
  const operation = useSnapshot(selectOperation);
  const now = useSnapshot(selectNow);
  // Old Operation data is not the power state of the cluster: the map greys it, so does the KPI.
  const fresh = freshness(operation, now);
  const stale = fresh === 'stale';
  const none = fresh === 'none';
  const bmc = hosts.filter((h) => h.power === 'bmc').length;
  const off = hosts.filter((h) => h.power === 'off').length;
  return (
    <KpiCard
      label="Power state"
      icon={Power}
      value={
        none ? 'No data' : stale ? 'Stale' : `${hosts.filter((h) => h.power === 'on').length} on`
      }
      // No data reads gray like the UNKNOWN dot; amber is for a source that answered and went quiet.
      intent={!none && (stale || bmc > 0) ? 'warning' : 'neutral'}
      sub={
        <TileSub start={tile.start} since={tile.since}>
          {none
            ? 'Operation has not answered'
            : stale
              ? 'Operation data is stale'
              : tile.failed
                ? 'The power query failed'
                : `${off} off · ${bmc} BMC not answering`}
        </TileSub>
      }
      chart={
        <KpiVisual>
          {tile.data.length > 0 && (
            <>
              <Sparkline
                data={tile.data}
                height={40}
                label="Cluster power"
                formatValue={(v) => `${v.toFixed(1)} kW`}
                ariaLabel={`Cluster power, ${tile.phrase}`}
              />
              <SparkAxis points={tile.points} pausedAt={tile.pausedAt} />
            </>
          )}
        </KpiVisual>
      }
    />
  );
}

export function Kpis({ paused }: { paused: boolean }) {
  // The GPU tile is there while the headline answers with a point: a cluster with no GPU has no
  // series, and a new range does not change that question.
  const gpu = useRangeQuery('gpuAllocRatio', undefined, CURRENT_RANGE_MS, paused);
  const hasGpu = (gpu.series?.points.length ?? 0) > 0;
  return (
    <KpiRow count={hasGpu ? 5 : 4}>
      <HostsKpi />
      <AlertsKpi />
      <CpuKpi paused={paused} />
      {hasGpu && <GpuKpi paused={paused} />}
      <PowerKpi paused={paused} />
    </KpiRow>
  );
}
