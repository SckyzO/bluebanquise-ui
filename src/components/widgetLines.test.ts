import { describe, expect, it } from 'vitest';
import { arrange, readLines } from './widgetLines';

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

describe('readLines', () => {
  const small = { places: 1 } as const;
  const INFO = { large: { places: 2 }, a: small, b: small, c: small, d: small } as const;
  const read = (written: unknown) => readLines(written, INFO);

  it.each([
    [[['large', 'a'], ['b']]],
    [[['a', 'b', 'c', 'd'], ['large']]],
    [[['a', 'large', 'b']]],
    [[]],
  ])('takes %j as it is', (written) => {
    expect(read(written)).toEqual({ lines: written, faults: [] });
  });

  it('has no empty line', () => {
    expect(read([[], ['a'], []])).toEqual({ lines: [['a']], faults: [] });
  });

  it.each([null, 'large', { 0: ['a'] }, ['a'], [['a'], 'b'], [['a', 3]], [[['a']]]])(
    'does not read %j',
    (written) => {
      expect(read(written)).toBeNull();
    }
  );

  it.each([
    [[['a', 'disk', 'b']], [['a', 'b']], ['"disk" is not a widget']],
    // Every object has it, and it is no widget.
    [[['toString']], [], ['"toString" is not a widget']],
    [[['map'], ['a']], [['a']], ['"map" is not a widget, overview.map shows it or not']],
    [
      [
        ['a', 'b'],
        ['b', 'a', 'c'],
      ],
      [['a', 'b'], ['c']],
      ['"b" is there twice', '"a" is there twice'],
    ],
    [
      [['large', 'a', 'b', 'c'], ['d']],
      [['large', 'a', 'b'], ['c'], ['d']],
      ['large, a, b, c take more than four places, so the end goes on a new line'],
    ],
    [
      [['a', 'b', 'c', 'large']],
      [['a', 'b', 'c'], ['large']],
      ['a, b, c, large take more than four places, so the end goes on a new line'],
    ],
    // What is left out takes no place.
    [[['a', 'a', 'b', 'c', 'd']], [['a', 'b', 'c', 'd']], ['"a" is there twice']],
  ])('of %j keeps %j, and says why', (written, lines, faults) => {
    expect(read(written)).toEqual({ lines, faults });
  });
});
