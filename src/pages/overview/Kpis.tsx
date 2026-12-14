import { KpiCard, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { Bell, Cpu, Gpu, Power, Server } from 'lucide-react';
import { useMemo, type ElementType, type ReactNode } from 'react';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import type { KpiKey } from '../../config';
import { KPI_METRIC } from '../../data/kpiMetric';
import { CURRENT_RANGE_MS, useRangeQuery } from '../../data/useRangeQuery';
import { useSnapshot } from '../../data/source';
import { ExpressionNote } from '../../components/ExpressionNote';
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

// The visual of a KPI card sits at the top of a band of one height, so the cards line up. The
// band is the 40 px sparkline and a 20 px line for its axis. A note has that line to itself, in the
// middle, over the free space between the two ends of the axis.
function KpiVisual({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="relative h-16">
      {children}
      {note !== undefined && (
        <div className="absolute inset-x-0 bottom-0 flex h-5 items-center justify-center">
          {note}
        </div>
      )}
    </div>
  );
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

type Tile = ReturnType<typeof useTile>;

/**
 * A Prometheus series over the range of the page, as a tile reads it: the sparkline's points, and a
 * headline from a second query of the last 30 s, frozen where the first one ends (as `PowerChart`
 * does), so a paused tile shows one instant.
 */
function useTile(kpi: KpiKey, paused: boolean, scale: number) {
  const metric = KPI_METRIC[kpi];
  const { range, rangeMs } = useTimeRange();
  const chart = useRangeQuery(metric, undefined, rangeMs, paused);
  const current = useRangeQuery(metric, undefined, CURRENT_RANGE_MS, paused, chart.end);
  const series = chart.series;
  const { points, data } = useMemo(() => {
    const kept = series?.points ?? [];
    return { points: kept, data: kept.map((p) => p.v * scale) };
  }, [series, scale]);
  const last = current.series?.points.at(-1)?.v;
  const failed = chart.error !== null || current.error !== null;
  return {
    phrase: rangePhrase(range),
    points,
    data,
    pausedAt: paused ? chart.end : null,
    start: chart.start,
    since: chart.since,
    // The query that failed: the sparkline's, or the headline's.
    failed,
    // Neither the sparkline nor the headline has answered yet.
    pending: chart.series === null && current.series === null && !failed,
    // The headline answered, and there is no point: the series does not exist (no GPU).
    absent: current.series !== null && current.series.points.length === 0,
    last: last === undefined ? undefined : last * scale,
  };
}

// The sparkline of a tile with its time axis, and under them the help of its expression, which
// holds the badge when the demo does not run that expression. Nothing but the note while the
// series has no point (loading, failed).
function TileVisual({
  tile,
  kpi,
  label,
  unit,
  ariaLabel,
}: {
  tile: Tile;
  kpi: KpiKey;
  label: string;
  unit: string;
  ariaLabel: string;
}) {
  return (
    <KpiVisual note={<ExpressionNote kpi={kpi} start={tile.start} since={tile.since} />}>
      {tile.data.length > 0 && (
        <>
          <Sparkline
            data={tile.data}
            height={40}
            label={label}
            formatValue={(v) => `${v.toFixed(1)} ${unit}`}
            ariaLabel={ariaLabel}
          />
          <SparkAxis points={tile.points} pausedAt={tile.pausedAt} />
        </>
      )}
    </KpiVisual>
  );
}

// The share of the CPUs or of the GPUs of Slurm that jobs hold: one tile, two metrics.
function AllocKpi({
  label,
  icon,
  kpi,
  tile,
  sub,
}: {
  label: string;
  icon: ElementType;
  kpi: KpiKey;
  tile: Tile;
  sub: string;
}) {
  return (
    <KpiCard
      label={label}
      icon={icon}
      loading={tile.pending}
      value={tile.failed ? 'No data' : tile.last === undefined ? '—' : `${tile.last.toFixed(1)} %`}
      sub={tile.failed ? 'The query failed' : sub}
      chart={
        <TileVisual
          tile={tile}
          kpi={kpi}
          label={label}
          unit="%"
          ariaLabel={`${label}, ${tile.phrase}`}
        />
      }
    />
  );
}

function CpuKpi({ paused }: { paused: boolean }) {
  const jobs = useSnapshot(selectJobs);
  const tile = useTile('cpuAllocated', paused, 100);
  return (
    <AllocKpi
      label="CPU allocated"
      icon={Cpu}
      kpi="cpuAllocated"
      tile={tile}
      sub={`${jobs.running.length} running · ${jobs.pending.length} pending jobs`}
    />
  );
}

function PowerKpi({ paused }: { paused: boolean }) {
  const hosts = useSnapshot(selectHosts);
  const tile = useTile('clusterPower', paused, 1 / 1000);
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
      loading={tile.pending}
      value={
        none ? 'No data' : stale ? 'Stale' : `${hosts.filter((h) => h.power === 'on').length} on`
      }
      // No data reads gray like the UNKNOWN dot; amber is for a source that answered and went quiet.
      intent={!none && (stale || bmc > 0) ? 'warning' : 'neutral'}
      sub={
        none
          ? 'Operation has not answered'
          : stale
            ? 'Operation data is stale'
            : tile.failed
              ? 'The power query failed'
              : `${off} off · ${bmc} BMC not answering`
      }
      chart={
        <TileVisual
          tile={tile}
          kpi="clusterPower"
          label="Cluster power"
          unit="kW"
          ariaLabel={`Cluster power, ${tile.phrase}`}
        />
      }
    />
  );
}

export function Kpis({ paused }: { paused: boolean }) {
  // Hidden once the headline of the GPU tile has answered with no point: a cluster with no GPU
  // has no series. Shown while that first answer is pending and after a failure, so the row does
  // not shift on load, and a range change does not touch it: the headline's question is the same.
  const gpu = useTile('gpuAllocated', paused, 100);
  return (
    <KpiRow count={gpu.absent ? 4 : 5}>
      <HostsKpi />
      <AlertsKpi />
      <CpuKpi paused={paused} />
      {!gpu.absent && (
        <AllocKpi
          label="GPU allocated"
          icon={Gpu}
          kpi="gpuAllocated"
          tile={gpu}
          sub="of the Slurm GPUs"
        />
      )}
      <PowerKpi paused={paused} />
    </KpiRow>
  );
}
