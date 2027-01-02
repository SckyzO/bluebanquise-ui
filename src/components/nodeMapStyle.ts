// The node map style: a preset and the states edited away from it. The presets hold the looks of
// every state of every layer; the maps, the legends, the partition bars and the host badges
// read the resolved look through `lookOf` and `layerStates`. Pure functions, no UI.
//
// Internal layer and state ids (`mapLayers.ts`) stay what the screens use. A style is stored,
// read and written under the public ids of `config.json`, through one table.
import type {
  MarkStyle,
  NodeGridFill,
  NodeGridIntent,
  NodeGridMark,
  NodeGridMarker,
  NodeGridState,
} from '@sckyzo/cosmos-react';
import { LAYER_MARKERS, LAYER_STATES, type Layer, type StateKey } from './mapLayers';

export type PresetId = 'bluebanquise' | 'colorblind' | 'contrast' | 'shapes';
export type PublicLayer = 'federated' | 'supervision' | 'power' | 'slurm' | 'alerts';
/** Edits are keyed by public layer and public state id. */
export type NodeMapStyle = {
  preset: PresetId;
  states: Partial<Record<PublicLayer, Record<string, MarkStyle>>>;
};

export const DEFAULT_NODE_MAP_STYLE: NodeMapStyle = Object.freeze({
  preset: 'bluebanquise',
  states: Object.freeze({}),
});

export const PRESET_IDS: readonly PresetId[] = ['bluebanquise', 'colorblind', 'contrast', 'shapes'];

export const PRESETS: Record<PresetId, { label: string; description: string }> = {
  bluebanquise: {
    label: 'BlueBanquise',
    description: 'The default: colors that mean what they say, a fill or a shape for every state.',
  },
  colorblind: {
    label: 'Colorblind-safe',
    description:
      'Blue and orange in place of green and red. Occupancy in one color, told by the fill.',
  },
  contrast: {
    label: 'High contrast',
    description: 'What is fine in gray, only what needs a look in color: a problem stands out.',
  },
  shapes: {
    label: 'Shapes only',
    description: 'Everything in gray: the fill and the shape carry the state.',
  },
};

export const PUBLIC_LAYER: Record<Layer, PublicLayer> = {
  fed: 'federated',
  sup: 'supervision',
  power: 'power',
  slurm: 'slurm',
  alerts: 'alerts',
};

// Internal state id to public state id, where they differ.
const PUBLIC_STATE: Partial<Record<Layer, Record<string, string>>> = {
  power: { ok: 'on', error: 'bmc' },
  alerts: { error: 'critical' },
};

/** The id a state is stored under: the internal one, or its public one where they differ. */
export function publicState(layer: Layer, state: string): string {
  return PUBLIC_STATE[layer]?.[state] ?? state;
}

type Row = readonly [MarkStyle, MarkStyle, MarkStyle, MarkStyle];
const m = (intent: NodeGridIntent, fill: NodeGridFill, shape: NodeGridMark): MarkStyle => ({
  intent,
  fill,
  shape,
});

// Per public layer and public state, the looks of the four presets in PRESET_IDS order
// (BlueBanquise, Colorblind-safe, High contrast, Shapes only). #431 chose idle, mix and alloc in
// BlueBanquise: green for a node that works, blue for one that is free.
const PACK_ROWS: Record<string, Row> = {
  ok: [
    m('success', 'solid', 'square'),
    m('info', 'solid', 'square'),
    m('neutral', 'solid', 'square'),
    m('neutral', 'solid', 'square'),
  ],
  error: [
    m('danger', 'solid', 'diamond'),
    m('orange', 'solid', 'diamond'),
    m('danger', 'solid', 'diamond'),
    m('neutral', 'solid', 'diamond'),
  ],
  maintenance: [
    m('info', 'hatched', 'square'),
    m('warning', 'hatched', 'square'),
    m('info', 'hatched', 'square'),
    m('neutral', 'hatched', 'square'),
  ],
  unknown: [
    m('neutral', 'solid', 'circle'),
    m('neutral', 'solid', 'circle'),
    m('pink', 'solid', 'circle'),
    m('neutral', 'solid', 'circle'),
  ],
};

const PRESET_TABLE: Record<PublicLayer, Record<string, Row>> = {
  federated: PACK_ROWS,
  supervision: PACK_ROWS,
  power: {
    on: PACK_ROWS.ok,
    off: [
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
    ],
    bmc: PACK_ROWS.error,
    unknown: PACK_ROWS.unknown,
  },
  slurm: {
    // In BlueBanquise a node that works is green, and one that is free blue.
    idle: [
      m('info', 'hollow', 'square'),
      m('info', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
    ],
    mix: [
      m('success', 'half', 'square'),
      m('info', 'half', 'square'),
      m('neutral', 'half', 'square'),
      m('neutral', 'half', 'square'),
    ],
    alloc: [
      m('success', 'solid', 'square'),
      m('info', 'solid', 'square'),
      m('neutral', 'solid', 'square'),
      m('neutral', 'solid', 'square'),
    ],
    resuming: [
      m('warning', 'hollow', 'circle'),
      m('warning', 'hollow', 'circle'),
      m('warning', 'hollow', 'circle'),
      m('neutral', 'hollow', 'circle'),
    ],
    drain: [
      m('warning', 'hatched', 'square'),
      m('warning', 'hatched', 'square'),
      m('warning', 'hatched', 'square'),
      m('neutral', 'hatched', 'square'),
    ],
    down: PACK_ROWS.error,
    unknown: PACK_ROWS.unknown,
    none: [
      m('neutral', 'dashed', 'square'),
      m('neutral', 'dashed', 'square'),
      m('neutral', 'dashed', 'square'),
      m('neutral', 'dashed', 'square'),
    ],
  },
  alerts: {
    critical: PACK_ROWS.error,
    warning: [
      m('warning', 'solid', 'square'),
      m('warning', 'solid', 'square'),
      m('warning', 'solid', 'square'),
      m('neutral', 'hatched', 'square'),
    ],
    none: [
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
      m('neutral', 'hollow', 'square'),
    ],
    // For the host page's tile and the map's tooltip: no cell is drawn so, and the legend leaves it out.
    unknown: PACK_ROWS.unknown,
  },
};

const LAYERS = Object.keys(PUBLIC_LAYER) as Layer[];
// A Map: a stored key such as `constructor` or `__proto__` must not find an inherited property.
const INTERNAL_LAYER = new Map<string, Layer>(LAYERS.map((l) => [PUBLIC_LAYER[l], l]));

/** The look a preset gives a state (internal ids). */
export function presetLook(preset: PresetId, layer: Layer, state: string): MarkStyle {
  const row = PRESET_TABLE[PUBLIC_LAYER[layer]][publicState(layer, state)];
  if (row === undefined) throw new Error(`no look for state ${layer}.${state}`);
  return { ...row[PRESET_IDS.indexOf(preset)] };
}

export function sameLook(a: MarkStyle, b: MarkStyle): boolean {
  return a.intent === b.intent && a.fill === b.fill && a.shape === b.shape;
}

/** The edit of a state if it has one, else its preset's look. */
export function lookOf(style: NodeMapStyle, layer: Layer, state: string): MarkStyle {
  const edit = style.states[PUBLIC_LAYER[layer]]?.[publicState(layer, state)];
  return edit ? { ...edit } : presetLook(style.preset, layer, state);
}

/** The states of a layer for NodeGrid, in legend order, internal ids, with their resolved looks. */
export function layerStates(style: NodeMapStyle, layer: Layer): NodeGridState[] {
  return LAYER_STATES[layer].map((s) => ({
    id: s.id,
    label: s.label,
    ...lookOf(style, layer, s.id),
  }));
}

/** The markers of a layer for NodeGrid: an error under maintenance has the color of an error. */
export const markersOf = (preset: PresetId, layer: Layer): NodeGridMarker[] =>
  LAYER_MARKERS[layer].map((marker) => ({
    ...marker,
    intent: presetLook(preset, layer, 'error').intent,
  }));

/** The edits of a style without one layer's, as a fresh object. */
function without(
  states: NodeMapStyle['states'],
  pl: PublicLayer
): Partial<Record<PublicLayer, Record<string, MarkStyle>>> {
  const rest = { ...states };
  delete rest[pl];
  return rest;
}

/** A new style with one state's look; an edit equal to the preset's look is not kept. */
export function withLook(
  style: NodeMapStyle,
  layer: Layer,
  state: string,
  look: MarkStyle
): NodeMapStyle {
  const pl = PUBLIC_LAYER[layer];
  const ps = publicState(layer, state);
  const layerEdits = { ...style.states[pl] };
  if (sameLook(look, presetLook(style.preset, layer, state))) delete layerEdits[ps];
  else layerEdits[ps] = { ...look };
  const others = without(style.states, pl);
  return {
    preset: style.preset,
    states: Object.keys(layerEdits).length === 0 ? others : { ...others, [pl]: layerEdits },
  };
}

/** A new style without the edits of one layer. */
export function resetLayer(style: NodeMapStyle, layer: Layer): NodeMapStyle {
  return { preset: style.preset, states: without(style.states, PUBLIC_LAYER[layer]) };
}

/** How many states are edited, on one layer or on all of them. */
export function editedCount(style: NodeMapStyle, layer?: Layer): number {
  const layers =
    layer === undefined ? Object.values(style.states) : [style.states[PUBLIC_LAYER[layer]]];
  return layers.reduce((n, edits) => n + Object.keys(edits ?? {}).length, 0);
}

/**
 * How many changes lead from one style to the other, as the person made them: another preset is one,
 * though it changes the look of most states, and each state edited is one.
 */
export function styleChanges(from: NodeMapStyle, to: NodeMapStyle): number {
  if (from.preset !== to.preset) return 1 + editedCount(to);
  return (Object.keys(PUBLIC_LAYER) as Layer[])
    .flatMap((layer) => LAYER_STATES[layer].map(({ id }) => [layer, id] as const))
    .filter(([layer, id]) => !sameLook(lookOf(from, layer, id), lookOf(to, layer, id))).length;
}

// The pairs of colors Cosmos names as alike under a color deficiency.
const ALIKE: readonly (readonly [NodeGridIntent, NodeGridIntent])[] = [
  ['violet', 'info'],
  ['teal', 'neutral'],
  ['indigo', 'info'],
  ['indigo', 'violet'],
  ['pink', 'neutral'],
  ['pink', 'danger'],
  ['orange', 'danger'],
];

const alike = (a: NodeGridIntent, b: NodeGridIntent): boolean =>
  ALIKE.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

export type Finding = {
  layer: Layer;
  a: StateKey;
  b: StateKey;
  identical: boolean;
  alike: boolean;
};

/** The pairs of states of a layer that share fill and shape: told by color alone, or identical. */
export function findings(style: NodeMapStyle, layer: Layer): Finding[] {
  const looks = LAYER_STATES[layer].map((s) => ({ id: s.id, look: lookOf(style, layer, s.id) }));
  const found: Finding[] = [];
  looks.forEach((x, i) => {
    for (const y of looks.slice(i + 1)) {
      if (x.look.fill !== y.look.fill || x.look.shape !== y.look.shape) continue;
      const identical = x.look.intent === y.look.intent;
      found.push({
        layer,
        a: x.id,
        b: y.id,
        identical,
        alike: !identical && alike(x.look.intent, y.look.intent),
      });
    }
  });
  return found;
}

/** Why Save is off while a pair is identical, in Configuration and in Preferences. */
export const SAME_LOOK_REASON = 'Two node map states look the same: change one of them to save.';

/** An identical pair on any layer: the style cannot be saved. */
export function blocksSave(style: NodeMapStyle): boolean {
  return LAYERS.some((layer) => findings(style, layer).some((f) => f.identical));
}

const COLOR_WORDS: Record<NodeGridIntent, string> = {
  success: 'Green',
  warning: 'Amber',
  danger: 'Red',
  info: 'Blue',
  neutral: 'Gray',
  teal: 'Teal',
  violet: 'Violet',
  orange: 'Orange',
  pink: 'Pink',
  indigo: 'Indigo',
};

/** The look in the picker's English words: "Teal, half, square". */
export function lookWords(look: MarkStyle): string {
  return `${COLOR_WORDS[look.intent]}, ${look.fill}, ${look.shape}`;
}

const INTENTS = Object.keys(COLOR_WORDS) as NodeGridIntent[];
const FILLS: readonly NodeGridFill[] = ['solid', 'hatched', 'half', 'hollow', 'dashed'];
const SHAPES: readonly NodeGridMark[] = ['square', 'diamond', 'circle'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A stored style (config.json, the overrides, the preferences), checked field by field, never
 * throwing. What is wrong is dropped, or takes the preset's value, and each is reported.
 */
export function validateNodeMapStyle(raw: unknown): { style: NodeMapStyle; problems: string[] } {
  if (!isRecord(raw)) {
    return {
      style: DEFAULT_NODE_MAP_STYLE,
      problems: ['the node map style must be an object'],
    };
  }
  const problems: string[] = [];
  let preset: PresetId = 'bluebanquise';
  if (PRESET_IDS.includes(raw.preset as PresetId)) preset = raw.preset as PresetId;
  else if (raw.preset !== undefined) problems.push(`unknown preset ${JSON.stringify(raw.preset)}`);

  let style: NodeMapStyle = { preset, states: {} };
  const rawStates = raw.states ?? {};
  if (!isRecord(rawStates)) {
    problems.push('states must be an object');
    return { style, problems };
  }
  for (const [pl, edits] of Object.entries(rawStates)) {
    const layer = INTERNAL_LAYER.get(pl);
    if (layer === undefined) {
      problems.push(`unknown layer ${pl}`);
      continue;
    }
    if (!isRecord(edits)) {
      problems.push(`${pl} must be an object`);
      continue;
    }
    for (const [ps, edit] of Object.entries(edits)) {
      const state = LAYER_STATES[layer].find((s) => publicState(layer, s.id) === ps)?.id;
      if (state === undefined) {
        problems.push(`unknown state ${pl}.${ps}`);
        continue;
      }
      if (!isRecord(edit)) {
        problems.push(`${pl}.${ps} must be an object`);
        continue;
      }
      const base = presetLook(preset, layer, state);
      const part = <K extends keyof MarkStyle>(key: K, allowed: readonly MarkStyle[K][]) => {
        if (edit[key] === undefined) return base[key];
        if (allowed.includes(edit[key] as MarkStyle[K])) return edit[key] as MarkStyle[K];
        problems.push(`${pl}.${ps}.${key} must be one of ${allowed.join(', ')}`);
        return base[key];
      };
      style = withLook(style, layer, state, {
        intent: part('intent', INTENTS),
        fill: part('fill', FILLS),
        shape: part('shape', SHAPES),
      });
    }
  }
  return { style, problems };
}
