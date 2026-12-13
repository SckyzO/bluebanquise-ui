import {
  NodeGrid,
  toast,
  type NodeGridGroup,
  type NodeGridLabels,
  type NodeGridNode,
} from '@sckyzo/cosmos-react';
import { Fragment, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { useRole } from '../app/role';
import type { Host, Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import {
  hostLook,
  hostRows,
  LAYER_LABELS,
  LAYER_MARKERS,
  LAYER_STATES,
  type Layer,
} from './mapLayers';

// The big groups come first: each takes a line of its own, and the small ones share the next.
const BIG_GROUPS = new Set(['fn_compute', 'fn_gpu']);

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
  /** Group ids to draw, in order. Default: every group of the cluster, the big ones first. */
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
        {host.group} · rack {host.rack}
        {canAct ? ' · click to open' : ' · host pages need the operator level'}
      </span>
    </>
  );
}

export function ClusterMap({ layer, groups, onHostClick }: ClusterMapProps) {
  const snapshot = useSnapshot(wholeSnapshot);
  const { canAct } = useRole();
  const navigate = useNavigate();

  // Only the groups drawn: NodeGrid counts the legend over the groups it is given, so the Slurm
  // page's legend counts the Slurm groups only.
  const drawn = useMemo((): NodeGridGroup[] => {
    const byGroup = new Map<string, Host[]>();
    for (const h of snapshot.hosts) {
      const list = byGroup.get(h.group);
      if (list) list.push(h);
      else byGroup.set(h.group, [h]);
    }
    const ids =
      groups ?? [...byGroup.keys()].sort((a, b) => +BIG_GROUPS.has(b) - +BIG_GROUPS.has(a));
    return ids.flatMap((id) => {
      const hosts = byGroup.get(id);
      if (!hosts) return [];
      const nodes = hosts.map((h): NodeGridNode => ({
        id: h.name,
        ...hostLook(h, layer, snapshot),
        detail: <HostTip host={h} snapshot={snapshot} />,
      }));
      return [{ id, label: id, nodes }];
    });
  }, [snapshot, groups, layer]);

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
      states={LAYER_STATES[layer]}
      markers={LAYER_MARKERS[layer]}
      legend
      showGroupCounts
      groupLayout="wrap"
      card={false}
      showCounts={false}
      labels={LABELS}
      onNodeSelect={onNodeSelect}
      ariaLabel={`Cluster map, ${LAYER_LABELS[layer]} layer`}
    />
  );
}
