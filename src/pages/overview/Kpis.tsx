import { KpiCard, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { Bell, Cpu, Power, Server } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useSnapshot } from '../../data/source';
import type { Snapshot } from '../../data/model';
import { freshness } from '../../components/freshness';
import { SparkAxis } from '../../components/SparkAxis';
import { countAlerts, countStates, firingAlerts, tail } from './stats';

const SPARK_POINTS = 90;

const selectHosts = (s: Snapshot) => s.hosts;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectCpu = (s: Snapshot) => s.metrics.cpuAllocRatio;
const selectPower = (s: Snapshot) => s.metrics.clusterPowerW;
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

function CpuKpi() {
  const ratio = useSnapshot(selectCpu);
  const jobs = useSnapshot(selectJobs);
  const data = useMemo(() => tail(ratio, SPARK_POINTS).map((v) => v * 100), [ratio]);
  const now = data.at(-1) ?? 0;
  return (
    <KpiCard
      label="CPU allocated"
      icon={Cpu}
      value={`${now.toFixed(1)} %`}
      sub={`${jobs.running.length} running · ${jobs.pending.length} pending jobs`}
      chart={
        <KpiVisual>
          <Sparkline
            data={data}
            height={40}
            label="CPU allocated"
            formatValue={(v) => `${v.toFixed(1)} %`}
            ariaLabel="CPU allocated, last 7 minutes"
          />
          <SparkAxis points={ratio.points.slice(-SPARK_POINTS)} />
        </KpiVisual>
      }
    />
  );
}

function PowerKpi() {
  const hosts = useSnapshot(selectHosts);
  const power = useSnapshot(selectPower);
  const data = useMemo(() => tail(power, SPARK_POINTS).map((v) => v / 1000), [power]);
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
        none
          ? 'Operation has not answered'
          : stale
            ? 'Operation data is stale'
            : `${off} off · ${bmc} BMC not answering`
      }
      chart={
        <KpiVisual>
          <Sparkline
            data={data}
            height={40}
            label="Cluster power"
            formatValue={(v) => `${v.toFixed(1)} kW`}
            ariaLabel="Cluster power, last 7 minutes"
          />
          <SparkAxis points={power.points.slice(-SPARK_POINTS)} />
        </KpiVisual>
      }
    />
  );
}

export function Kpis() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <HostsKpi />
      <AlertsKpi />
      <CpuKpi />
      <PowerKpi />
    </div>
  );
}
