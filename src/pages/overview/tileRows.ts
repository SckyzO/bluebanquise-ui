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

const MARKS_HEIGHT = 40;
/** Between two marks, in px. */
export const MARKS_GAP = 2;
/** The narrowest a tile leaves its chart, in px: in a row of six from 1880 px, and on a laptop. */
const MARKS_WIDTH = { wide: 200, narrow: 132 };
const MARKS_SIZES = [11, 9, 7, 5, 4, 3];

/** The largest marks of which `count` hold in 40 px. */
export function markSize(count: number, narrow: boolean): number {
  const width = MARKS_WIDTH[narrow ? 'narrow' : 'wide'];
  const holds = (size: number) => {
    const rows = Math.ceil(count / Math.floor((width + MARKS_GAP) / (size + MARKS_GAP)));
    return rows * (size + MARKS_GAP) - MARKS_GAP <= MARKS_HEIGHT;
  };
  return MARKS_SIZES.find(holds) ?? MARKS_SIZES.at(-1)!;
}
