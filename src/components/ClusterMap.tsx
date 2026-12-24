import {
  NodeGrid,
  toast,
  type NodeGridGroup,
  type NodeGridLabels,
  type NodeGridNode,
} from '@sckyzo/cosmos-react';
import { Fragment, memo, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useNodeMapStyle } from '../app/useNodeMapStyle';
import { useRole } from '../app/role';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { unchanged } from '../data/unchanged';
import {
  hostLook,
  hostRows,
  LAYER_LABELS,
  LAYER_MARKERS,
  mapGroups,
  unansweredState,
  type Layer,
} from './mapLayers';
import { layerStates } from './nodeMapStyle';

const wholeSnapshot = (s: Snapshot) => s;

const LABELS: Partial<NodeGridLabels> = {
  groupSize: (count) => `${count} ${count === 1 ? 'host' : 'hosts'}`,
  // "c017, Maintenance, error under maintenance": the marker, a heading in the legend and the
  // tooltip, goes on in lower case in the middle of a name.
  node: (name, status, marker) =>
    marker === undefined
      ? `${name}, ${status}`
      : `${name}, ${status}, ${marker.charAt(0).toLowerCase()}${marker.slice(1)}`,
};

interface ClusterMapProps {
  layer: Layer;
  /** Group ids to draw, in order. Default: every group of the cluster, the wide ones first. */
  groups?: string[];
  /** Replaces the default click (host page for an operator, a toast for a viewer). */
  onHostClick?: (name: string) => void;
}

// The grid draws a mark per host: it is drawn again only for a prop that changed, so ClusterMap
// keeps each of them as it was while the map looks the same.
const Grid = memo(NodeGrid);

// The tooltip under the host's state: what each source says, then where the host is. NodeGrid
// renders it for the node under the pointer or the focus only. It reads the snapshot itself: it
// says more than the marks, and changes when they do not.
function HostTip({ name }: { name: string }) {
  const snapshot = useSnapshot(wholeSnapshot);
  const { canRead } = useRole();
  const host = snapshot.hosts.find((h) => h.name === name);
  if (host === undefined) return null;
  return (
    <>
      <span className="mt-1 grid grid-cols-[auto_auto] gap-x-4">
        {hostRows(host, snapshot).map((r) => (
          <Fragment key={r.source}>
            <span>{r.source}</span>
            <span className="text-white">{r.text}</span>
          </Fragment>
        ))}
      </span>
      <span className="mt-1 block">
        {host.group}
        {host.rack !== null && `, rack ${host.rack}`}
      </span>
      <span className="block">
        {canRead ? 'Click to open.' : 'Host pages need the operator level.'}
      </span>
    </>
  );
}

export function ClusterMap({ layer, groups, onHostClick }: ClusterMapProps) {
  const { canRead } = useRole();
  const navigate = useNavigate();
  const { style } = useNodeMapStyle();

  // Only the groups drawn: NodeGrid counts the legend over the groups it is given, so the Slurm
  // page's legend counts the Slurm groups only.
  const selectLooks = useMemo(
    () =>
      unchanged((s) =>
        mapGroups(s, groups).map(({ id, hosts, wide }) => ({
          id,
          wide,
          nodes: hosts.map((h) => ({ id: h.name, ...hostLook(h, layer, s) })),
        }))
      ),
    [groups, layer]
  );
  const looks = useSnapshot(selectLooks);
  const drawn = useMemo(
    () =>
      looks.map(({ id, wide, nodes }): NodeGridGroup => ({
        id,
        label: id,
        wide,
        nodes: nodes.map((node) => ({ ...node, detail: <HostTip name={node.id} /> })),
      })),
    [looks]
  );
  const selectWaiting = useCallback((s: Snapshot) => unansweredState(layer, s), [layer]);
  const waiting = useSnapshot(selectWaiting);
  const states = useMemo(
    () =>
      layerStates(style, layer).map((state) =>
        state.id === waiting ? { ...state, label: 'No data yet' } : state
      ),
    [style, layer, waiting]
  );

  const onNodeSelect = useCallback(
    ({ id: name }: NodeGridNode) => {
      if (onHostClick) onHostClick(name);
      else if (canRead) void navigate(`/hosts/${name}`);
      else
        toast.warning('Operator level needed', {
          description:
            'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.',
        });
    },
    [onHostClick, canRead, navigate]
  );

  return (
    <Grid
      groups={drawn}
      states={states}
      markers={LAYER_MARKERS[layer]}
      legend
      showGroupCounts
      groupLayout="wrap"
      card={false}
      groupLabelCase="asWritten"
      showCounts={false}
      labels={LABELS}
      onNodeSelect={onNodeSelect}
      ariaLabel={`Cluster map, ${LAYER_LABELS[layer]} layer`}
    />
  );
}
