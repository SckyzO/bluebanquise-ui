import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Config } from '../../config';
import { loadLayoutChoice, resolveLayout, saveLayoutChoice } from './partitionsLayout';

const KEY = 'bbui.slurm.partitionsLayout';
const site = (
  partitionsLayout: Config['slurm']['partitionsLayout'],
  partitionsCardsMax = 4
): Config['slurm'] => ({
  partitionsLayout,
  partitionsCardsMax,
  timeZone: null,
  outOfProduction: 'auto',
  nodesLayout: 'auto',
});

describe('resolveLayout', () => {
  it('auto shows cards up to the maximum and a table beyond', () => {
    expect(resolveLayout(site('auto'), 4, null)).toBe('cards');
    expect(resolveLayout(site('auto'), 5, null)).toBe('table');
  });

  it('cards and table win over the count', () => {
    expect(resolveLayout(site('cards'), 50, null)).toBe('cards');
    expect(resolveLayout(site('table'), 1, null)).toBe('table');
  });

  it('a choice wins over the site setting', () => {
    expect(resolveLayout(site('table'), 1, 'cards')).toBe('cards');
    expect(resolveLayout(site('auto'), 2, 'table')).toBe('table');
  });
});

describe('layout choice storage', () => {
  beforeEach(() => localStorage.clear());

  it('is null when nothing is stored', () => {
    expect(loadLayoutChoice(site('auto'))).toBeNull();
  });

  it('round-trips a saved choice', () => {
    saveLayoutChoice('table', site('auto'));
    expect(loadLayoutChoice(site('auto'))).toBe('table');
  });

  it('drops a choice saved under another site setting', () => {
    saveLayoutChoice('cards', site('auto'));
    expect(loadLayoutChoice(site('table'))).toBeNull();
    expect(loadLayoutChoice(site('auto', 6))).toBeNull();
  });

  it('falls back to the site setting on corrupt JSON', () => {
    localStorage.setItem(KEY, '{');
    expect(loadLayoutChoice(site('auto'))).toBeNull();
  });

  it('falls back to the site setting on an unknown layout', () => {
    localStorage.setItem(KEY, JSON.stringify({ layout: 'grid', site: 'auto/4' }));
    expect(loadLayoutChoice(site('auto'))).toBeNull();
  });

  it('falls back on a stored value of the wrong shape', () => {
    localStorage.setItem(KEY, '"table"');
    expect(loadLayoutChoice(site('auto'))).toBeNull();
    localStorage.setItem(KEY, 'null');
    expect(loadLayoutChoice(site('auto'))).toBeNull();
  });

  it('ignores unavailable storage on read and write', () => {
    const broken = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadLayoutChoice(site('auto'))).toBeNull();
    broken.mockRestore();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveLayoutChoice('cards', site('auto'))).not.toThrow();
    full.mockRestore();
  });
});
