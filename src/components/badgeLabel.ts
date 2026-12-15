import { LAYER_STATES, type Layer } from './mapLayers';

/**
 * The words a state's badge says: its name on the map's legend, "Unknown" for every unknown (the
 * legend's "Unknown or old data" and "Never probed" explain the map, not a badge).
 */
export function badgeLabel(layer: Layer, state: string): string {
  if (state === 'unknown') return 'Unknown';
  const found = LAYER_STATES[layer].find((s) => s.id === state);
  if (found === undefined) throw new Error(`no state ${layer}.${state}`);
  return found.label;
}
