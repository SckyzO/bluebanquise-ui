// The colors of a node map style for what Cosmos or a class paints red, amber, blue or green beside
// the map: a wrapper, or the mark itself, gives other values to those colors.
import type { PresetId } from './nodeMapStyle';

/**
 * The strongest gray follows the theme of BBUI, and forced colors can have the other background: a
 * mark that keeps its own color there would be lost on it.
 */
export const SEEN_IN_FORCED_COLORS = 'forced-colors:[--tile-gray-strongest:CanvasText]';

/** The dots: the color alone, with no word on it. */
export const DOT_COLORS: Record<PresetId, string> = {
  bluebanquise: '',
  colorblind:
    '[--color-red-500:var(--color-category-orange)] [--color-green-500:var(--color-blue-500)]',
  contrast: '[--color-green-500:var(--tile-gray-fine)]',
  shapes: `[--color-red-500:var(--tile-gray-strongest)] [--color-amber-500:var(--tile-gray-strong)] [--color-blue-500:var(--tile-gray-free)] [--color-green-500:var(--tile-gray-fine)] ${SEEN_IN_FORCED_COLORS}`,
};

/**
 * Orange in place of red, for a component of Cosmos with no orange intent. In a light theme its
 * small words take the next orange: the one of the same rank is too pale on a fill.
 */
export const ORANGE =
  '[--color-red-50:var(--color-orange-50)] [--color-red-100:var(--color-orange-100)] [--color-red-300:var(--color-orange-300)] [--color-red-400:var(--color-orange-400)] [--color-red-500:var(--color-orange-500)] [--color-red-700:var(--color-orange-800)]';
