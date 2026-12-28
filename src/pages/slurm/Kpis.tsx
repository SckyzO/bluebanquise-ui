import { Badge, KpiCard, KpiGrid } from '@sckyzo/cosmos-react';
import {
  Activity,
  CircleCheck,
  CircleX,
  Cpu,
  CirclePause,
  Gpu,
  Hourglass,
  TriangleAlert,
} from 'lucide-react';
import { useMemo } from 'react';
import { usePartState } from '../../app/site';
import { knownJobs } from '../../data/jobsOnHosts';
import type { Snapshot } from '../../data/model';
import { noDataText, SLURMRESTD } from '../../data/noData';
import { useSnapshot } from '../../data/source';
import { MetricKpi } from '../overview/MetricKpi';
import { useTile } from '../overview/useTile';
import { selectNodesState, STALE } from './selectors';
import { countSlurm } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobsRead = (s: Snapshot) => s.reads.jobs;

function JobsKpi() {
  const jobs = useSnapshot(knownJobs);
  const read = useSnapshot(selectJobsRead);
  if (usePartState('slurmrestd') !== 'read') {
    return <KpiCard label="Jobs" icon={Activity} value="Not configured" />;
  }
  if (jobs === null) {
    return (
      <KpiCard
        label="Jobs"
        icon={Activity}
        value="No data yet"
        sub={noDataText({ read, source: SLURMRESTD })}
      />
    );
  }
  return (
    <KpiCard
      label="Jobs"
      icon={Activity}
      value={`${jobs.running.length} running`}
      sub={`${jobs.pending.length} pending`}
    />
  );
}

export function Kpis() {
  const hosts = useSnapshot(selectHosts);
  const { waiting, stale, notRead } = useSnapshot(selectNodesState);
  const cpu = useTile('cpuAllocated', false, 100, false);
  const gpu = useTile('gpuAllocated', false, 100, false);
  const counts = useMemo(() => countSlurm(hosts), [hosts]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const production = counts.idle + counts.mix + counts.alloc;
  // In the place of a count: no answer yet, or a summary too old to count from.
  const none = waiting !== null ? 'No data yet' : stale ? 'Stale' : null;
  const why = waiting ?? notRead ?? (stale ? STALE : null);
  // Amber is for a source that answered and went quiet: no data yet reads neutral.
  const old = none === 'Stale';
  return (
    <KpiGrid>
      <KpiCard
        label="In production"
        icon={CircleCheck}
        value={none ?? `${production} / ${total}`}
        intent={old ? 'warning' : 'neutral'}
        sub={why ?? `${counts.idle} idle, ${counts.mix} mixed, ${counts.alloc} allocated`}
      />
      <KpiCard
        label="Out of production"
        icon={CirclePause}
        value={none ?? counts.drain + counts.down}
        intent={old ? 'warning' : none === null && counts.down > 0 ? 'danger' : 'neutral'}
        delta={
          none === null ? (
            <span className="flex flex-wrap gap-1.5">
              <Badge intent="warning" size="sm" icon={TriangleAlert}>
                {counts.drain} drained
              </Badge>
              <Badge intent="danger" size="sm" icon={CircleX}>
                {counts.down} down
              </Badge>
              {counts.resuming > 0 && (
                <Badge intent="neutral" size="sm" icon={Hourglass}>
                  {counts.resuming} resuming
                </Badge>
              )}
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
      />
      {!gpu.absent && (
        <MetricKpi
          label="GPUs allocated"
          icon={Gpu}
          kpi="gpuAllocated"
          tile={gpu}
          unit="%"
          sub="of the Slurm GPUs"
        />
      )}
      <JobsKpi />
    </KpiGrid>
  );
}
