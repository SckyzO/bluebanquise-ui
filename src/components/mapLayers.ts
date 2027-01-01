// What the cluster map shows: the groups it draws and, for each layer, the state of a host, the
// states NodeGrid draws, the legend and the rows of the tooltip. Pure functions of the snapshot.
//
// Status is never color alone: maintenance and drained are hatched, a powered-off host, a host with
// no alert and an idle Slurm node are hollow, a mixed one is half filled, a host that is not a
// Slurm node is a small dashed outline, an error under maintenance is a red dot, or
// a small outlined diamond outside the default style, a danger state (error, down, critical) is a
// diamond, an unknown one a circle and a resuming node a hollow circle, among squares.
import type { HealthStatus, NodeGridMarker, NodeGridNode } from '@sckyzo/cosmos-react';
import type { Alert, Host, SlurmState, Snapshot } from '../data/model';
import { hasOperation, hasSlurm, hasSupervision, isLeftOut } from '../data/packs';
import { NOT_RESPONDING, SLURM_LOOKS } from '../data/slurmLooks';

export type Layer = 'fed' | 'sup' | 'power' | 'slurm' | 'alerts';

export const LAYER_LABELS: Record<Layer, string> = {
  fed: 'Federated',
  sup: 'Supervision',
  power: 'Power',
  slurm: 'Slurm',
  alerts: 'Alerts',
};

/** An internal state id, the key of `STATE_STATUS`. */
export type StateKey =
  | 'ok'
  | 'error'
  | 'warning'
  | 'maintenance'
  | 'unknown'
  | 'off'
  | 'idle'
  | 'mix'
  | 'alloc'
  | 'resuming'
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
  // Powered off, or on its way back: not a fault, still worth a line.
  off: 'INFO',
  resuming: 'INFO',
  unknown: 'UNKNOWN',
};

type LayerState = { id: StateKey; label: string };

const PACK_STATES = (unknown: string): LayerState[] => [
  { id: 'ok', label: 'OK' },
  { id: 'error', label: 'Error' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'unknown', label: unknown },
];

/** The states each layer can show, in legend order, as NodeGrid draws them. */
export const LAYER_STATES: Record<Layer, readonly LayerState[]> = {
  fed: PACK_STATES('Unknown or old data'),
  sup: PACK_STATES('Never probed'),
  power: [
    { id: 'ok', label: 'On' },
    { id: 'off', label: 'Off' },
    { id: 'error', label: 'BMC error' },
    { id: 'unknown', label: 'Unknown or old data' },
  ],
  slurm: [
    { id: 'idle', label: 'Idle' },
    { id: 'mix', label: 'Mixed' },
    { id: 'alloc', label: 'Allocated' },
    { id: 'resuming', label: 'Resuming' },
    { id: 'drain', label: 'Drained' },
    { id: 'down', label: 'Down' },
    { id: 'unknown', label: 'Unknown or old data' },
    { id: 'none', label: 'Not a Slurm node' },
  ],
  alerts: [
    { id: 'error', label: 'Critical' },
    { id: 'warning', label: 'Warning' },
    { id: 'none', label: 'No alert' },
  ],
};

// An error under maintenance: the maintenance would hide it, the dot keeps it in sight. Its color
// here is the one of the default style: `markersOf` gives it that of each.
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

/** The states of a layer that take a host out, as a tile of the map by rack counts them. */
export const OUT_STATES: Record<Layer, readonly StateKey[]> = {
  fed: ['error'],
  sup: ['error'],
  power: ['off', 'error'],
  slurm: ['drain', 'down'],
  alerts: ['error', 'warning'],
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

/** A missing or stale read is not the same as a host outside Slurm. */
export function slurmCellState(host: Host): SlurmState | 'unknown' | 'none' {
  if (host.slurm === null) return 'none';
  return (host.packs.slurm ?? 'unknown') === 'unknown' ? 'unknown' : host.slurm;
}

/**
 * The same, as a cell of the map or of a table says it: before Slurm's first answer no host has a
 * state of Slurm, which says nothing of its nodes.
 */
export function shownSlurmState(host: Host, slurmRead: boolean) {
  return slurmRead ? slurmCellState(host) : 'unknown';
}

/**
 * No data from Operation (host absent from the pack, data gone stale, power not read yet) is
 * unknown: not a power state to trust.
 */
export function powerCellState(host: Host): Host['power'] {
  return (host.packs.operation ?? 'unknown') === 'unknown' ? 'unknown' : host.power;
}

/** The same, as a state of the power layer. */
export function powerLayerState(host: Host): StateKey {
  const power = powerCellState(host);
  return power === 'bmc' ? 'error' : power === 'on' ? 'ok' : power;
}

/**
 * The state a layer draws every host in while its source has never answered, when the legend's word
 * for it would state something: "Never probed", "No alert". Null otherwise.
 */
export function unansweredState(layer: Layer, { reads }: Snapshot): StateKey | null {
  if (layer === 'sup' && reads.supervisionSummary.asOf === null) return 'unknown';
  if (layer === 'alerts' && reads.alerts.asOf === null) return 'none';
  return null;
}

/** What a layer says about a host. */
export function cellState(host: Host, layer: Layer, snapshot: Snapshot): StateKey {
  switch (layer) {
    case 'fed':
      return host.fed;
    case 'sup':
      return host.packs.supervision ?? 'unknown';
    case 'power':
      return powerLayerState(host);
    case 'slurm':
      return shownSlurmState(host, snapshot.reads.slurmSummary.asOf !== null);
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

/** The words a state goes by on the map's legend. */
export function stateLabel(layer: Layer, id: StateKey): string {
  return LAYER_STATES[layer].find((s) => s.id === id)?.label ?? id;
}

/** The states a layer can show, in legend order, whatever the snapshot. */
export function legendStates(layer: Layer): { key: string; label: string }[] {
  return LAYER_STATES[layer].map((s) => ({ key: s.id, label: s.label }));
}

// A group of more than 32 hosts would stand five rows tall or more in a share of a line: it takes
// a line of its own, across the whole width. The smaller ones share the lines under it.
const SHARED_MAX = 32;

/**
 * The groups the map draws, with their hosts: those of the ids given, or every group of the cluster.
 * The wide ones first, then by name, a number in it as a number.
 */
export function mapGroups(
  snapshot: { hosts: readonly Host[] },
  ids?: string[]
): { id: string; hosts: Host[]; wide: boolean }[] {
  const byGroup = new Map<string, Host[]>();
  for (const h of snapshot.hosts) {
    const list = byGroup.get(h.group);
    if (list) list.push(h);
    else byGroup.set(h.group, [h]);
  }
  return (ids ?? [...byGroup.keys()])
    .flatMap((id) => {
      const hosts = byGroup.get(id);
      return hosts ? [{ id, hosts, wide: hosts.length > SHARED_MAX }] : [];
    })
    .sort((a, b) => +b.wide - +a.wide || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

const PACK_LABEL = { ok: 'OK', error: 'Error', maintenance: 'Maintenance', unknown: 'Unknown' };
export const POWER_LABEL = { on: 'On', off: 'Off', bmc: 'BMC error', unknown: 'Unknown' };

/** A few words of an answer, and the state they say. */
export interface TipWord {
  text: string;
  state: StateKey;
}

/** What one source says of a host: `state`, on `layer`, is the mark of the answer. */
export interface TipRow {
  source: string;
  layer: Layer;
  state: StateKey;
  /** In the order they read, a comma between two. */
  words: TipWord[];
}

const ALERT_STATE = { critical: 'error', warning: 'warning', info: 'none' } as const;

/** The tooltip of a host: what each source says about it, always in the same order. */
export function hostRows(host: Host, snapshot: Snapshot): TipRow[] {
  const { reads } = snapshot;
  const rows: TipRow[] = [];
  const add = (source: string, layer: Layer, text: string, state: StateKey, more: TipWord[] = []) =>
    rows.push({ source, layer, state, words: [{ text, state }, ...more] });
  // The host's state does without a pack that does not answer: its row must not contradict it, and
  // what the pack said last is no state to trust.
  const addSaid = (pack: 'operation' | 'slurm', source: string, layer: Layer, text: string) =>
    isLeftOut(pack, reads[`${pack}Summary`])
      ? add(source, layer, `${text}, last known`, 'unknown')
      : add(source, layer, text, cellState(host, layer, snapshot));
  // Before a source's first answer the tooltip says so: "Unknown", or no row, would state something.
  const addNothing = (source: string, layer: Layer) => add(source, layer, 'No data yet', 'unknown');
  // No data is "Unknown or old data", the same verdict as the cell, not a state of the pack.
  const isOld = (layer: Layer) => cellState(host, layer, snapshot) === 'unknown';
  const addOld = (source: string, layer: Layer) =>
    add(source, layer, 'Unknown or old data', 'unknown');

  if (hasSupervision(snapshot)) {
    if (reads.supervisionSummary.asOf === null) addNothing('Supervision', 'sup');
    else
      add(
        'Supervision',
        'sup',
        PACK_LABEL[host.packs.supervision ?? 'unknown'],
        cellState(host, 'sup', snapshot),
        host.latched ? [{ text: 'error not acknowledged', state: 'error' }] : []
      );
  }
  if (hasOperation(snapshot)) {
    if (reads.operationSummary.asOf === null) addNothing('Operation', 'power');
    else if (isOld('power')) addOld('Operation', 'power');
    else addSaid('operation', 'Operation', 'power', POWER_LABEL[host.power]);
  }
  if (hasSlurm(snapshot) && reads.slurmSummary.asOf === null) addNothing('Slurm', 'slurm');
  else if (host.slurm !== null) {
    const { label } = SLURM_LOOKS[host.slurm];
    if (isOld('slurm')) addOld('Slurm', 'slurm');
    else
      addSaid(
        'slurm',
        'Slurm',
        'slurm',
        host.notResponding ? `${label}, ${NOT_RESPONDING}` : label
      );
  }
  const firing = snapshot.alerts.filter((a) => a.state === 'firing' && a.host === host.name);
  if (reads.alerts.asOf === null) addNothing('Alerts', 'alerts');
  else if (firing.length === 0) add('Alerts', 'alerts', 'None', 'none');
  else
    rows.push({
      source: 'Alerts',
      layer: 'alerts',
      state: cellState(host, 'alerts', snapshot),
      words: firing.map((a) => ({ text: a.name, state: ALERT_STATE[a.severity] })),
    });
  return rows;
}
