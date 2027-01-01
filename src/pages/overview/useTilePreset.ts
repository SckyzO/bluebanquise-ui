import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import type { PresetId } from '../../components/nodeMapStyle';

/**
 * The style of the node map that the tiles follow: the reader's own, else the site's. A state edited in
 * it changes its marks on the map alone, since a tile sums up several states.
 */
export const useTilePreset = (): PresetId => useNodeMapStyle().style.preset;
