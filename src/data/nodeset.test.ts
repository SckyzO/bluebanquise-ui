import { describe, expect, it } from 'vitest';
import {
  countedNames,
  expand,
  expandBounded,
  fold,
  namesText,
  NodesetError,
  NODESET_TEXT_MAX,
  readNodeset,
  shortSets,
} from './nodeset';

describe('expand', () => {
  it('expands ranges and single numbers, keeping the zero padding', () => {
    expect(expand('c[001-004,010]')).toEqual(['c001', 'c002', 'c003', 'c004', 'c010']);
  });

  it('expands a list of elements, with or without brackets', () => {
    expect(expand('mds[1-2],io[01-02],login3')).toEqual(['mds1', 'mds2', 'io01', 'io02', 'login3']);
  });

  it('expands every bracket of an element', () => {
    expect(expand('r[1-2]n[1-2]')).toEqual(['r1n1', 'r1n2', 'r2n1', 'r2n2']);
  });

  it('refuses a reversed range', () => {
    expect(() => expand('c[010-001]')).toThrow(NodesetError);
  });

  it('refuses a number beyond the safe integer range, instead of looping on it', () => {
    expect(() => expand('c[100000000000000000000-100000000000000000000]')).toThrow(NodesetError);
    expect(() => expand('c[1-100000000000000000000]')).toThrow(NodesetError);
  });

  it('refuses a bracket whose ranges add up to more than the limit', () => {
    const inner = Array<string>(1000).fill('1-10000').join(',');
    expect(() => expand(`c[${inner}]`)).toThrow(/^The bracket has more than/);
  });

  it('refuses an unclosed bracket', () => {
    expect(() => expand('c[001-')).toThrow(NodesetError);
  });

  it.each(['', 'c1,,c2', 'c[]', 'c[a-b]', 'c[1-2-3]', 'c]1[', 'c[1[2]]', 'c[1-100000]'])(
    'refuses %j with a readable message',
    (ns) => {
      expect(() => expand(ns)).toThrow(NodesetError);
      try {
        expand(ns);
      } catch (e) {
        expect((e as Error).message).toMatch(/\S/);
      }
    }
  );
});

describe('fold', () => {
  it('folds consecutive numbers into ranges', () => {
    expect(fold(['c001', 'c002', 'c003', 'c010'])).toBe('c[001-003,010]');
  });

  it('keeps one name alone and names without a number as they are', () => {
    expect(fold(['g042'])).toBe('g042');
    expect(fold(['c002', 'mg', 'c001'])).toBe('c[001-002],mg');
  });

  it('is the inverse of expand', () => {
    const names = expand('c[001-384],g[001-064],mds[1-2],io[01-24]');
    expect(expand(fold(names))).toEqual(names);
  });

  // A body may hold one: read digit by digit, not once from each.
  it('reads a long name at once', () => {
    const name = `${'1'.repeat(190_000)}x`;
    const asked = performance.now();
    expect(fold([name, 'c2', 'c1'])).toBe(`${name},c[1-2]`);
    expect(performance.now() - asked).toBeLessThan(1000);
  });

  it('keeps a name whose number is beyond the safe integer range as it is', () => {
    // As a number, 2^53 + 1 reads as 2^53: another name.
    expect(fold(['n9007199254740993'])).toBe('n9007199254740993');
    const names = ['n9007199254740993', 'n9007199254740992', 'c1', 'c2'];
    expect(expand(fold(names))).toEqual(names);
    expect(fold(['n9007199254740993', 'n9007199254740993'])).toBe('n9007199254740993');
    // The last safe one still folds, zero padding or not.
    expect(fold(['n9007199254740990', 'n9007199254740991'])).toBe(
      'n[9007199254740990-9007199254740991]'
    );
    expect(fold(['n00000000000000000001', 'n00000000000000000002'])).toBe(
      'n[00000000000000000001-00000000000000000002]'
    );
  });
});

describe('the size of what expand builds', () => {
  const heavy = `c[1-10000]${'1'.repeat(1000)}a1`;

  it('refuses a set whose names would fill megabytes, though it is under the text cap', () => {
    expect(heavy.length).toBeLessThan(NODESET_TEXT_MAX);
    expect(() => expand(heavy)).toThrow(NodesetError);
  });

  it('expandBounded refuses a text over the cap before reading it', () => {
    const chain = `c[1-10000]${'[1]'.repeat(800)}`;
    expect(chain.length).toBeGreaterThan(NODESET_TEXT_MAX);
    expect(() => expandBounded(chain)).toThrow(NodesetError);
    expect(expandBounded('c[001-003]')).toEqual(['c001', 'c002', 'c003']);
  });
});

describe('the most hosts of a set', () => {
  it.each([
    ['c[00001-20000]', 20_000],
    ['compute-[00001-20000]', 20_000],
    ['c[00001-30000]', 30_000],
  ])('takes %s', (text, count) => {
    const names = expand(text);
    expect(names).toHaveLength(count);
    expect(fold(names)).toBe(text);
  });

  it.each([
    ['c[00001-30001]', 'The range 00001-30001 has more than 30000 hosts'],
    ['c[00001-15000],d[00001-15001]', 'The node set has more than 30000 hosts'],
    ['node-of-rack-[00001-30000]', 'The node set has names that are too long'],
  ])('refuses %s', (text, message) => {
    expect(() => expand(text)).toThrow(new NodesetError(message));
  });
});

describe('readNodeset', () => {
  it('gives the hosts of a set, and none for a text with nothing in it', () => {
    expect(readNodeset('c[001-003]')).toEqual({ hosts: ['c001', 'c002', 'c003'] });
    expect(readNodeset(' ')).toEqual({ hosts: [] });
  });

  it('says why a text is no set', () => {
    expect(readNodeset('c[001-')).toEqual({ error: '"[" not closed in "c[001-"' });
  });

  it('says that a set is too long for a link', () => {
    expect(readNodeset(`c[${'1,'.repeat(NODESET_TEXT_MAX / 2)}1]`)).toEqual({
      error: `A node set is at most ${NODESET_TEXT_MAX} characters`,
    });
  });
});

describe('namesText', () => {
  it('says a set that is short, and three names and a count for a long one', () => {
    const odd = (n: number) => Array.from({ length: n }, (_, i) => `c${2 * i + 101}`);
    expect(namesText(expand('c[001-488]'))).toBe('c[001-488]');
    expect(namesText(odd(14))).toBe(fold(odd(14)));
    expect(namesText(odd(147))).toBe('c[101,103,105] and 144 more');
  });
});

describe('countedNames', () => {
  it('names one node, and counts more, with a set that stays short', () => {
    const odd = Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`);
    expect(countedNames(['c017'])).toBe('c017');
    expect(countedNames(['c001', 'c002'])).toBe('2 nodes (c[001-002])');
    expect(countedNames(odd)).toBe('147 nodes (c[101,103,105] and 144 more)');
  });
});

describe('shortSets', () => {
  const odd = (n: number) => fold(Array.from({ length: n }, (_, i) => `c${2 * i + 101}`));

  it('cuts the long sets of a text, and leaves the rest of it', () => {
    expect(shortSets(`failed on ${odd(147)}`)).toBe('failed on c[101,103,105] and 144 more');
    expect(shortSets(`Grouped (rack="r01"): ${odd(147)}, 10.0.0.1:9100`)).toBe(
      'Grouped (rack="r01"): c[101,103,105] and 144 more, 10.0.0.1:9100'
    );
    expect(shortSets('failed on c[001-488]')).toBe('failed on c[001-488]');
  });

  it('cuts a set longer than a link can hold', () => {
    expect(odd(700).length).toBeGreaterThan(NODESET_TEXT_MAX);
    expect(shortSets(odd(700))).toBe('c[101,103,105] and 697 more');
  });

  it('leaves a long word that is no set', () => {
    for (const word of [`https://${'a'.repeat(100)}`, `/var/lib[${'x'.repeat(100)}]`]) {
      expect(shortSets(`see ${word}`)).toBe(`see ${word}`);
    }
  });
});
