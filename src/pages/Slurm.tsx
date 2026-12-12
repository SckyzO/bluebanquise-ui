import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useState } from 'react';
import { ClusterMap } from '../components/ClusterMap';
import { Panel } from '../components/Panel';
import type { Snapshot } from '../data/model';
import { DrainForm } from './slurm/DrainForm';
import { Jobs } from './slurm/Jobs';
import { Kpis } from './slurm/Kpis';
import { toggleNode } from './slurm/nodeForm';
import { OutOfProduction } from './slurm/OutOfProduction';
import { Partitions } from './slurm/Partitions';
import { SlurmActions } from './slurm/SlurmActions';
import { useSnapshot } from '../data/source';
import { slurmGroups } from './slurm/stats';

const wholeSnapshot = (s: Snapshot) => s;

export function Slurm() {
  const snapshot = useSnapshot(wholeSnapshot);
  const groups = useMemo(() => slurmGroups(snapshot), [snapshot]);
  // The node set of the form: typed, or built by clicks on the map.
  const [nodes, setNodes] = useState('');
  const toggle = useCallback((name: string) => setNodes((now) => toggleNode(now, name)), []);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Slurm"
        description="Partitions cpu and gpu, read every 30 s by the Slurm pack"
      />
      <Kpis />
      <div className="grid gap-6 lg:grid-cols-2">
        <Partitions />
        <DrainForm nodes={nodes} onNodes={setNodes} />
      </div>
      <Panel
        title="Node map"
        sub="Compute and GPU nodes, by Slurm state. Click a node to add it to the form above."
      >
        <ClusterMap layer="slurm" groups={groups} onHostClick={toggle} />
      </Panel>
      <OutOfProduction />
      <Jobs />
      <SlurmActions />
    </div>
  );
}
