// Cosmos draws the marker of a map as a round dot, with no class nor shape to ask for: outside the
// default style, these classes turn it into the diamond of an error, larger and outlined, so that
// its color is never all that tells it (wiki/develop/cosmos.md).
import type { PresetId } from './nodeMapStyle';
import { SEEN_IN_FORCED_COLORS } from './styleColors';

const DIAMOND =
  '[&_.m-auto.size-2.rounded-full]:size-2.5 [&_.m-auto.size-2.rounded-full]:rotate-45 [&_.m-auto.size-2.rounded-full]:rounded-[1px] [&_.m-auto.size-2.rounded-full]:border-[1.5px]';

export const MARKER_DIAMOND: Record<PresetId, string | undefined> = {
  bluebanquise: undefined,
  colorblind: DIAMOND,
  contrast: DIAMOND,
  // The grays of the map are close: the strongest one stands out of the stripes.
  shapes: `${DIAMOND} ${SEEN_IN_FORCED_COLORS} [&_.m-auto.size-2.rounded-full]:bg-(--tile-gray-strongest)!`,
};
