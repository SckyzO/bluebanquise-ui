import { KpiCard, KpiGrid, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { Bell, Cpu, Gpu, Power, Server } from 'lucide-react';
import { memo, type ElementType, type ReactNode } from 'react';
import type { KpiKey } from '../../config';
import { noDataText, refusalText, type Unanswered } from '../../data/noData';
import { hasOperation, waitingForPacks } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import { ExpressionNote } from '../../components/ExpressionNote';
import { RefreshError } from '../../components/RefreshError';
import type { Snapshot } from '../../data/model';
import { freshness } from '../../components/freshness';
import { SparkAxis } from '../../components/SparkAxis';
import { useTile, type Tile } from './useTile';
import { countAlerts, countStates, firingAlerts } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectReads = (s: Snapshot) => s.reads;
const selectSources = (s: Snapshot) => s.sources;
const selectOperation = (s: Snapshot) => s.sources.operation;
const selectNow = (s: Snapshot) => s.now;

// The visual of a KPI card sits at the top of a band of one height, so the cards line up. The
// band is the 40 px sparkline and a 20 px line for its axis.
function KpiVisual({ children }: { children: ReactNode }) {
  return <div className="h-16">{children}</div>;
}

/** The host list, which every count of hosts needs, while it has not answered. */
function waitingForHosts(reads: Snapshot['reads']): Unanswered | null {
  return reads.inventory.asOf === null ? { read: reads.inventory, source: 'the host list' } : null;
}

function HostsKpi() {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const sources = useSnapshot(selectSources);
  const packs = waitingForPacks({ sources, reads });
  // With no pack, nothing will ever say that a host is OK.
  if (packs === 'noPack') return null;
  const waiting = waitingForHosts(reads) ?? packs;
  if (waiting !== null) {
    return <KpiCard label="Hosts OK" icon={Server} value="No data yet" sub={noDataText(waiting)} />;
  }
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
  const reads = useSnapshot(selectReads);
  if (reads.alerts.asOf === null) {
    return (
      <KpiCard
        label="Firing alerts"
        icon={Bell}
        value="No data"
        sub={noDataText({ read: reads.alerts, source: 'Alertmanager' })}
      />
    );
  }
  const firing = firingAlerts(alerts);
  const by = (severity: string) => firing.filter((a) => a.severity === severity).length;
  const critical = by('critical');
  const segments: ProgressBarSegment[] = [
    { label: 'Critical', value: critical, intent: 'danger' },
    { label: 'Warning', value: by('warning'), intent: 'warning' },
    { label: 'Info', value: by('info'), intent: 'brand' },
  ];
  const silenced = `${countAlerts(alerts, 'silenced')} silenced`;
  return (
    <KpiCard
      label="Firing alerts"
      icon={Bell}
      value={firing.length}
      intent={critical > 0 ? 'danger' : firing.length > 0 ? 'warning' : 'neutral'}
      // Prometheus gives the pending ones.
      sub={
        <>
          {reads.pending.asOf === null
            ? silenced
            : `${countAlerts(alerts, 'pending')} pending, ${silenced}`}
          <RefreshError error={readRefreshError(reads.alerts, 'Alertmanager')} />
        </>
      }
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

// The sparkline of a tile with its time axis. Nothing while the series has no point (loading, failed).
// The CPU and Power tiles follow the jobs or the clock, so they are drawn at every tick; a sparkline
// only with new points.
const TileVisual = memo(function TileVisual({
  data,
  points,
  pausedAt,
  label,
  unit,
  ariaLabel,
}: Pick<Tile, 'data' | 'points' | 'pausedAt'> & {
  label: string;
  unit: string;
  ariaLabel: string;
}) {
  return (
    <KpiVisual>
      {data.length > 0 && (
        <>
          <Sparkline
            data={data}
            height={40}
            label={label}
            formatValue={(v) => `${v.toFixed(1)} ${unit}`}
            ariaLabel={ariaLabel}
          />
          <SparkAxis points={points} pausedAt={pausedAt} />
        </>
      )}
    </KpiVisual>
  );
});

/** What a tile says of a first question that failed: that it did, and the sentence of the tool. */
function Failure({ title, message }: { title: string; message: string }) {
  return (
    <>
      {title}
      <span className="line-clamp-4 text-xs wrap-anywhere" title={message}>
        {message}
      </span>
    </>
  );
}

// One metric of Prometheus: the newest value, and the sparkline of the range.
function MetricKpi({
  label,
  icon,
  kpi,
  tile,
  unit,
  sub,
}: {
  label: string;
  icon: ElementType;
  kpi: KpiKey;
  tile: Tile;
  unit: string;
  sub: string;
}) {
  return (
    <KpiCard
      label={label}
      labelTrailing={<ExpressionNote kpi={kpi} start={tile.start} since={tile.since} />}
      icon={icon}
      loading={tile.pending}
      value={
        tile.failure !== null
          ? 'No data'
          : tile.last === undefined
            ? '—'
            : `${tile.last.toFixed(1)} ${unit}`
      }
      sub={
        <>
          {tile.failure !== null ? (
            <Failure title="The query failed" message={tile.failure} />
          ) : !tile.silent ? (
            sub
          ) : tile.pausedAt === null ? (
            'No sample now'
          ) : (
            'No sample'
          )}
          <RefreshError error={tile.refreshError} />
        </>
      }
      chart={
        <TileVisual
          data={tile.data}
          points={tile.points}
          pausedAt={tile.pausedAt}
          label={label}
          unit={unit}
          ariaLabel={`${label}, ${tile.phrase}`}
        />
      }
    />
  );
}

function CpuKpi({ paused }: { paused: boolean }) {
  const jobs = useSnapshot(selectJobs);
  const noJobs = useSnapshot(selectReads).jobs.asOf === null;
  const tile = useTile('cpuAllocated', paused, 100);
  return (
    <MetricKpi
      label="CPU allocated"
      icon={Cpu}
      kpi="cpuAllocated"
      tile={tile}
      unit="%"
      sub={
        noJobs
          ? 'of the Slurm CPUs'
          : `${jobs.running.length} running, ${jobs.pending.length} pending jobs`
      }
    />
  );
}

function PowerStateKpi({ tile }: { tile: Tile }) {
  const hosts = useSnapshot(selectHosts);
  const operation = useSnapshot(selectOperation);
  const now = useSnapshot(selectNow);
  // Old Operation data is not the power state of the cluster: the map greys it, so does the KPI.
  const fresh = freshness(operation, now);
  const stale = fresh === 'stale';
  // With no host list there is no host to count, whatever Operation says.
  const waiting = waitingForHosts(useSnapshot(selectReads));
  const none = fresh === 'none' || waiting !== null;
  const bmc = hosts.filter((h) => h.power === 'bmc').length;
  const off = hosts.filter((h) => h.power === 'off').length;
  return (
    <KpiCard
      label="Power state"
      labelTrailing={<ExpressionNote kpi="clusterPower" start={tile.start} since={tile.since} />}
      icon={Power}
      loading={tile.pending}
      value={
        none ? 'No data' : stale ? 'Stale' : `${hosts.filter((h) => h.power === 'on').length} on`
      }
      // No data reads neutral, not amber; amber is for a source that answered and went quiet.
      intent={!none && (stale || bmc > 0) ? 'warning' : 'neutral'}
      sub={
        <>
          {fresh === 'none' ? (
            (refusalText(operation.failure, 'Operation') ?? 'Operation has not answered')
          ) : waiting !== null ? (
            noDataText(waiting)
          ) : stale ? (
            'Operation data is stale'
          ) : tile.failure !== null ? (
            <Failure title="The power query failed" message={tile.failure} />
          ) : (
            `${off} off, ${bmc} BMC not answering`
          )}
          <RefreshError error={tile.refreshError} />
        </>
      }
      chart={
        <TileVisual
          data={tile.data}
          points={tile.points}
          pausedAt={tile.pausedAt}
          label="Cluster power"
          unit="kW"
          ariaLabel={`Cluster power, ${tile.phrase}`}
        />
      }
    />
  );
}

export function Kpis({ paused, power }: { paused: boolean; power: Tile }) {
  // Hidden once neither the headline of the GPU tile nor its range has a point: a cluster with no
  // GPU has no series. Shown while the first answers are pending and after a failure, so the row
  // does not shift on load, and a range change does not touch it.
  const gpu = useTile('gpuAllocated', paused, 100);
  // Without the Operation pack there is no state to count: the tile gives the power alone.
  const powerState = useSnapshot(hasOperation);
  return (
    <KpiGrid>
      <HostsKpi />
      <AlertsKpi />
      <CpuKpi paused={paused} />
      {!gpu.absent && (
        <MetricKpi
          label="GPU allocated"
          icon={Gpu}
          kpi="gpuAllocated"
          tile={gpu}
          unit="%"
          sub="of the Slurm GPUs"
        />
      )}
      {powerState ? (
        <PowerStateKpi tile={power} />
      ) : (
        <MetricKpi
          label="Cluster power"
          icon={Power}
          kpi="clusterPower"
          tile={power}
          unit="kW"
          sub="sum of the BMC readings"
        />
      )}
    </KpiGrid>
  );
}
