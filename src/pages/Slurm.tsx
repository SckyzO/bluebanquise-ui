import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useState } from 'react';
import { Needs } from '../app/notConnected';
import { useRole } from '../app/role';
import { ClusterMap } from '../components/ClusterMap';
import { every } from '../components/freshness';
import { NoDataYet } from '../components/NoDataYet';
import { Panel } from '../components/Panel';
import { RefreshError } from '../components/RefreshError';
import type { Snapshot } from '../data/model';
import { HOST_LIST, SLURMRESTD } from '../data/noData';
import { readRefreshError } from '../data/refreshError';
import { DrainForm } from './slurm/DrainForm';
import { Jobs } from './slurm/Jobs';
import { Kpis } from './slurm/Kpis';
import { toggleNode } from './slurm/nodeForm';
import { OutOfProduction } from './slurm/OutOfProduction';
import { Partitions } from './slurm/Partitions';
import { SlurmActions } from './slurm/SlurmActions';
import { useSnapshot } from '../data/source';
import { selectNodesState, selectPartitionRows, selectSlurmGroups } from './slurm/selectors';

const selectReads = (s: Snapshot) => s.reads;

/** Each reason once why what the page shows may be old. A silence is left to the banner. */
function OldData() {
  const reads = useSnapshot(selectReads);
  const errors = new Set([
    readRefreshError(reads.inventory, HOST_LIST),
    ...[reads.slurmSummary, reads.slurmHosts, reads.slurmJobs].map((r) =>
      readRefreshError(r, 'Slurm')
    ),
    readRefreshError(reads.jobs, SLURMRESTD),
  ]);
  return [...errors].map((error) => <RefreshError key={error} error={error} />);
}

export function Slurm() {
  const groups = useSnapshot(selectSlurmGroups);
  const partitions = useSnapshot(selectPartitionRows);
  const { waiting, refresh } = useSnapshot(selectNodesState);
  const { canAct } = useRole();
  // The node set of the form: typed, or built by clicks on the map.
  const [nodes, setNodes] = useState('');
  const toggle = useCallback((name: string) => setNodes((now) => toggleNode(now, name)), []);
  const map =
    waiting !== null ? (
      <NoDataYet waiting={waiting} />
    ) : (
      <ClusterMap layer="slurm" groups={groups} onHostClick={canAct ? toggle : undefined} />
    );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Slurm"
        // Once nothing is waited for, the pack has answered, and given its period.
        description={
          waiting ??
          `${partitions.length} ${partitions.length === 1 ? 'partition' : 'partitions'}, read every ${every(refresh!)} by the Slurm pack`
        }
      />
      <OldData />
      <Kpis />
      <Partitions rows={partitions} waiting={waiting} />
      {canAct ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <Panel
              title="Node map"
              sub="Slurm nodes, by Slurm state. Click a node to add it to the form."
              fill
            >
              {map}
            </Panel>
          </div>
          <DrainForm nodes={nodes} onNodes={setNodes} />
        </div>
      ) : (
        <Panel title="Node map" sub="Slurm nodes, by Slurm state.">
          {map}
        </Panel>
      )}
      <OutOfProduction />
      <Needs part="slurmrestd" title="Jobs">
        <Jobs />
      </Needs>
      <SlurmActions />
    </div>
  );
}
