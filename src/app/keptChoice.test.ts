import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHOICE_KEYS, dropChoice, keepChoice, readChoice, useKeptChoice } from './keptChoice';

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

  it('is dropped, and a storage that throws on it is left alone', () => {
    keepChoice(KEY, 'table', 'auto/4');
    dropChoice(KEY);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => dropChoice(KEY)).not.toThrow();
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

describe('useKeptChoice', () => {
  const offered = ['cards', 'table'] as const;
  const show = () =>
    renderHook(({ key, site }) => useKeptChoice({ key, site, offered, start: 'cards' }), {
      initialProps: { key: KEY, site: 'auto/4' },
    });

  it('follows the key and the site setting it is given', () => {
    keepChoice('bbui.test.other', 'table', 'auto/4');
    const { result, rerender } = show();
    expect(result.current[0]).toBe('cards');
    rerender({ key: 'bbui.test.other', site: 'auto/4' });
    expect(result.current[0]).toBe('table');
    rerender({ key: 'bbui.test.other', site: 'auto/6' });
    expect(result.current[0]).toBe('cards');
  });

  it('changes the view when the storage throws', () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('denied');
      });
    }
    const { result } = show();
    act(() => result.current[1]('table'));
    expect(result.current[0]).toBe('table');
    act(() => result.current[1]('cards'));
    expect(result.current[0]).toBe('cards');
  });
});

// These keys are in the browsers of the people who use BBUI: a new name loses what they chose.
it('names the key of each view', () => {
  expect(CHOICE_KEYS).toEqual([
    'bbui.slurm.partitionsLayout',
    'bbui.map.overview',
    'bbui.map.slurm',
    'bbui.overview.look',
    'bbui.overview.cpuGpuTile',
    'bbui.overview.tilesColor',
    'bbui.overview.needsRows',
    'bbui.overview.map',
    'bbui.overview.widgets',
    'bbui.overview.form.queue',
    'bbui.overview.form.plans',
    'bbui.overview.form.storage',
    // No longer read, and removed with the others.
    'bbui.overview.alertsRed',
    'bbui.slurm.outOfProduction',
    'bbui.slurm.nodes',
    'bbui.alerts.groupBy',
  ]);
});
