import { KpiCard, KpiGrid, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Bell, Cpu, Gpu, Power, Server } from 'lucide-react';
import { useRole } from '../../app/role';
import { usePartState } from '../../app/site';
import { knownJobs } from '../../data/jobsOnHosts';
import { noDataText, SLURMRESTD, waitingForHosts } from '../../data/noData';
import { hasNoPack, hasOperation, SUMMARY_READS, waitingForStates } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { useSnapshot } from '../../data/source';
import { ExpressionNote } from '../../components/ExpressionNote';
import { RefreshError } from '../../components/RefreshError';
import type { Snapshot } from '../../data/model';
import { freshness } from '../../components/freshness';
import { Failure, KpiVisual, MetricKpi, TileVisual } from './MetricKpi';
import { useTile, type Tile } from './useTile';
import { countAlerts, countStates, firingAlerts } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectReads = (s: Snapshot) => s.reads;
const selectSources = (s: Snapshot) => s.sources;
const selectOperation = (s: Snapshot) => s.sources.operation;
const selectNow = (s: Snapshot) => s.now;

function HostsKpi() {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const sources = useSnapshot(selectSources);
  const waiting = waitingForStates({ sources, reads });
  // `Kpis` leaves this tile out of a site with no pack.
  if (waiting !== null && waiting !== 'noPack') {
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
      sub={
        <>
          {`${hosts.length - counts.ok} need a look`}
          {SUMMARY_READS.map(({ key, source }) => (
            <RefreshError key={key} error={readRefreshError(reads[key], source)} />
          ))}
        </>
      }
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

function CpuKpi({ paused }: { paused: boolean }) {
  const jobs = useSnapshot(knownJobs);
  const read = useSnapshot(selectReads).jobs;
  const { canRead } = useRole();
  // Who never reads the jobs has no word of them: there is no answer to wait for.
  const waits = usePartState('slurmrestd') === 'read' && canRead;
  const tile = useTile('cpuAllocated', paused, 100);
  return (
    <MetricKpi
      label="CPU allocated"
      icon={Cpu}
      kpi="cpuAllocated"
      tile={tile}
      unit="%"
      sub={
        jobs !== null ? (
          <>
            {`${jobs.running.length} running, ${jobs.pending.length} pending jobs`}
            <RefreshError error={readRefreshError(read, SLURMRESTD)} />
          </>
        ) : waits ? (
          noDataText({ read, source: SLURMRESTD })
        ) : (
          'of the Slurm CPUs'
        )
      }
    />
  );
}

function PowerStateKpi({ tile }: { tile: Tile }) {
  const hosts = useSnapshot(selectHosts);
  const operation = useSnapshot(selectOperation);
  const now = useSnapshot(selectNow);
  // Old Operation data is not the power state of the cluster: the map greys it, so does the KPI.
  // On the return to a hidden tab, as the hosts it counts.
  const fresh = freshness(operation, operation.judgedAt ?? now);
  const stale = fresh === 'stale';
  // With no host list there is no host to count, whatever Operation says.
  const reads = useSnapshot(selectReads);
  const waiting = waitingForHosts(reads);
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
            noDataText({ read: reads.operationSummary, source: 'Operation' })
          ) : waiting !== null ? (
            noDataText(waiting)
          ) : stale ? (
            'Operation data is stale'
          ) : tile.failure !== null ? (
            <Failure title="The power query failed" message={tile.failure} />
          ) : (
            `${off} off, ${bmc} BMC not answering`
          )}
          {/* The counts are Operation's and the curve Prometheus': each says when it is old. */}
          {!none && <RefreshError error={readRefreshError(reads.operationSummary, 'Operation')} />}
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
  // With no pack, nothing will ever say that a host is OK. Asked here: the grid keeps a cell for a
  // child that draws nothing.
  const noPack = useSnapshot(hasNoPack);
  return (
    <KpiGrid>
      {!noPack && <HostsKpi />}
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
