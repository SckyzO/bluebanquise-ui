import { describe, expect, it } from 'vitest';
import { rowsOf } from './tileRows';

const WIDE = { narrow: false, small: false, legend: true, icon: true };
const SMALLER = { ...WIDE, small: true };
const NARROW = { narrow: true, small: true, legend: true, icon: false };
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
    const rows = counts.map((count) => rowsOf({ count, large: size === 'large', ...AT[at] }));
    expect(rows).toEqual(perRow.map((n) => ({ perRow: n, shape })));
  });
});
