// How a tile of the map by rack looks on a layer, and what it says.
import { countText } from '../../data/clusterSize';
import type { Host, Snapshot } from '../../data/model';
import { isNodeDown, isWhole } from '../../data/units';
import {
  cellState,
  LAYER_STATES,
  OUT_STATES,
  STATE_STATUS,
  unansweredState,
  type Layer,
  type StateKey,
} from '../mapLayers';

export interface UnitLook {
  /** `whole`: the rack is in one state. `some`: enough of it is out to show. */
  kind: 'whole' | 'some' | 'fine' | 'waiting';
  /** The state of a whole tile, null otherwise. */
  state: StateKey | null;
  out: number;
  counts: Partial<Record<StateKey, number>>;
}

// A tile is amber from this share of its hosts out, and this many of them. Below, a large cluster
// would be amber all over: one node out in a rack is an ordinary day.
export const SOME_PERCENT = 10;
const SOME_MIN = 2;

// Between two states that tie, the worse.
const WORSE = { OK: 0, UNKNOWN: 1, INFO: 2, WARN: 3, CRIT: 4 } as const;

/** The mark of what waits for its layer's first answer: it has no state to show. */
export const WAITING = { intent: 'neutral', fill: 'solid', shape: 'circle' } as const;

/** The state of a host as the maps by rack and their panel count it. */
export function stateOn(host: Host, layer: Layer, snapshot: Snapshot): StateKey {
  const state = cellState(host, layer, snapshot);
  // A node that Slurm drains and hears nothing from is down, whatever it is called.
  return layer === 'slurm' && state === 'drain' && isNodeDown(host) ? 'down' : state;
}

/** The look of a rack or a slice of `size` hosts; `whole` is the percentage that makes it one. */
export function unitLook(
  unit: { hosts: readonly Host[]; size: number },
  layer: Layer,
  snapshot: Snapshot,
  whole: number
): UnitLook {
  const counts: UnitLook['counts'] = {};
  if (unansweredState(layer, snapshot) !== null) {
    return { kind: 'waiting', state: null, out: 0, counts };
  }
  for (const host of unit.hosts) {
    const state = stateOn(host, layer, snapshot);
    counts[state] = (counts[state] ?? 0) + 1;
  }
  const countOf = (state: StateKey) => counts[state] ?? 0;
  const out = OUT_STATES[layer].reduce((n, state) => n + countOf(state), 0);
  const mostOf = (states: readonly StateKey[]) =>
    [...states].sort(
      (a, b) => countOf(b) - countOf(a) || WORSE[STATE_STATUS[b]] - WORSE[STATE_STATUS[a]]
    )[0];

  // One state that is the rack by itself, or else the states out that are it together.
  const alone = LAYER_STATES[layer]
    .map((s) => s.id)
    .filter((s) => STATE_STATUS[s] !== 'OK' && isWhole(countOf(s), unit.size, whole));
  const state =
    mostOf(alone) ?? (isWhole(out, unit.size, whole) ? mostOf(OUT_STATES[layer]) : undefined);
  if (state !== undefined) return { kind: 'whole', state, out, counts };

  const some = out >= SOME_MIN && out * 100 >= SOME_PERCENT * unit.size;
  return { kind: some ? 'some' : 'fine', state: null, out, counts };
}

export const ALL_WELL: Record<Layer, string> = {
  fed: 'all OK',
  sup: 'all OK',
  power: 'all on',
  slurm: 'none out',
  alerts: 'no alert',
};

// "Drained" reads "drained" after a number; "BMC error" stays as it is.
export const inSentence = (label: string) =>
  label.replace(/^[A-Z](?=[a-z])/, (first) => first.toLowerCase());

/** A state and its count in words. */
export interface StateWord {
  state: StateKey;
  text: string;
}

/** The states of a look that are worth a word, apart, in legend order: "32 error". */
export function stateWords(look: Pick<UnitLook, 'counts'>, layer: Layer): StateWord[] {
  return LAYER_STATES[layer].flatMap(({ id, label }) => {
    const count = look.counts[id] ?? 0;
    return count > 0 && STATE_STATUS[id] !== 'OK'
      ? [{ state: id, text: `${countText(count)} ${inSentence(label)}` }]
      : [];
  });
}

/**
 * "r202, 32 nodes", and "3 out" where several states add up to the nodes out, a number that the
 * words of the states do not have. A tile may show it, but a whole one shows a mark.
 */
export function sizeWords(name: string, look: UnitLook, layer: Layer, nodes: number): string {
  const size = `${name}, ${countText(nodes)} ${nodes === 1 ? 'node' : 'nodes'}`;
  const several = OUT_STATES[layer].filter((state) => look.counts[state]).length > 1;
  return several ? `${size}, ${countText(look.out)} out` : size;
}

/** All a tile says, for its accessible name: "r202, 32 nodes, 32 error". */
export function unitWords(name: string, look: UnitLook, layer: Layer, nodes: number): string {
  const said = stateWords(look, layer)
    .map((word) => word.text)
    .join(', ');
  const states = look.kind === 'waiting' ? 'no data yet' : said || ALL_WELL[layer];
  return `${sizeWords(name, look, layer, nodes)}, ${states}`;
}
