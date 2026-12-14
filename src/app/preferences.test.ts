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
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 7, times: 'utc', extra: true, notifications: { extra: 1 } })
    );
    expect(loadPreferences()).toEqual({ ...DEFAULT_PREFERENCES, times: 'utc' });
  });

  it('round-trips a saved value', () => {
    const notifications = { browser: true, sound: true, from: 'warning', group: false } as const;
    const keyboard = { single: false };
    savePreferences({ version: 1, times: 'utc', notifications, keyboard });
    expect(loadPreferences()).toEqual({ version: 1, times: 'utc', notifications, keyboard });
  });

  it('notifications are off by default, from critical, grouped', () => {
    expect(DEFAULT_PREFERENCES.notifications).toEqual({
      browser: false,
      sound: false,
      from: 'critical',
      group: true,
    });
  });

  it('a record saved before the notifications slice gets its defaults', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc' }));
    expect(loadPreferences().notifications).toEqual(DEFAULT_PREFERENCES.notifications);
  });

  it('each invalid notifications field falls back on its own', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        notifications: { browser: true, sound: 'yes', from: 'info', group: false },
      })
    );
    expect(loadPreferences().notifications).toEqual({
      browser: true,
      sound: false,
      from: 'critical',
      group: false,
    });
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        notifications: { browser: 1, sound: true, from: 'warning', group: null },
      })
    );
    expect(loadPreferences().notifications).toEqual({
      browser: false,
      sound: true,
      from: 'warning',
      group: true,
    });
  });

  it('a notifications slice that is not an object loads the defaults', () => {
    for (const notifications of ['on', [true], null, 3]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc', notifications }));
      expect(loadPreferences()).toEqual({ ...DEFAULT_PREFERENCES, times: 'utc' });
    }
  });

  it('single-key shortcuts are on by default', () => {
    expect(DEFAULT_PREFERENCES.keyboard).toEqual({ single: true });
  });

  it('a record saved before the keyboard slice gets its defaults', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc' }));
    expect(loadPreferences().keyboard).toEqual({ single: true });
  });

  it('keeps a valid keyboard switch, and defaults an invalid one', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, keyboard: { single: false } }));
    expect(loadPreferences().keyboard).toEqual({ single: false });
    for (const keyboard of [{ single: 'no' }, { single: 0 }, 'off', null, [false]]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, keyboard }));
      expect(loadPreferences().keyboard).toEqual({ single: true });
    }
  });

  it('the defaults cannot be changed by a caller', () => {
    expect(() => {
      (loadPreferences() as { times: string }).times = 'utc';
    }).toThrow();
    expect(DEFAULT_PREFERENCES.times).toBe('local');
    expect(() => {
      (loadPreferences().notifications as { sound: boolean }).sound = true;
    }).toThrow();
    expect(DEFAULT_PREFERENCES.notifications.sound).toBe(false);
    expect(() => {
      (loadPreferences().keyboard as { single: boolean }).single = false;
    }).toThrow();
    expect(DEFAULT_PREFERENCES.keyboard.single).toBe(true);
  });
});
