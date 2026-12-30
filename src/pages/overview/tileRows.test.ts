import { describe, expect, it } from 'vitest';
import { TILES_LOOKS, type TilesLook } from '../../config';
import { ringSize, rowsOf } from './tileRows';

const WIDE = {
  look: 'bars',
  narrow: false,
  small: false,
  legend: true,
  icon: true,
  beside: false,
};
const SMALLER = { ...WIDE, small: true };
const NARROW = { ...WIDE, narrow: true, small: true, icon: false };
const PHONE = { ...NARROW, legend: false };

/** What `useWindow` says of each window. */
const AT = {
  phone: { phone: true, roomy: true, split: false, spacious: false },
  tablet: { phone: false, roomy: false, split: false, spacious: false },
  laptop: { phone: false, roomy: true, split: false, spacious: false },
  desk: { phone: false, roomy: true, split: true, spacious: false },
  widest: { phone: false, roomy: true, split: true, spacious: true },
};

describe('rowsOf', () => {
  it.each<[keyof typeof AT, 'small' | 'large', number[], number[], object]>([
    ['phone', 'small', [2, 4, 5, 6], [2, 2, 2, 2], PHONE],
    ['phone', 'large', [2, 4, 5, 6], [2, 2, 2, 2], PHONE],
    ['tablet', 'small', [2, 3, 4, 5, 6], [2, 3, 2, 3, 3], WIDE],
    ['tablet', 'large', [2, 3, 4, 5, 6], [2, 3, 2, 3, 3], WIDE],
    ['laptop', 'small', [5, 6], [5, 6], NARROW],
    ['laptop', 'small', [2, 3, 4], [2, 3, 4], WIDE],
    ['laptop', 'large', [2, 3, 4, 5, 6], [2, 3, 2, 3, 3], WIDE],
    ['desk', 'small', [2, 4, 5, 6], [2, 4, 5, 6], WIDE],
    ['desk', 'large', [2, 4, 5, 6], [2, 4, 5, 6], SMALLER],
    ['widest', 'small', [2, 4, 5, 6], [2, 4, 5, 6], WIDE],
    ['widest', 'large', [2, 4, 5, 6], [2, 4, 5, 6], WIDE],
  ])('%s, %s cluster, %j tiles: %j a row', (at, size, counts, perRow, shape) => {
    for (const look of TILES_LOOKS) {
      const rows = counts.map(
        (count) => rowsOf({ count, look, large: size === 'large', ...AT[at] }).perRow
      );
      expect(rows).toEqual(perRow);
    }
    const drawn = counts.map(
      (count) => rowsOf({ count, look: 'bars', large: size === 'large', ...AT[at] }).shape
    );
    for (const one of drawn) expect(one).toEqual(shape);
  });

  // The ring in px, whether the chart is beside the number, and whether it has its words.
  it.each<[TilesLook, keyof typeof AT, number, boolean, boolean]>([
    ['rings', 'widest', 88, true, true],
    ['rings', 'desk', 76, false, true],
    ['rings', 'laptop', 44, false, true],
    ['rings', 'tablet', 88, true, true],
    ['bars-compact', 'widest', 0, true, true],
    ['bars-compact', 'desk', 0, false, false],
    ['bars-compact', 'laptop', 0, false, false],
    ['bars-compact', 'tablet', 0, false, false],
    ['rings-compact', 'widest', 56, true, true],
    ['rings-compact', 'desk', 56, false, false],
    ['rings-compact', 'laptop', 44, false, false],
    ['rings-compact', 'tablet', 56, true, false],
    ['mixed', 'widest', 0, false, true],
    ['mixed', 'tablet', 0, false, true],
  ])('draws %s on a %s with a ring of %i px', (look, at, size, beside, legend) => {
    const { shape } = rowsOf({ count: 5, look, large: false, ...AT[at] });
    // The arrow and the icon would share a corner.
    expect(shape).toMatchObject({ look, beside, legend, icon: legend && at !== 'laptop' });
    if (size > 0) expect(ringSize(shape)).toBe(size);
  });

  it.each(TILES_LOOKS)('draws %s as bars on a phone', (look) => {
    expect(rowsOf({ count: 6, look, large: false, ...AT.phone }).shape).toEqual(PHONE);
  });
});
