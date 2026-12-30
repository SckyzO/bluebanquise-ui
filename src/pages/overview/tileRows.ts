// How many tiles of the Overview are in a row, and how each is drawn there.
import type { useWindow } from '../../components/table/widths';
import type { TilesLook } from '../../config';
import { isCompact } from './overviewChoices';

export type TileShape = {
  look: TilesLook;
  /** Less padding, for a tile with little room. */
  narrow: boolean;
  /** Its number in a smaller size; a narrow tile always has it. */
  small: boolean;
  /** The words of the chart; without them, an arrow opens them. */
  legend: boolean;
  icon: boolean;
  /** The chart is beside the number, not under it. */
  beside: boolean;
};

/** How much room a tile has: `three` is three a row, or fewer, in one column of cards. */
type Room = 'spacious' | 'split' | 'narrow' | 'three';

function shapeOf(look: TilesLook, room: Room, small = false): TileShape {
  const compact = isCompact(look);
  const legend = !compact || room === 'spacious';
  const isRing = look === 'rings' || look === 'rings-compact';
  return {
    look,
    narrow: room === 'narrow',
    small: small || room === 'narrow',
    legend,
    // The arrow has its corner.
    icon: legend && room !== 'narrow',
    beside: room === 'spacious' ? compact || isRing : room === 'three' && isRing,
  };
}

/** The size of a ring, in px. */
export const ringSize = ({ look, narrow, beside }: TileShape): number =>
  narrow ? 44 : look === 'rings-compact' ? 56 : beside ? 88 : 76;

/** With fewer tiles than this, a row on a laptop has room for wide ones. */
const NARROW_FROM = 5;

export function rowsOf({
  count,
  look,
  phone,
  roomy,
  split,
  spacious,
  large,
}: { count: number; look: TilesLook; large: boolean } & Pick<
  ReturnType<typeof useWindow>,
  'phone' | 'roomy' | 'split' | 'spacious'
>): { perRow: number; shape: TileShape } {
  // The look changes nothing on a phone, where every tile has its bar and no words.
  if (phone) return { perRow: 2, shape: { ...shapeOf('bars', 'narrow'), legend: false } };
  if (split) {
    // "9 447 / 9 856" holds on one line in the smaller size.
    const shape = shapeOf(look, spacious ? 'spacious' : 'split', large && !spacious);
    return { perRow: count, shape };
  }
  if (roomy && !large) {
    return { perRow: count, shape: shapeOf(look, count < NARROW_FROM ? 'three' : 'narrow') };
  }
  return { perRow: count === 4 ? 2 : Math.min(count, 3), shape: shapeOf(look, 'three') };
}
