import { describe, expect, it } from 'vitest';
import { expand, fold, NodesetError } from './nodeset';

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
});
