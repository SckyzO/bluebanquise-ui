// What the cluster map shows: the groups it draws and, for each layer, the state of a host, the
// states NodeGrid draws, the legend and the rows of the tooltip. Pure functions of the snapshot.
//
// Status is never color alone: maintenance and drained are hatched, a powered-off host, a host with
// no alert and an idle Slurm node are hollow, a mixed one is half filled, a host that is not a
// Slurm node is a small dashed outline, an error under maintenance is a red dot, a
// danger state (error, down, critical) is a diamond and an unknown one a circle, among squares.
import type {
  HealthStatus,
  NodeGridMarker,
  NodeGridNode,
  NodeGridState,
} from '@sckyzo/cosmos-react';
import type { Alert, Host, Snapshot } from '../data/model';

export type Layer = 'fed' | 'sup' | 'power' | 'slurm' | 'alerts';

export const LAYER_LABELS: Record<Layer, string> = {
  fed: 'Federated',
  sup: 'Supervision',
  power: 'Power',
  slurm: 'Slurm',
  alerts: 'Alerts',
};

type StateKey =
  | 'ok'
  | 'error'
  | 'warning'
  | 'maintenance'
  | 'unknown'
  | 'off'
  | 'idle'
  | 'mix'
  | 'alloc'
  | 'drain'
  | 'down'
  | 'none';

/**
 * The status each state counts under, the same on every layer. The OK states are the ones nobody
 * has to look at: NodeGrid leaves them out of the group lines.
 */
export const STATE_STATUS: Record<StateKey, HealthStatus> = {
  ok: 'OK',
  idle: 'OK',
  mix: 'OK',
  alloc: 'OK',
  none: 'OK',
  warning: 'WARN',
  drain: 'WARN',
  error: 'CRIT',
  down: 'CRIT',
  maintenance: 'INFO',
  // Powered off: not a fault, still worth a line.
  off: 'INFO',
  unknown: 'UNKNOWN',
};

type LayerState = NodeGridState & { id: StateKey };

const PACK_STATES = (unknown: string): LayerState[] => [
  { id: 'ok', label: 'OK', intent: 'success' },
  { id: 'error', label: 'Error', intent: 'danger', shape: 'diamond' },
  { id: 'maintenance', label: 'Maintenance', intent: 'info', fill: 'hatched' },
  { id: 'unknown', label: unknown, intent: 'neutral', shape: 'circle' },
];

/** The states each layer can show, in legend order, as NodeGrid draws them. */
export const LAYER_STATES: Record<Layer, readonly LayerState[]> = {
  fed: PACK_STATES('Unknown or old data'),
  sup: PACK_STATES('Never probed'),
  power: [
    { id: 'ok', label: 'On', intent: 'success' },
    { id: 'off', label: 'Off', intent: 'neutral', fill: 'hollow' },
    { id: 'error', label: 'BMC error', intent: 'danger', shape: 'diamond' },
    { id: 'unknown', label: 'Unknown or old data', intent: 'neutral', shape: 'circle' },
  ],
  slurm: [
    { id: 'idle', label: 'Idle', intent: 'success', fill: 'hollow' },
    { id: 'mix', label: 'Mixed', intent: 'teal', fill: 'half' },
    { id: 'alloc', label: 'Allocated', intent: 'violet' },
    { id: 'drain', label: 'Drained', intent: 'warning', fill: 'hatched' },
    { id: 'down', label: 'Down', intent: 'danger', shape: 'diamond' },
    { id: 'unknown', label: 'Unknown or old data', intent: 'neutral', shape: 'circle' },
    { id: 'none', label: 'Not a Slurm node', intent: 'neutral', fill: 'dashed' },
  ],
  alerts: [
    { id: 'error', label: 'Critical', intent: 'danger', shape: 'diamond' },
    { id: 'warning', label: 'Warning', intent: 'warning' },
    { id: 'none', label: 'No alert', intent: 'neutral', fill: 'hollow' },
  ],
};

// An error under maintenance: the maintenance would hide it, the dot keeps it in sight.
const HIDDEN_ERROR = {
  id: 'hidden-error',
  label: 'Error under maintenance',
  intent: 'danger',
} as const satisfies NodeGridMarker;

/** The markers each layer can show: the federated layer's error under maintenance. */
export const LAYER_MARKERS: Record<Layer, readonly NodeGridMarker[]> = {
  fed: [HIDDEN_ERROR],
  sup: [],
  power: [],
  slurm: [],
  alerts: [],
};

// Worst firing severity of each host, built once per alert list: 488 hosts must not each scan it.
const severities = new WeakMap<Alert[], Map<string, 'error' | 'warning'>>();

function alertState(host: string, alerts: Alert[]): StateKey {
  let byHost = severities.get(alerts);
  if (byHost === undefined) {
    byHost = new Map();
    for (const a of alerts) {
      if (a.state !== 'firing' || a.host === null) continue;
      if (a.severity === 'critical') byHost.set(a.host, 'error');
      else if (a.severity === 'warning' && byHost.get(a.host) !== 'error')
        byHost.set(a.host, 'warning');
    }
    severities.set(alerts, byHost);
  }
  return byHost.get(host) ?? 'none';
}

/** What a layer says about a host. */
export function cellState(host: Host, layer: Layer, snapshot: Snapshot): StateKey {
  switch (layer) {
    case 'fed':
      return host.fed;
    case 'sup':
      return host.packs.supervision ?? 'unknown';
    case 'power':
      // No data from Operation (host absent from the pack, data gone stale, power not read yet):
      // grey, not a power state to trust. The same as Supervision on its layer.
      if ((host.packs.operation ?? 'unknown') === 'unknown' || host.power === 'unknown') {
        return 'unknown';
      }
      return host.power === 'bmc' ? 'error' : host.power === 'off' ? 'off' : 'ok';
    case 'slurm':
      if (host.slurm === null) return 'none';
      // Slurm's read gone stale: grey, not a state to trust (as on the power layer).
      return (host.packs.slurm ?? 'unknown') === 'unknown' ? 'unknown' : host.slurm;
    case 'alerts':
      return alertState(host.name, snapshot.alerts);
  }
}

/**
 * How the map draws a host on a layer: its state, the status it counts under, and the dot of an
 * error under maintenance on the federated layer.
 */
export function hostLook(
  host: Host,
  layer: Layer,
  snapshot: Snapshot
): { state: StateKey; status: HealthStatus } & Pick<NodeGridNode, 'marker'> {
  const state = cellState(host, layer, snapshot);
  const status = STATE_STATUS[state];
  return layer === 'fed' && host.hiddenError
    ? { state, status, marker: HIDDEN_ERROR.id }
    : { state, status };
}

/** What the legend names, in its order, with how many of `hosts` are in each state. */
export function legend(
  layer: Layer,
  snapshot: Snapshot,
  hosts: Host[] = snapshot.hosts
): { key: string; label: string; count: number }[] {
  const counts = new Map<StateKey, number>();
  for (const host of hosts) {
    const key = cellState(host, layer, snapshot);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return LAYER_STATES[layer].map((s) => ({
    key: s.id,
    label: s.label,
    count: counts.get(s.id) ?? 0,
  }));
}

/** The states a layer can show, in legend order, whatever the snapshot. */
export function legendStates(layer: Layer): { key: string; label: string }[] {
  return LAYER_STATES[layer].map((s) => ({ key: s.id, label: s.label }));
}

// A group of more than 32 hosts would stand five rows tall or more in a share of a line: it takes
// a line of its own, across the whole width. The smaller ones share the lines under it.
const SHARED_MAX = 32;

/**
 * The groups the map draws, with their hosts: the ids given, in their order, or every group of the
 * cluster, the wide ones first.
 */
export function mapGroups(
  snapshot: Snapshot,
  ids?: string[]
): { id: string; hosts: Host[]; wide: boolean }[] {
  const byGroup = new Map<string, Host[]>();
  for (const h of snapshot.hosts) {
    const list = byGroup.get(h.group);
    if (list) list.push(h);
    else byGroup.set(h.group, [h]);
  }
  const groups = (ids ?? [...byGroup.keys()]).flatMap((id) => {
    const hosts = byGroup.get(id);
    return hosts ? [{ id, hosts, wide: hosts.length > SHARED_MAX }] : [];
  });
  return ids ? groups : groups.sort((a, b) => +b.wide - +a.wide);
}

const PACK_LABEL = { ok: 'OK', error: 'Error', maintenance: 'Maintenance', unknown: 'Unknown' };
export const POWER_LABEL = { on: 'On', off: 'Off', bmc: 'BMC error', unknown: 'Unknown' };
const SLURM_LABEL = {
  idle: 'Idle',
  mix: 'Mixed',
  alloc: 'Allocated',
  drain: 'Drained',
  down: 'Down',
};

/** The tooltip of a host: what each source says about it. */
export function hostRows(host: Host, snapshot: Snapshot): { source: string; text: string }[] {
  const supervision = PACK_LABEL[host.packs.supervision ?? 'unknown'];
  const firing = snapshot.alerts.filter((a) => a.state === 'firing' && a.host === host.name);
  const rows = [
    {
      source: 'Supervision',
      text: host.latched ? `${supervision}, error not acknowledged` : supervision,
    },
    {
      // The same verdict as the cell: no data is "Unknown or old data", not a power state.
      source: 'Operation',
      text:
        cellState(host, 'power', snapshot) === 'unknown'
          ? 'Unknown or old data'
          : POWER_LABEL[host.power],
    },
  ];
  if (host.slurm !== null) {
    rows.push({
      source: 'Slurm',
      text:
        cellState(host, 'slurm', snapshot) === 'unknown'
          ? 'Unknown or old data'
          : SLURM_LABEL[host.slurm],
    });
  }
  rows.push({
    source: 'Alerts',
    text: firing.length === 0 ? 'None' : firing.map((a) => a.name).join(', '),
  });
  return rows;
}
