// What the cluster map shows: for each layer, the state of a host, the classes that draw it, the
// legend and the rows of the tooltip. Pure functions of a host and a snapshot.
//
// Colors are Cosmos tokens through Tailwind classes. Status is never color alone: maintenance and
// drained are hatched, a powered-off host is a ring, an error under maintenance is a red dot.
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

// The hatch is a stripe of the panel color over the fill: it follows the theme.
const HATCH =
  'bg-[repeating-linear-gradient(135deg,transparent_0_3px,color-mix(in_srgb,var(--color-bg-panel)_45%,transparent)_3px_5px)]';

const STATE_CLASS: Record<StateKey, string> = {
  ok: 'bg-success-500',
  error: 'bg-error-500',
  warning: 'bg-warning-500',
  maintenance: `bg-blue-500 ${HATCH}`,
  unknown: 'bg-gray-400 opacity-55',
  off: 'bg-transparent inset-ring-2 inset-ring-gray-500',
  idle: 'bg-success-500',
  mix: 'bg-sky-500',
  alloc: 'bg-indigo-500',
  drain: `bg-warning-500 ${HATCH}`,
  down: 'bg-error-500',
  none: 'bg-gray-200 dark:bg-gray-700',
};

const CELL = 'relative block size-3.5 rounded-[3px] transition-colors duration-[400ms]';
// An error under maintenance: the red dot in the middle of the hatched cell.
const HIDDEN_ERROR =
  'after:absolute after:inset-1 after:rounded-full after:bg-error-500 after:ring-[1.5px] after:ring-(--color-bg-panel)';

/** The legend swatch of an error under maintenance. */
export const HIDDEN_ERROR_SWATCH = `${CELL} ${STATE_CLASS.maintenance} ${HIDDEN_ERROR}`;

const LEGENDS: Record<Layer, [StateKey, string][]> = {
  fed: [
    ['ok', 'OK'],
    ['error', 'Error'],
    ['maintenance', 'Maintenance'],
    ['unknown', 'Unknown or old data'],
  ],
  sup: [
    ['ok', 'OK'],
    ['error', 'Error'],
    ['maintenance', 'Maintenance'],
    ['unknown', 'Never probed'],
  ],
  power: [
    ['ok', 'On'],
    ['off', 'Off'],
    ['error', 'BMC error'],
    ['unknown', 'Unknown or old data'],
  ],
  slurm: [
    ['idle', 'Idle'],
    ['mix', 'Mixed'],
    ['alloc', 'Allocated'],
    ['drain', 'Drained'],
    ['down', 'Down'],
    ['unknown', 'Unknown or old data'],
    ['none', 'Not a Slurm node'],
  ],
  alerts: [
    ['error', 'Critical'],
    ['warning', 'Warning'],
    ['none', 'No alert'],
  ],
};

/** States nobody has to look at: the group headers count only the others. */
export const QUIET: ReadonlySet<string> = new Set(['ok', 'idle', 'mix', 'alloc', 'none']);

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

/** The classes of a state: the legend swatches use them too. */
export function stateClass(key: string): string {
  return STATE_CLASS[key as StateKey];
}

/** The classes of the cell of a host: size, state color or pattern, and the hidden-error dot. */
export function cellClass(host: Host, layer: Layer, snapshot: Snapshot): string {
  const dot = layer === 'fed' && host.hiddenError ? ` ${HIDDEN_ERROR}` : '';
  return `${CELL} ${STATE_CLASS[cellState(host, layer, snapshot)]}${dot}`;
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
  return LEGENDS[layer].map(([key, label]) => ({ key, label, count: counts.get(key) ?? 0 }));
}

/** The states a layer can show, in legend order, whatever the snapshot. */
export function legendStates(layer: Layer): { key: string; label: string }[] {
  return LEGENDS[layer].map(([key, label]) => ({ key, label }));
}

/** The name of the state of a host on a layer, for the cell's accessible name. */
export function stateLabel(host: Host, layer: Layer, snapshot: Snapshot): string {
  const key = cellState(host, layer, snapshot);
  const label = LEGENDS[layer].find(([k]) => k === key)?.[1] ?? key;
  return layer === 'fed' && host.hiddenError ? `${label}, error under maintenance` : label;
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
