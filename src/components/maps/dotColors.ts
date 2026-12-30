// The colors of the map with a dot per node. A dot has no shape and no fill, so its color has to
// tell a node that is out from one that is fine.
import { OUT_STATES, type Layer, type StateKey } from '../mapLayers';
import { lookOf, type NodeMapStyle } from '../nodeMapStyle';

/** The states nobody has to look at. Maintenance, unknown and resuming are neither fine nor out. */
export const FINE_STATES: Record<Layer, readonly StateKey[]> = {
  fed: ['ok'],
  sup: ['ok'],
  power: ['ok'],
  slurm: ['idle', 'mix', 'alloc', 'none'],
  alerts: ['none'],
};

// The preset whose colors keep the two apart on every layer.
const SAFE: NodeMapStyle = { preset: 'colorblind', states: {} };

/** The style the dots of a layer take: the reader's, unless a node out would look fine in it. */
export function dotStyle(
  style: NodeMapStyle,
  layer: Layer
): { style: NodeMapStyle; replaced: boolean } {
  const fine = new Set(FINE_STATES[layer].map((state) => lookOf(style, layer, state).intent));
  const replaced = OUT_STATES[layer].some((state) => fine.has(lookOf(style, layer, state).intent));
  return { style: replaced ? SAFE : style, replaced };
}
