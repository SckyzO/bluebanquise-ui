import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useState } from 'react';
import { useRole } from '../app/role';
import { ClusterMap } from '../components/ClusterMap';
import { Panel } from '../components/Panel';
import { DrainForm } from './slurm/DrainForm';
import { Jobs } from './slurm/Jobs';
import { Kpis } from './slurm/Kpis';
import { toggleNode } from './slurm/nodeForm';
import { OutOfProduction } from './slurm/OutOfProduction';
import { Partitions } from './slurm/Partitions';
import { SlurmActions } from './slurm/SlurmActions';
import { useSnapshot } from '../data/source';
import { selectPartitionRows, selectSlurmGroups } from './slurm/selectors';

export function Slurm() {
  const groups = useSnapshot(selectSlurmGroups);
  const partitions = useSnapshot(selectPartitionRows);
  const { canAct } = useRole();
  // The node set of the form: typed, or built by clicks on the map.
  const [nodes, setNodes] = useState('');
  const toggle = useCallback((name: string) => setNodes((now) => toggleNode(now, name)), []);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Slurm"
        description={`${partitions.length} ${partitions.length === 1 ? 'partition' : 'partitions'}, read every 30 s by the Slurm pack`}
      />
      <Kpis />
      <Partitions rows={partitions} />
      {canAct ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <Panel
              title="Node map"
              sub="Slurm nodes, by Slurm state. Click a node to add it to the form."
              fill
            >
              <ClusterMap layer="slurm" groups={groups} onHostClick={toggle} />
            </Panel>
          </div>
          <DrainForm nodes={nodes} onNodes={setNodes} />
        </div>
      ) : (
        <Panel title="Node map" sub="Slurm nodes, by Slurm state.">
          <ClusterMap layer="slurm" groups={groups} />
        </Panel>
      )}
      <OutOfProduction />
      <Jobs />
      <SlurmActions />
    </div>
  );
}
