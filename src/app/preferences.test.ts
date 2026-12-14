import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, loadPreferences, savePreferences } from './preferences';

const KEY = 'bbui.preferences';

describe('preferences', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('loads the defaults when nothing is stored', () => {
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(DEFAULT_PREFERENCES.times).toBe('local');
  });

  it('keeps each valid field and defaults each invalid one', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'mars' }));
    expect(loadPreferences().times).toBe('local');
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc' }));
    expect(loadPreferences().times).toBe('utc');
  });

  it('loads the defaults from corrupt JSON', () => {
    localStorage.setItem(KEY, '{');
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('loads the defaults when localStorage.getItem throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('does not throw when localStorage.setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => savePreferences(DEFAULT_PREFERENCES)).not.toThrow();
  });

  it('ignores unknown fields and a wrong version', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 7, times: 'utc', extra: true }));
    expect(loadPreferences()).toEqual({ version: 1, times: 'utc' });
  });

  it('round-trips a saved value', () => {
    savePreferences({ version: 1, times: 'utc' });
    expect(loadPreferences().times).toBe('utc');
  });

  it('the defaults cannot be changed by a caller', () => {
    expect(() => {
      (loadPreferences() as { times: string }).times = 'utc';
    }).toThrow();
    expect(DEFAULT_PREFERENCES.times).toBe('local');
  });
});
