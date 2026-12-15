import { LAYER_STATES, stateLabel, type Layer, type StateKey } from './mapLayers';

/**
 * The words a state's badge says: its name on the map's legend, "Unknown" for every unknown (the
 * legend's "Unknown or old data" and "Never probed" explain the map, not a badge).
 */
export function badgeLabel(layer: Layer, state: string): string {
  if (state === 'unknown') return 'Unknown';
  if (!LAYER_STATES[layer].some((s) => s.id === state)) {
    throw new Error(`no state ${layer}.${state}`);
  }
  return stateLabel(layer, state as StateKey);
}
