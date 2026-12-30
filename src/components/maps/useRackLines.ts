// What the two views by rack read: the lines of the map with what each tile and line says.
import { useCallback, useMemo } from 'react';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { useConfig } from '../../config';
import type { Host, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';
import { unchanged } from '../../data/unchanged';
import type { Unit } from '../../data/units';
import { LAYER_STATES, mapGroups, unansweredState, type Layer, type StateKey } from '../mapLayers';
import { layerStates } from '../nodeMapStyle';
import type { Tone } from './TileFace';
import {
  sizeWords,
  stateWords,
  unitLook,
  unitWords,
  type StateWord,
  type UnitLook,
} from './unitLook';
import { zonesOf } from './zones';

interface Tile {
  name: string;
  kind: Unit['kind'];
  look: UnitLook['kind'];
  state: StateKey | null;
  out: number;
  /** All it says, then its size and its states apart. */
  words: string;
  size: string;
  said: StateWord[];
  /** Undefined where no host is picked from. */
  pressed: boolean | undefined;
}

export interface Line {
  key: string;
  label: string;
  nodes: number;
  out: number;
  counts: UnitLook['counts'];
  tiles: Tile[];
}

export type WholeTile = Tile & { state: StateKey };

/** The racks and the slices of a line that are in one state, or out as a whole. */
export const wholeTiles = (line: Line): WholeTile[] =>
  line.tiles.filter((tile): tile is WholeTile => tile.state !== null);

type Sized = Unit & { size: number };

function lineOf(
  { key, label, units }: { key: string; label: string; units: Sized[] },
  layer: Layer,
  snapshot: Snapshot,
  whole: number,
  picked?: ReadonlySet<string>
): Line {
  const line: Line = { key, label, nodes: 0, out: 0, counts: {}, tiles: [] };
  for (const unit of units) {
    const look = unitLook(unit, layer, snapshot, whole);
    line.nodes += unit.hosts.length;
    line.out += look.out;
    for (const [state, count] of Object.entries(look.counts) as [StateKey, number][]) {
      line.counts[state] = (line.counts[state] ?? 0) + count;
    }
    // What a click hands to a form: a form takes no host that Slurm does not know.
    const known = picked && unit.hosts.filter((h) => h.slurm !== null);
    line.tiles.push({
      name: unit.name,
      kind: unit.kind,
      look: look.kind,
      state: look.state,
      out: look.out,
      words: unitWords(unit.name, look, layer, unit.hosts.length),
      size: sizeWords(unit.name, look, layer, unit.hosts.length),
      said: stateWords(look, layer),
      pressed: known && known.length > 0 && known.every((h) => picked.has(h.name)),
    });
  }
  return line;
}

/** The lines of the islands, and of the groups without one, that are cut in racks and slices. */
export function useRackLines(
  layer: Layer,
  groups?: string[],
  picked?: ReadonlySet<string>
): Line[] {
  const whole = useConfig().operations.stormRackPercent;
  const select = useMemo(
    () =>
      unchanged((s) =>
        zonesOf(s.hosts, groups).zones.map((zone) => lineOf(zone, layer, s, whole, picked))
      ),
    [layer, groups, picked, whole]
  );
  return useSnapshot(select);
}

/** The ids of the groups that keep one mark a host: the same list while it is equal. */
export function useMarkGroups(groups?: string[]): string[] {
  const select = useMemo(() => unchanged((s) => zonesOf(s.hosts, groups).marks), [groups]);
  return useSnapshot(select);
}

/** A line per group that keeps marks, counted as a whole: it has no tile. */
export function useMarkLines(layer: Layer, groups?: string[]): Line[] {
  const whole = useConfig().operations.stormRackPercent;
  const marks = useMarkGroups(groups);
  const select = useMemo(
    () =>
      unchanged((s) =>
        mapGroups(s, marks).map(({ id, hosts }: { id: string; hosts: Host[] }): Line => {
          const units: Sized[] = [{ kind: 'slice', name: id, hosts, size: hosts.length }];
          return {
            ...lineOf({ key: `marks ${id}`, label: id, units }, layer, s, whole),
            tiles: [],
          };
        })
      ),
    [marks, layer, whole]
  );
  return useSnapshot(select);
}

/** Hands the rack or the slice of a name to `onUnit`, with its hosts of now. */
export function useUnitOpener(
  groups: string[] | undefined,
  onUnit: (unit: Unit) => void
): (name: string) => void {
  const source = useSource();
  return (name) => {
    const unit = zonesOf(source.getSnapshot().hosts, groups)
      .zones.flatMap((zone) => zone.units)
      .find((u) => u.name === name);
    if (unit !== undefined) onUnit(unit);
  };
}

/**
 * The looks of a layer's states in the reader's style, the color of a tile with enough nodes out,
 * and whether the layer still waits.
 */
export function useLayerMarks(layer: Layer) {
  const { style } = useNodeMapStyle();
  const states = useMemo(() => layerStates(style, layer), [style, layer]);
  const marks = useMemo(
    () => Object.fromEntries(states.map((s) => [s.id, s])) as Record<StateKey, (typeof states)[0]>,
    [states]
  );
  const selectWaiting = useCallback((s: Snapshot) => unansweredState(layer, s) !== null, [layer]);
  // Where the style has gray alone, the tile that stands out is a lighter gray.
  const some: Tone = LAYER_STATES[layer].every(({ id }) => marks[id].intent === 'neutral')
    ? 'somePale'
    : 'some';
  return { states, marks, some, waiting: useSnapshot(selectWaiting) };
}
