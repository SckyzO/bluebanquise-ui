import { describe, expect, it } from 'vitest';
import { arrange } from './widgetLines';

const [own, beside] = [true, false];

describe('arrange', () => {
  // Places of the widgets, places of a row, then the columns and who has a row of its own.
  it.each<[number[], 1 | 2 | 4, number[], boolean[]]>([
    [[1], 4, [1], [own]],
    [[2], 4, [1], [own]],
    [[1, 1], 4, [1, 1], [beside, beside]],
    [[2, 1], 4, [3, 2], [beside, beside]],
    [[1, 2], 4, [2, 3], [beside, beside]],
    [[1, 1, 1], 4, [1, 1, 1], [beside, beside, beside]],
    [[2, 1, 1], 4, [2, 1, 1], [beside, beside, beside]],
    [[1, 1, 1, 1], 4, [1, 1, 1, 1], [beside, beside, beside, beside]],

    [[1], 2, [1], [own]],
    [[2, 1], 2, [1], [own, own]],
    [[1, 1], 2, [1, 1], [beside, beside]],
    [[1, 1, 1], 2, [1, 1], [beside, beside, own]],
    [[2, 1, 1], 2, [1, 1], [own, beside, beside]],
    [[1, 2, 1], 2, [1], [own, own, own]],
    [[1, 1, 1, 1], 2, [1, 1], [beside, beside, beside, beside]],

    [[2, 1], 1, [1], [own, own]],
    [[1, 1, 1, 1], 1, [1], [own, own, own, own]],
  ])('puts %j on rows of %i', (line, perRow, columns, isAlone) => {
    expect(arrange(line, perRow)).toEqual({ columns, isAlone });
  });
});
