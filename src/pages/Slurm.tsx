import { PageHeader } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useState } from 'react';
import { Needs } from '../app/Needs';
import { useRole } from '../app/role';
import { every } from '../components/freshness';
import { MapModes } from '../components/maps/MapModes';
import { MapView } from '../components/maps/MapView';
import { useClickAdds, useMapMode, useModeSub } from '../components/maps/useMapMode';
import { NoDataYet } from '../components/NoDataYet';
import { Panel } from '../components/Panel';
import { RefreshError } from '../components/RefreshError';
import type { Snapshot } from '../data/model';
import { HOST_LIST, SLURMRESTD } from '../data/noData';
import { readRefreshError } from '../data/refreshError';
import { DrainForm } from './slurm/DrainForm';
import { Jobs } from './slurm/Jobs';
import { Kpis } from './slurm/Kpis';
import { namesOf, toggleNode, toggleNodes } from './slurm/nodeForm';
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
  const toggleAll = useCallback(
    (names: string[]) => setNodes((now) => toggleNodes(now, names)),
    []
  );
  const picked = useMemo(() => namesOf(nodes), [nodes]);
  const { modes, mode, setMode } = useMapMode('slurm');
  const sub = useModeSub(mode, canAct);
  const clickAdds = useClickAdds(mode);
  // No action at all while there is no map, or with a single view: an empty one would still take
  // its gap in the header.
  const views =
    waiting === null && modes.length > 1 ? (
      <MapModes modes={modes} value={mode} onChange={setMode} />
    ) : undefined;
  const map =
    waiting !== null ? (
      <NoDataYet waiting={waiting} />
    ) : (
      <MapView
        mode={mode}
        layer="slurm"
        groups={groups}
        picked={canAct ? picked : undefined}
        onHostClick={canAct ? toggle : undefined}
        onNodes={canAct ? toggleAll : undefined}
      />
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
              sub={sub ?? 'Slurm nodes, by Slurm state. Click a node to add it to the form.'}
              action={views}
              wrap
              fill
            >
              {map}
            </Panel>
          </div>
          <DrainForm nodes={nodes} onNodes={setNodes} clickAdds={clickAdds} />
        </div>
      ) : (
        <Panel title="Node map" sub={sub ?? 'Slurm nodes, by Slurm state.'} action={views} wrap>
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
