import { Badge, KpiCard } from '@sckyzo/cosmos-react';
import { Activity, CircleCheck, CircleX, Cpu, CirclePause, Gpu, TriangleAlert } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { ExpressionHelp, SimulatedBadge } from '../../components/ExpressionNote';
import { KpiRow } from '../../components/KpiRow';
import type { KpiKey } from '../../config';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { countSlurm } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectJobs = (s: Snapshot) => s.jobs;
const selectCpu = (s: Snapshot) => s.metrics.cpuAllocRatio;
const selectGpu = (s: Snapshot) => s.metrics.gpuAllocRatio;

// A figure with its "Simulated" badge beside it.
function WithBadge({ kpi, children }: { kpi: KpiKey; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      {children}
      <SimulatedBadge kpi={kpi} />
    </span>
  );
}

// A sub line with the expression behind the figure after it.
function WithExpression({ kpi, children }: { kpi: KpiKey; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      {children}
      <ExpressionHelp kpi={kpi} />
    </span>
  );
}

export function Kpis() {
  const hosts = useSnapshot(selectHosts);
  const jobs = useSnapshot(selectJobs);
  const cpu = useSnapshot(selectCpu);
  const gpu = useSnapshot(selectGpu);
  const counts = useMemo(() => countSlurm(hosts), [hosts]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const production = counts.idle + counts.mix + counts.alloc;
  const requeued = jobs.pending.filter((j) => j.reason === 'Requeued').length;
  const ratio = cpu.points.at(-1)?.v ?? 0;
  // No series is a cluster with no GPU: a tile of 0 % would say the GPUs are idle.
  const gpuRatio = gpu.points.at(-1)?.v;
  return (
    <KpiRow count={gpuRatio === undefined ? 4 : 5}>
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
        value={<WithBadge kpi="cpuAllocated">{`${(ratio * 100).toFixed(1)} %`}</WithBadge>}
        sub={<WithExpression kpi="cpuAllocated">of the CPUs of {total} Slurm nodes</WithExpression>}
      />
      {gpuRatio !== undefined && (
        <KpiCard
          label="GPUs allocated"
          icon={Gpu}
          value={<WithBadge kpi="gpuAllocated">{`${(gpuRatio * 100).toFixed(1)} %`}</WithBadge>}
          sub={<WithExpression kpi="gpuAllocated">of the GPUs of the Slurm nodes</WithExpression>}
        />
      )}
      <KpiCard
        label="Jobs"
        icon={Activity}
        value={`${jobs.running.length} running`}
        sub={`${jobs.pending.length} pending · ${requeued} requeued`}
      />
    </KpiRow>
  );
}
