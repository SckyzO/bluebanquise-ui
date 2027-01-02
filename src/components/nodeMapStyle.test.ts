import { describe, expect, it } from 'vitest';
import type { MarkStyle } from '@sckyzo/cosmos-react';
import { LAYER_STATES, type Layer } from './mapLayers';
import {
  DEFAULT_NODE_MAP_STYLE,
  PRESET_IDS,
  PRESETS,
  blocksSave,
  editedCount,
  findings,
  layerStates,
  lookOf,
  lookWords,
  resetLayer,
  presetLook,
  styleChanges,
  validateNodeMapStyle,
  withLook,
  type NodeMapStyle,
} from './nodeMapStyle';

const LAYERS = Object.keys(LAYER_STATES) as Layer[];
const look = (intent: MarkStyle['intent'], fill: MarkStyle['fill'], shape: MarkStyle['shape']) =>
  ({ intent, fill, shape }) as MarkStyle;

// The looks of the BlueBanquise preset, by internal state id. Idle, Mixed and Allocated are
// #431's: green for a node that works, blue for one that is free.
const PACK = {
  ok: look('success', 'solid', 'square'),
  error: look('danger', 'solid', 'diamond'),
  maintenance: look('info', 'hatched', 'square'),
  unknown: look('neutral', 'solid', 'circle'),
};
const BLUEBANQUISE: Record<Layer, Record<string, MarkStyle>> = {
  fed: PACK,
  sup: PACK,
  power: {
    ok: look('success', 'solid', 'square'),
    off: look('neutral', 'hollow', 'square'),
    error: look('danger', 'solid', 'diamond'),
    unknown: look('neutral', 'solid', 'circle'),
  },
  slurm: {
    idle: look('info', 'hollow', 'square'),
    mix: look('success', 'half', 'square'),
    alloc: look('success', 'solid', 'square'),
    resuming: look('warning', 'hollow', 'circle'),
    drain: look('warning', 'hatched', 'square'),
    down: look('danger', 'solid', 'diamond'),
    unknown: look('neutral', 'solid', 'circle'),
    none: look('neutral', 'dashed', 'square'),
  },
  alerts: {
    error: look('danger', 'solid', 'diamond'),
    warning: look('warning', 'solid', 'square'),
    none: look('neutral', 'hollow', 'square'),
  },
};

const ALIKE = [
  ['violet', 'info'],
  ['teal', 'neutral'],
  ['indigo', 'info'],
  ['indigo', 'violet'],
  ['pink', 'neutral'],
  ['pink', 'danger'],
  ['orange', 'danger'],
];

describe('node map style presets', () => {
  it('every preset tells every state of a layer from the others by fill or shape', () => {
    for (const preset of PRESET_IDS) {
      for (const layer of LAYERS) {
        expect(findings({ preset, states: {} }, layer), `${preset} ${layer}`).toEqual([]);
      }
    }
  });

  it('the colorblind preset holds no pair of colors alike under a deficiency', () => {
    for (const layer of LAYERS) {
      const intents = LAYER_STATES[layer].map((s) => presetLook('colorblind', layer, s.id).intent);
      for (const [a, b] of ALIKE) {
        expect(intents.includes(a as never) && intents.includes(b as never), layer).toBe(false);
      }
    }
  });

  it('BlueBanquise is the map of 8.5.1', () => {
    for (const layer of LAYERS) {
      expect(LAYER_STATES[layer].map((s) => s.id)).toEqual(Object.keys(BLUEBANQUISE[layer]));
      for (const s of LAYER_STATES[layer]) {
        expect(presetLook('bluebanquise', layer, s.id), `${layer}.${s.id}`).toEqual(
          BLUEBANQUISE[layer][s.id]
        );
      }
    }
    expect(presetLook('colorblind', 'slurm', 'alloc')).toEqual(look('info', 'solid', 'square'));
    expect(presetLook('contrast', 'fed', 'unknown')).toEqual(look('pink', 'solid', 'circle'));
    expect(presetLook('shapes', 'alerts', 'warning')).toEqual(look('neutral', 'hatched', 'square'));
  });

  it('lists the presets with a label and a description', () => {
    expect(PRESET_IDS).toEqual(['bluebanquise', 'colorblind', 'contrast', 'shapes']);
    expect(PRESETS.colorblind.label).toBe('Colorblind-safe');
    for (const id of PRESET_IDS) expect(PRESETS[id].description).not.toBe('');
  });

  it('layerStates gives the NodeGridStates in legend order with internal ids and labels', () => {
    const states = layerStates(DEFAULT_NODE_MAP_STYLE, 'power');
    expect(states.map((s) => [s.id, s.label])).toEqual(
      LAYER_STATES.power.map((s) => [s.id, s.label])
    );
    expect(states[0]).toMatchObject({
      id: 'ok',
      intent: 'success',
      fill: 'solid',
      shape: 'square',
    });
  });
});

describe('node map style edits', () => {
  it('an edit wins over the preset, and an edit back to the preset is dropped', () => {
    const teal = look('teal', 'solid', 'square');
    const edited = withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix', teal);
    expect(lookOf(edited, 'slurm', 'mix')).toEqual(teal);
    expect(editedCount(edited)).toBe(1);
    expect(editedCount(edited, 'slurm')).toBe(1);
    expect(editedCount(edited, 'power')).toBe(0);
    const back = withLook(edited, 'slurm', 'mix', presetLook('bluebanquise', 'slurm', 'mix'));
    expect(back.states).toEqual({});
    expect(DEFAULT_NODE_MAP_STYLE.states).toEqual({});
  });

  it('edits are stored under public ids', () => {
    const l = look('teal', 'solid', 'square');
    expect(withLook(DEFAULT_NODE_MAP_STYLE, 'power', 'error', l).states.power).toHaveProperty(
      'bmc'
    );
    expect(withLook(DEFAULT_NODE_MAP_STYLE, 'alerts', 'error', l).states.alerts).toHaveProperty(
      'critical'
    );
    expect(withLook(DEFAULT_NODE_MAP_STYLE, 'fed', 'ok', l).states).toHaveProperty('federated');
    expect(withLook(DEFAULT_NODE_MAP_STYLE, 'sup', 'ok', l).states).toHaveProperty('supervision');
  });

  it('resetLayer drops the edits of one layer only', () => {
    const l = look('teal', 'solid', 'square');
    let s = withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix', l);
    s = withLook(s, 'power', 'ok', l);
    s = resetLayer(s, 'slurm');
    expect(editedCount(s)).toBe(1);
    expect(s.states).not.toHaveProperty('slurm');
  });

  it('counts another preset as one change, and each state edited as one', () => {
    const l = look('teal', 'solid', 'square');
    const edited = withLook(withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix', l), 'power', 'ok', l);
    expect(styleChanges(edited, edited)).toBe(0);
    expect(styleChanges(DEFAULT_NODE_MAP_STYLE, edited)).toBe(2);
    expect(styleChanges(edited, DEFAULT_NODE_MAP_STYLE)).toBe(2);
    const shapes: NodeMapStyle = { preset: 'shapes', states: {} };
    expect(styleChanges(edited, shapes)).toBe(1);
    expect(styleChanges(edited, withLook(shapes, 'slurm', 'mix', l))).toBe(2);
  });

  it('finds a color-alone pair, flags it alike, and finds an identical pair', () => {
    const set = (s: NodeMapStyle, l: Layer, id: string, m: MarkStyle) => withLook(s, l, id, m);
    const d = DEFAULT_NODE_MAP_STYLE;
    expect(findings(set(d, 'slurm', 'mix', look('teal', 'solid', 'square')), 'slurm')).toEqual([
      { layer: 'slurm', a: 'mix', b: 'alloc', identical: false, alike: false },
    ]);
    expect(findings(set(d, 'slurm', 'mix', look('success', 'solid', 'square')), 'slurm')).toEqual([
      { layer: 'slurm', a: 'mix', b: 'alloc', identical: true, alike: false },
    ]);
    expect(findings(set(d, 'fed', 'ok', look('success', 'hatched', 'square')), 'fed')).toEqual([
      { layer: 'fed', a: 'ok', b: 'maintenance', identical: false, alike: false },
    ]);
    const violet = set(d, 'slurm', 'alloc', look('violet', 'solid', 'square'));
    expect(findings(set(violet, 'slurm', 'mix', look('info', 'solid', 'square')), 'slurm')).toEqual(
      [{ layer: 'slurm', a: 'mix', b: 'alloc', identical: false, alike: true }]
    );
  });

  it('lookWords says the style in words', () => {
    expect(lookWords(look('teal', 'half', 'square'))).toBe('Teal, half, square');
    expect(lookWords(look('success', 'solid', 'diamond'))).toBe('Green, solid, diamond');
    expect(lookWords(look('danger', 'hollow', 'circle'))).toBe('Red, hollow, circle');
  });
});

describe('validateNodeMapStyle', () => {
  it('an unknown preset gives bluebanquise and a problem', () => {
    const { style, problems } = validateNodeMapStyle({ preset: 'x', states: {} });
    expect(style).toEqual(DEFAULT_NODE_MAP_STYLE);
    expect(problems).toEqual(['unknown preset "x"']);
  });

  it('an unknown layer or state is dropped with a problem', () => {
    const { style, problems } = validateNodeMapStyle({
      preset: 'contrast',
      states: {
        nope: { ok: look('teal', 'solid', 'square') },
        slurm: { foo: look('teal', 'solid', 'square') },
      },
    });
    expect(style).toEqual({ preset: 'contrast', states: {} });
    expect(problems).toEqual(['unknown layer nope', 'unknown state slurm.foo']);
  });

  it('inherited property names are unknown layers and states, never a throw', () => {
    const raw = JSON.parse(
      '{"preset":"bluebanquise","states":{"constructor":{},"toString":{},"__proto__":{},' +
        '"slurm":{"constructor":{"intent":"teal","fill":"solid","shape":"square"},"__proto__":{}}}}'
    );
    const { style, problems } = validateNodeMapStyle(raw);
    expect(style).toEqual(DEFAULT_NODE_MAP_STYLE);
    expect(problems).toEqual([
      'unknown layer constructor',
      'unknown layer toString',
      'unknown layer __proto__',
      'unknown state slurm.constructor',
      'unknown state slurm.__proto__',
    ]);
  });

  it('a bad part of a look takes the preset part, with a problem', () => {
    const { style, problems } = validateNodeMapStyle({
      preset: 'bluebanquise',
      states: { slurm: { mix: { intent: 'pink', fill: 'zigzag', shape: 'diamond' } } },
    });
    expect(style.states).toEqual({ slurm: { mix: look('pink', 'half', 'diamond') } });
    expect(problems).toEqual([
      'slurm.mix.fill must be one of solid, hatched, half, hollow, dashed',
    ]);
  });

  it('a part left out takes the preset part with no problem', () => {
    const { style, problems } = validateNodeMapStyle({
      preset: 'bluebanquise',
      states: { slurm: { mix: { intent: 'pink' } } },
    });
    expect(style.states).toEqual({ slurm: { mix: look('pink', 'half', 'square') } });
    expect(problems).toEqual([]);
  });

  it('a missing preset takes the default with no problem, an unknown one still reports', () => {
    const { style, problems } = validateNodeMapStyle({ states: {} });
    expect(style).toEqual(DEFAULT_NODE_MAP_STYLE);
    expect(problems).toEqual([]);
  });

  it('null, an array or a string give the default with a problem', () => {
    for (const raw of [null, [], 'x', undefined, 3]) {
      const { style, problems } = validateNodeMapStyle(raw);
      expect(style).toEqual(DEFAULT_NODE_MAP_STYLE);
      expect(problems).toHaveLength(1);
    }
  });

  it('a valid style comes back deep-equal with no problem', () => {
    const raw = {
      preset: 'shapes',
      states: {
        slurm: { mix: look('teal', 'solid', 'square') },
        power: { bmc: look('orange', 'hatched', 'circle') },
      },
    };
    const { style, problems } = validateNodeMapStyle(raw);
    expect(problems).toEqual([]);
    expect(style).toEqual(raw);
  });
});

describe('blocksSave', () => {
  it('is true for an identical pair on any layer, false for a color-alone pair', () => {
    const d = DEFAULT_NODE_MAP_STYLE;
    expect(blocksSave(d)).toBe(false);
    expect(blocksSave(withLook(d, 'slurm', 'mix', look('teal', 'solid', 'square')))).toBe(false);
    expect(blocksSave(withLook(d, 'slurm', 'mix', look('success', 'solid', 'square')))).toBe(true);
    expect(blocksSave(withLook(d, 'power', 'off', look('success', 'solid', 'square')))).toBe(true);
  });
});
