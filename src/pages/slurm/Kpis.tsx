import { Badge, KpiCard, KpiGrid } from '@sckyzo/cosmos-react';
import { Activity, CircleCheck, CircleX, Cpu, CirclePause, Gpu, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { Needs } from '../../app/notConnected';
import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { useSnapshot } from '../../data/source';
import { MetricKpi } from '../overview/MetricKpi';
import { useTile } from '../overview/useTile';
import { selectNodesState } from './selectors';
import { countSlurm } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobs = (s: Snapshot) => s.jobs;

function JobsKpi() {
  const jobs = useSnapshot(selectJobs);
  const requeued = jobs.pending.filter((j) => j.reason === 'Requeued').length;
  return (
    <KpiCard
      label="Jobs"
      icon={Activity}
      value={`${jobs.running.length} running`}
      sub={`${jobs.pending.length} pending, ${requeued} requeued`}
    />
  );
}

export function Kpis() {
  const hosts = useSnapshot(selectHosts);
  const { waiting, stale, notRead } = useSnapshot(selectNodesState);
  const cpu = useTile('cpuAllocated', false, 100);
  const gpu = useTile('gpuAllocated', false, 100);
  const counts = useMemo(() => countSlurm(hosts), [hosts]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const production = counts.idle + counts.mix + counts.alloc;
  // In the place of a count: no answer yet, or a summary too old to count from.
  const none = waiting !== null ? 'No data yet' : stale ? 'Stale' : null;
  const why =
    notRead ?? (waiting !== null ? noDataText(waiting) : stale ? 'Slurm data is stale' : null);
  return (
    <KpiGrid>
      <KpiCard
        label="In production"
        icon={CircleCheck}
        value={none ?? `${production} / ${total}`}
        sub={why ?? `${counts.idle} idle, ${counts.mix} mixed, ${counts.alloc} allocated`}
      />
      <KpiCard
        label="Out of production"
        icon={CirclePause}
        value={none ?? counts.drain + counts.down}
        intent={none === null && counts.down > 0 ? 'danger' : 'neutral'}
        delta={
          none === null ? (
            <span className="flex flex-wrap gap-1.5">
              <Badge intent="warning" size="sm" icon={TriangleAlert}>
                {counts.drain} drained
              </Badge>
              <Badge intent="danger" size="sm" icon={CircleX}>
                {counts.down} down
              </Badge>
            </span>
          ) : undefined
        }
        sub={none === null ? 'Drained and down nodes' : why}
      />
      <MetricKpi
        label="CPUs allocated"
        icon={Cpu}
        kpi="cpuAllocated"
        tile={cpu}
        unit="%"
        sub={none === null ? `of the CPUs of ${total} Slurm nodes` : 'of the Slurm CPUs'}
        spark={false}
      />
      {!gpu.absent && (
        <MetricKpi
          label="GPUs allocated"
          icon={Gpu}
          kpi="gpuAllocated"
          tile={gpu}
          unit="%"
          sub="of the Slurm GPUs"
          spark={false}
        />
      )}
      <Needs part="slurmrestd" instead={null}>
        <JobsKpi />
      </Needs>
    </KpiGrid>
  );
}
