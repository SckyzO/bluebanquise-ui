import { describe, expect, it } from 'vitest';
import {
  addWidget,
  arrange,
  firstForms,
  joinsLast,
  moveLine,
  moveWidget,
  placesLeft,
  readForms,
  readLines,
  shownLines,
  swapWidget,
  takeOff,
  withOthers,
  type Step,
} from './widgetLines';

const small = { places: 1 } as const;
const INFO = { large: { places: 2 }, a: small, b: small, c: small, d: small, e: small } as const;
type Id = keyof typeof INFO;
/** "large a | b" */
const parse = (text: string): Id[][] =>
  text === '' ? [] : text.split(' | ').map((line) => line.split(' ') as Id[]);
const print = (lines: readonly (readonly Id[])[]) =>
  lines.map((line) => line.join(' ')).join(' | ');

describe('arrange', () => {
  // Places of the widgets, places of a row, then the share of its row that each widget takes.
  it.each<[number[], 1 | 2 | 4, string[]]>([
    [[1], 4, ['1/1']],
    [[2], 4, ['2/2']],
    [[1, 1], 4, ['1/2', '1/2']],
    [[2, 1], 4, ['3/5', '2/5']],
    [[1, 2], 4, ['2/5', '3/5']],
    [[1, 1, 1], 4, ['1/3', '1/3', '1/3']],
    [[2, 1, 1], 4, ['2/4', '1/4', '1/4']],
    [[1, 1, 1, 1], 4, ['1/4', '1/4', '1/4', '1/4']],

    [[1], 2, ['1/1']],
    [[2, 1], 2, ['2/2', '1/1']],
    [[1, 1], 2, ['1/2', '1/2']],
    [[1, 1, 1], 2, ['1/2', '1/2', '1/1']],
    [[2, 1, 1], 2, ['2/2', '1/2', '1/2']],
    [[1, 2, 1], 2, ['1/1', '2/2', '1/1']],
    [[1, 1, 1, 1], 2, ['1/2', '1/2', '1/2', '1/2']],

    [[2, 1], 1, ['2/2', '1/1']],
    [[1, 1, 1, 1], 1, ['1/1', '1/1', '1/1', '1/1']],
  ])('puts %j on rows of %i', (line, perRow, shares) => {
    const cells = arrange(line, perRow);
    expect(cells.map(({ share, of }) => `${share}/${of}`)).toEqual(shares);
    // Alone on its row, a widget has the whole of it.
    for (const { share, of, inRow } of cells) expect(inRow === 1).toBe(share === of);
  });
});

describe('readLines', () => {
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

describe('the forms of the widgets', () => {
  const FORMS = {
    a: { places: 1, forms: { table: 'Table', bars: 'Bars' } },
    b: { places: 1, forms: { list: 'List', week: 'Week' } },
    c: small,
  } as const;

  it('start with the first of each', () => {
    expect(firstForms(FORMS)).toEqual({ a: 'table', b: 'list' });
  });

  it.each<[object, object, string[]]>([
    [{}, {}, []],
    [{ b: 'week' }, { b: 'week' }, []],
    [{ b: 'week', a: 'bars' }, { a: 'bars', b: 'week' }, []],
    [{ a: 'pie', b: 'week' }, { b: 'week' }, ['"a" is table or bars, not "pie"']],
    [{ a: null }, {}, ['"a" is table or bars, not null']],
    // A name that every object has is no form.
    [{ a: 'toString' }, {}, ['"a" is table or bars, not "toString"']],
    [{ c: 'bars', a: 'bars' }, { a: 'bars' }, ['"c" has one form']],
    [
      { disk: 'bars', toString: 'bars' },
      {},
      ['"disk" is not a widget', '"toString" is not a widget'],
    ],
  ])('reads %j', (written, forms, faults) => {
    expect(readForms(written as Record<string, unknown>, FORMS)).toEqual({ forms, faults });
  });
});

describe('a step of a widget', () => {
  it.each<[string, Id, Step, string]>([
    // In its line, it changes place with the next one.
    ['a b c', 'a', 1, 'b a c'],
    ['a b c', 'c', -1, 'a c b'],
    // At the end of its line, it goes on a line of its own, right after, or right before.
    ['a b | c', 'b', 1, 'a | b | c'],
    ['c | a b', 'a', -1, 'c | a | b'],
    ['large a', 'a', 1, 'large | a'],
    ['a b', 'a', -1, 'a | b'],
    // Alone, it joins the next line, at its near end.
    ['a | b c', 'a', 1, 'a b c'],
    ['b c | a', 'a', -1, 'b c a'],
    ['a | large', 'a', 1, 'a large'],
    ['a b | large', 'large', -1, 'a b large'],
    // Without room there, it passes that line.
    ['a | b c d e', 'a', 1, 'b c d e | a'],
    ['b c d e | a', 'a', -1, 'a | b c d e'],
    ['a b c | large', 'large', -1, 'large | a b c'],
    ['large | a b c | d', 'large', 1, 'a b c | large | d'],
    // With nowhere to go, it stays.
    ['a | b', 'a', -1, 'a | b'],
    ['a | b', 'b', 1, 'a | b'],
    ['a', 'a', 1, 'a'],
  ])('of %j, %s by %i, gives %j', (from, id, by, to) => {
    expect(print(moveWidget(parse(from), id, by, INFO))).toBe(to);
  });

  it('gives the same lines back with nowhere to go, and other ones with each step', () => {
    for (const text of ['a | b', 'large a | b c d', 'a b c d | e', 'large']) {
      const lines = parse(text);
      for (const id of lines.flat()) {
        for (const by of [-1, 1] as const) {
          const next = moveWidget(lines, id, by, INFO);
          expect(next === lines).toBe(print(next) === text);
        }
      }
    }
  });

  it('goes back with the opposite one, from every page of two lines', () => {
    const pages = [
      ...['a', 'a b', 'a b c', 'large', 'large a', 'a large b', 'large a b', 'a b c d'],
      ...['a | b', 'a b | c', 'a | b c d e', 'large | a b c', 'large a | b c', 'a b c | large d'],
      ...['a b | large', 'large a b | c d e', 'a b c d | large e'],
    ];
    for (const page of pages) {
      for (const id of parse(page).flat()) {
        for (const by of [-1, 1] as const) {
          const there = moveWidget(parse(page), id, by, INFO);
          if (print(there) === page) continue;
          const back = moveWidget(there, id, by === 1 ? -1 : 1, INFO);
          expect(print(back), `${id} by ${by} on ${page}`).toBe(page);
        }
      }
    }
  });

  it('leaves every widget once, on lines that have the room', () => {
    let lines = parse('large a | b c d e') as ReturnType<typeof moveWidget<Id>>;
    for (const id of ['a', 'b', 'large', 'e', 'c', 'large', 'd'] as const) {
      for (const by of [1, 1, -1, 1, 1, 1, -1, -1, -1, -1, -1] as const) {
        lines = moveWidget(lines, id, by, INFO);
        expect(lines.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'large']);
        expect(readLines(lines, INFO)).toEqual({ lines, faults: [] });
      }
    }
  });
});

it('moves a whole line, and not past an end', () => {
  const lines = parse('a b | large | c');
  expect(print(moveLine(lines, 0, 1))).toBe('large | a b | c');
  expect(print(moveLine(lines, 2, -1))).toBe('a b | c | large');
  expect(moveLine(lines, 0, -1)).toBe(lines);
  expect(moveLine(lines, 2, 1)).toBe(lines);
});

it.each<[string, Id, string]>([
  ['', 'a', 'a'],
  ['a', 'b', 'a b'],
  ['a b c', 'd', 'a b c d'],
  ['a b c d', 'e', 'a b c d | e'],
  ['a b c', 'large', 'a b c | large'],
  ['a b', 'large', 'a b large'],
  // Beside a large widget too, while there is a place.
  ['large', 'a', 'large a'],
  ['large a', 'b', 'large a b'],
  ['large a b', 'c', 'large a b | c'],
  ['a b c d | large', 'e', 'a b c d | large e'],
  ['large a | b', 'c', 'large a | b c'],
])('adds to %j the widget %s: %j', (from, id, to) => {
  expect(print(addWidget(parse(from), id, INFO))).toBe(to);
  expect(joinsLast(parse(from), id, INFO)).toBe(parse(to).length === parse(from).length);
});

it.each([
  ['a', 3],
  ['large a', 1],
  ['large a b', 0],
])('counts the places left on %j: %i', (line, left) => {
  expect(placesLeft(parse(line)[0]!, INFO)).toBe(left);
});

describe('a step of a widget where each has its row', () => {
  it.each<[string, Id, Step, string]>([
    ['a b c', 'a', 1, 'b a c'],
    // Over the end of a line, which keeps its number of widgets.
    ['large a | b', 'a', 1, 'large b | a'],
    ['large a | b', 'b', -1, 'large b | a'],
    ['a | large', 'a', 1, 'large | a'],
    // What does not fit any more goes on a line of its own, in the same order.
    ['a b c d | large', 'large', -1, 'a b c | large | d'],
    ['a b c d | large', 'd', 1, 'a b c | large | d'],
  ])('of %j, %s by %i, gives %j', (from, id, by, to) => {
    expect(print(swapWidget(parse(from), id, by, INFO))).toBe(to);
  });

  it('always changes the order, and is the same lines past an end', () => {
    for (const text of ['a | b', 'large a | b c d', 'a b c d | large e']) {
      const lines = parse(text);
      const order = lines.flat();
      for (const [at, id] of order.entries()) {
        for (const by of [-1, 1] as const) {
          const next = swapWidget(lines, id, by, INFO);
          const beside = order[at + by];
          if (beside === undefined) expect(next).toBe(lines);
          else expect(next.flat().indexOf(id)).toBe(at + by);
          expect(readLines(next, INFO)).toEqual({ lines: next, faults: [] });
        }
      }
    }
  });
});

it('takes a widget off, and the line that it leaves empty', () => {
  expect(print(takeOff(parse('large a | b'), 'a'))).toBe('large | b');
  expect(print(takeOff(parse('large a | b'), 'b'))).toBe('large a');
});

describe('the widgets that are not offered', () => {
  const offered = (...ids: Id[]) => {
    const set = new Set<Id>(ids);
    return (id: Id) => set.has(id);
  };

  it('are on no line, nor is a line of them alone', () => {
    expect(print(shownLines(parse('large a | b | c d'), offered('large', 'd')))).toBe('large | d');
  });

  it('go after the others, on as many lines as they need', () => {
    const lines = parse('a large b | c d | e');
    const is = offered('c');
    expect(print(withOthers(parse('c'), lines, is, INFO))).toBe('c | a large b | d e');
    expect(print(withOthers([], lines, is, INFO))).toBe('a large b | d e');
  });

  it('add nothing when there is none', () => {
    const lines = parse('a b');
    expect(print(withOthers(parse('b a'), lines, () => true, INFO))).toBe('b a');
  });
});
