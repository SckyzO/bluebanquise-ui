import { Badge, KpiCard } from '@sckyzo/cosmos-react';
import { Activity, CircleCheck, CircleX, Cpu, CirclePause, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { countSlurm } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectCpu = (s: Snapshot) => s.metrics.cpuAllocRatio;

export function Kpis() {
  const hosts = useSnapshot(selectHosts);
  const jobs = useSnapshot(selectJobs);
  const cpu = useSnapshot(selectCpu);
  const counts = useMemo(() => countSlurm(hosts), [hosts]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const production = counts.idle + counts.mix + counts.alloc;
  const requeued = jobs.pending.filter((j) => j.reason === 'Requeued').length;
  const ratio = cpu.points.at(-1)?.v ?? 0;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiCard
        label="In production"
        icon={CircleCheck}
        value={`${production} / ${total}`}
        sub={`${counts.idle} idle · ${counts.mix} mixed · ${counts.alloc} allocated`}
      />
      <KpiCard
        label="Out of production"
        icon={CirclePause}
        value={counts.drain + counts.down}
        intent={counts.down > 0 ? 'danger' : 'neutral'}
        delta={
          <span className="flex flex-wrap gap-1.5">
            <Badge intent="warning" size="sm" icon={TriangleAlert}>
              {counts.drain} drained
            </Badge>
            <Badge intent="danger" size="sm" icon={CircleX}>
              {counts.down} down
            </Badge>
          </span>
        }
        sub="Drained and down nodes"
      />
      <KpiCard
        label="CPUs allocated"
        icon={Cpu}
        value={`${(ratio * 100).toFixed(1)} %`}
        sub={`of the CPUs of ${total} Slurm nodes`}
      />
      <KpiCard
        label="Jobs"
        icon={Activity}
        value={`${jobs.running.length} running`}
        sub={`${jobs.pending.length} pending · ${requeued} requeued`}
      />
    </div>
  );
}
