// How many tiles of the Overview are in a row, and how each is drawn there.
import type { useWindow } from '../../components/table/widths';

export type TileShape = {
  /** Less padding, for a tile with little room. */
  narrow: boolean;
  /** Its number in a smaller size; a narrow tile always has it. */
  small: boolean;
  /** The words of the bar; without them, an arrow opens them. */
  legend: boolean;
  icon: boolean;
};

const WIDE: TileShape = { narrow: false, small: false, legend: true, icon: true };
const NARROW: TileShape = { narrow: true, small: true, legend: true, icon: false };

/** With fewer tiles than this, a row on a laptop has room for wide ones. */
const NARROW_FROM = 5;

export function rowsOf({
  count,
  phone,
  roomy,
  split,
  spacious,
  large,
}: { count: number; large: boolean } & Pick<
  ReturnType<typeof useWindow>,
  'phone' | 'roomy' | 'split' | 'spacious'
>): { perRow: number; shape: TileShape } {
  if (phone) return { perRow: 2, shape: { ...NARROW, legend: false } };
  // "9 447 / 9 856" holds on one line there.
  if (split) return { perRow: count, shape: { ...WIDE, small: large && !spacious } };
  if (roomy && !large) return { perRow: count, shape: count < NARROW_FROM ? WIDE : NARROW };
  return { perRow: count === 4 ? 2 : Math.min(count, 3), shape: WIDE };
}
