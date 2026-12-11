import { Badge, KpiCard, ProgressBar, type ProgressBarSegment } from '@sckyzo/cosmos-react';
import { Sparkline } from '@sckyzo/cosmos-charts';
import { Bell, Cpu, Info, Power, Server, TriangleAlert, CircleX } from 'lucide-react';
import { useMemo } from 'react';
import { useSnapshot } from '../../data/source';
import type { Snapshot } from '../../data/model';
import { countAlerts, countStates, firingAlerts, tail } from './stats';

const SPARK_POINTS = 90;

const selectHosts = (s: Snapshot) => s.hosts;
const selectAlerts = (s: Snapshot) => s.alerts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectCpu = (s: Snapshot) => s.metrics.cpuAllocRatio;
const selectOn = (s: Snapshot) => s.metrics.poweredOn;

function HostsKpi() {
  const hosts = useSnapshot(selectHosts);
  const counts = countStates(hosts);
  const parts: ProgressBarSegment[] = [
    { label: 'OK', value: counts.ok, intent: 'success' },
    { label: 'Maintenance', value: counts.maintenance, intent: 'brand' },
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
      chart={
        <ProgressBar
          aria-label="Hosts by state"
          size="sm"
          max={hosts.length}
          legend
          segments={segments}
        />
      }
    />
  );
}

function AlertsKpi() {
  const alerts = useSnapshot(selectAlerts);
  const firing = firingAlerts(alerts);
  const by = (severity: string) => firing.filter((a) => a.severity === severity).length;
  const critical = by('critical');
  return (
    <KpiCard
      label="Firing alerts"
      icon={Bell}
      value={firing.length}
      intent={critical > 0 ? 'danger' : firing.length > 0 ? 'warning' : 'neutral'}
      delta={
        <span className="flex flex-wrap gap-1.5">
          <Badge intent="danger" size="sm" icon={CircleX}>
            {critical} critical
          </Badge>
          <Badge intent="warning" size="sm" icon={TriangleAlert}>
            {by('warning')} warning
          </Badge>
          <Badge intent="info" size="sm" icon={Info}>
            {by('info')} info
          </Badge>
        </span>
      }
      sub={`${countAlerts(alerts, 'pending')} pending · ${countAlerts(alerts, 'silenced')} silenced`}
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
        <Sparkline
          data={data}
          min={0}
          max={100}
          height={40}
          label="CPU allocated"
          formatValue={(v) => `${v.toFixed(1)} %`}
          ariaLabel="CPU allocated, last 7 minutes"
        />
      }
    />
  );
}

function PowerKpi() {
  const hosts = useSnapshot(selectHosts);
  const on = useSnapshot(selectOn);
  const data = useMemo(() => tail(on, SPARK_POINTS), [on]);
  const bmc = hosts.filter((h) => h.power === 'bmc').length;
  const off = hosts.filter((h) => h.power === 'off').length;
  return (
    <KpiCard
      label="Power state"
      icon={Power}
      value={`${hosts.filter((h) => h.power === 'on').length} on`}
      intent={bmc > 0 ? 'warning' : 'neutral'}
      sub={`${off} off · ${bmc} BMC not answering`}
      chart={
        <Sparkline
          data={data}
          min={0}
          max={hosts.length}
          height={40}
          label="Hosts powered on"
          ariaLabel="Hosts powered on, last 7 minutes"
        />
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
