import {
  NodeGrid,
  toast,
  type NodeGridGroup,
  type NodeGridLabels,
  type NodeGridNode,
} from '@sckyzo/cosmos-react';
import { Fragment, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useNodeMapStyle } from '../app/useNodeMapStyle';
import { useRole } from '../app/role';
import type { Host, Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import {
  hostLook,
  hostRows,
  LAYER_LABELS,
  LAYER_MARKERS,
  mapGroups,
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

// The tooltip under the host's state: what each source says, then where the host is. NodeGrid
// renders it for the node under the pointer or the focus only.
function HostTip({ host, snapshot }: { host: Host; snapshot: Snapshot }) {
  const { canAct } = useRole();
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
        {host.group}, rack {host.rack}
      </span>
      <span className="block">
        {canAct ? 'Click to open.' : 'Host pages need the operator level.'}
      </span>
    </>
  );
}

export function ClusterMap({ layer, groups, onHostClick }: ClusterMapProps) {
  const snapshot = useSnapshot(wholeSnapshot);
  const { canAct } = useRole();
  const navigate = useNavigate();
  const { style } = useNodeMapStyle();

  // Only the groups drawn: NodeGrid counts the legend over the groups it is given, so the Slurm
  // page's legend counts the Slurm groups only.
  const drawn = useMemo(
    (): NodeGridGroup[] =>
      mapGroups(snapshot, groups).map(({ id, hosts, wide }) => ({
        id,
        label: id,
        wide,
        nodes: hosts.map((h): NodeGridNode => ({
          id: h.name,
          ...hostLook(h, layer, snapshot),
          detail: <HostTip host={h} snapshot={snapshot} />,
        })),
      })),
    [snapshot, groups, layer]
  );

  function onNodeSelect({ id: name }: NodeGridNode) {
    if (onHostClick) onHostClick(name);
    else if (canAct) void navigate(`/hosts/${name}`);
    else
      toast.warning('Operator level needed', {
        description:
          'Viewers see the overview and the map. Host pages need the operator level, as in the BlueBanquise packs.',
      });
  }

  return (
    <NodeGrid
      groups={drawn}
      states={layerStates(style, layer)}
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
