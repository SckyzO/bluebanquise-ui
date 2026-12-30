import { describe, expect, it } from 'vitest';
import { OUT_STATES, type Layer } from '../mapLayers';
import {
  DEFAULT_NODE_MAP_STYLE,
  lookOf,
  PRESET_IDS,
  withLook,
  type NodeMapStyle,
  type PresetId,
} from '../nodeMapStyle';
import { dotStyle, FINE_STATES } from './dotColors';

const LAYERS: Layer[] = ['fed', 'sup', 'power', 'slurm', 'alerts'];
const preset = (id: PresetId): NodeMapStyle => ({ preset: id, states: {} });
const green = (state: string) =>
  withLook(DEFAULT_NODE_MAP_STYLE, 'slurm', state, {
    intent: 'success',
    fill: 'solid',
    shape: 'diamond',
  });

describe('dotStyle', () => {
  it.each<[string, NodeMapStyle, Layer[]]>([
    ['BlueBanquise', preset('bluebanquise'), []],
    ['Colorblind-safe', preset('colorblind'), []],
    // Off and on are both gray.
    ['High contrast', preset('contrast'), ['power']],
    ['Shapes only', preset('shapes'), LAYERS],
    ['Down drawn green', green('down'), ['slurm']],
    // Neither fine nor out: it hides nothing.
    ['Resuming drawn green', green('resuming'), []],
  ])('changes the colors of %s only where a node out would look fine', (_, style, replaced) => {
    expect(LAYERS.filter((layer) => dotStyle(style, layer).replaced)).toEqual(replaced);
    for (const layer of LAYERS) {
      expect(dotStyle(style, layer).style).toEqual(
        replaced.includes(layer) ? preset('colorblind') : style
      );
    }
  });

  it('never gives a state that is out the color of one that is fine', () => {
    for (const style of [...PRESET_IDS.map(preset), green('down'), green('drain')]) {
      for (const layer of LAYERS) {
        const { style: drawn } = dotStyle(style, layer);
        const fine = FINE_STATES[layer].map((s) => lookOf(drawn, layer, s).intent);
        for (const state of OUT_STATES[layer]) {
          expect(fine, `${style.preset}, ${layer}.${state}`).not.toContain(
            lookOf(drawn, layer, state).intent
          );
        }
      }
    }
  });
});
