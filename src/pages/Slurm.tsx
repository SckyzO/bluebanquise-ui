import { SegmentedControl } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Needs } from '../app/Needs';
import { useRole } from '../app/role';
import { useHasTool } from '../app/site';
import { every } from '../components/freshness';
import { HostTiles } from '../components/maps/HostTiles';
import { MapModes } from '../components/maps/MapModes';
import { MapView } from '../components/maps/MapView';
import { useClickAdds, useMapMode, useModeSub } from '../components/maps/useMapMode';
import { NoDataYet } from '../components/NoDataYet';
import { Panel } from '../components/Panel';
import { RefreshError } from '../components/RefreshError';
import { HOST_LIST, SLURMRESTD } from '../data/noData';
import { readRefreshError } from '../data/refreshError';
import { DrainForm } from './slurm/DrainForm';
import { Jobs } from './slurm/Jobs';
import { Kpis } from './slurm/Kpis';
import { namesOf, pickNodes, toggleNode, toggleNodes } from './slurm/nodeForm';
import { NODES_VIEWS, useNodesView } from './slurm/nodesLayout';
import { NodesTable } from './slurm/NodesTable';
import { OutOfProduction } from './slurm/OutOfProduction';
import { Partitions } from './slurm/Partitions';
import { SlurmActions } from './slurm/SlurmActions';
import { WhyWaiting } from './slurm/WhyWaiting';
import { selectReads, useSnapshot } from '../data/source';
import { useSizeClass } from '../data/useSizeClass';
import { selectNodesState, selectPartitionRows, selectSlurmGroups } from './slurm/selectors';
import { PageHead } from '../components/PageHead';
import { PageFrame } from '../components/PageFrame';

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
  const large = useSizeClass() === 'large';
  const hasJobs = useHasTool('slurmrestd');
  // The node set of the form: typed, built by clicks on the map, or picked by reason.
  const [nodes, setNodes] = useState('');
  const [reason, setReason] = useState('');
  const toggle = useCallback((name: string) => setNodes((now) => toggleNode(now, name)), []);
  const toggleAll = useCallback(
    (names: string[]) => setNodes((now) => toggleNodes(now, names)),
    []
  );
  const pick = useCallback((names: string[]) => setNodes((now) => pickNodes(now, names)), []);
  const picked = useMemo(() => namesOf(nodes), [nodes]);
  const { offered, view, setView } = useNodesView();
  const { modes, mode, setMode } = useMapMode('slurm', groups);
  const sub = useModeSub(mode, canAct);
  const clickAdds = useClickAdds(mode);
  // No switch while there is no map.
  const views =
    waiting === null ? <MapModes modes={modes} value={mode} onChange={setMode} /> : undefined;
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
  // Keyed, so that a cluster that crosses the size moves its cards, with the focus in the form.
  const partitionsCard = (
    <Partitions key="partitions" rows={partitions} waiting={waiting} large={large} />
  );
  const withForm = (panel: ReactNode, clickOn: string, adds: string) => (
    <div key="map" className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <div className="xl:col-span-2">{panel}</div>
      <DrainForm
        nodes={nodes}
        onNodes={setNodes}
        reason={reason}
        onReason={setReason}
        clickOn={clickOn}
        clickAdds={adds}
      />
    </div>
  );
  const mapAndForm = canAct ? (
    withForm(
      <Panel
        title="Node map"
        sub={sub ?? 'Slurm nodes, by Slurm state. Click a node to add it to the form.'}
        help={views}
        fill
      >
        {map}
      </Panel>,
      'the map',
      clickAdds
    )
  ) : (
    <Panel key="map" title="Node map" sub={sub ?? 'Slurm nodes, by Slurm state.'} help={views}>
      {map}
    </Panel>
  );
  const tiles =
    waiting !== null ? (
      <NoDataYet waiting={waiting} />
    ) : (
      <HostTiles
        layer="slurm"
        groups={groups}
        picked={picked}
        onHostClick={canAct ? toggle : undefined}
      />
    );
  const tilesAndForm = canAct ? (
    withForm(
      <Panel title="Nodes" sub="A click adds a node to the form." fill>
        {tiles}
      </Panel>,
      'a tile',
      'a node'
    )
  ) : (
    <Panel key="map" title="Nodes" sub="One tile per node, with why it is out or what it runs">
      {tiles}
    </Panel>
  );
  const out = <OutOfProduction key="out" picked={picked} onPick={canAct ? pick : undefined} />;
  const cards = {
    table: [<NodesTable key="table" />],
    tiles: [tilesAndForm],
    map: large ? [mapAndForm, out, partitionsCard] : [partitionsCard, mapAndForm, out],
  };
  return (
    <PageFrame>
      <PageHead
        title="Slurm"
        // Once nothing is waited for, the pack has answered, and given its period.
        description={
          waiting ??
          `${partitions.length} ${partitions.length === 1 ? 'partition' : 'partitions'}, read every ${every(refresh!)} by the Slurm pack`
        }
        settings={
          offered.length > 1 ? (
            <SegmentedControl
              aria-label="Nodes view"
              // Cosmos has it 30 or 38 px high: 36, as the buttons of a head.
              className="h-ctrl-36"
              options={NODES_VIEWS.filter(({ value }) => offered.includes(value))}
              value={view}
              onChange={setView}
            />
          ) : undefined
        }
      />
      <OldData />
      <Kpis />
      {cards[view]}
      {large && hasJobs && <WhyWaiting />}
      <Needs part="slurmrestd" title="Jobs">
        <Jobs />
      </Needs>
      <SlurmActions />
    </PageFrame>
  );
}
