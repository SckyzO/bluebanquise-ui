import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHOICE_KEYS, keepChoice, readChoice } from './keptChoice';

const KEY = 'bbui.test.view';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('a kept choice', () => {
  it('is null when nothing is kept', () => {
    expect(readChoice(KEY, 'auto/4')).toBeNull();
  });

  it('is read back under its key and the site setting it was made on', () => {
    keepChoice(KEY, 'table', 'auto/4');
    expect(localStorage.getItem(KEY)).toBe('{"layout":"table","site":"auto/4"}');
    expect(readChoice(KEY, 'auto/4')).toBe('table');
    expect(readChoice(KEY, 'auto/6')).toBeNull();
    expect(readChoice('bbui.test.other', 'auto/4')).toBeNull();
  });

  it.each([
    ['corrupt JSON', '{'],
    ['null', 'null'],
    ['a text alone', '"table"'],
    ['a layout that is not a text', '{"layout":3,"site":"auto/4"}'],
    ['no site', '{"layout":"table"}'],
  ])('is null for %s', (_, stored) => {
    localStorage.setItem(KEY, stored);
    expect(readChoice(KEY, 'auto/4')).toBeNull();
  });

  it('is only lost when the storage throws', () => {
    keepChoice(KEY, 'table', 'auto/4');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(readChoice(KEY, 'auto/4')).toBeNull();
    expect(() => keepChoice(KEY, 'cards', 'auto/4')).not.toThrow();
  });
});

// These keys are in the browsers of the people who use BBUI: a new name loses what they chose.
it('names the key of each view', () => {
  expect(CHOICE_KEYS).toEqual(['bbui.slurm.partitionsLayout']);
});
