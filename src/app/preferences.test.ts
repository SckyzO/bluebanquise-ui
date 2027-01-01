import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetLook } from '../components/nodeMapStyle';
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
    const charts = { defaultRange: '6h' };
    const savedFilters = [
      { id: '1', page: 'logs', name: 'Errors', search: 'level=error', createdAt: 7 },
    ] as const;
    savePreferences({
      version: 1,
      times: 'utc',
      notifications,
      keyboard,
      charts,
      savedFilters,
      whatHappened: 'actions',
      news: 'banner',
      nodeMapStyle: null,
    });
    expect(loadPreferences()).toEqual({
      version: 1,
      times: 'utc',
      notifications,
      keyboard,
      charts,
      savedFilters,
      whatHappened: 'actions',
      news: 'banner',
      nodeMapStyle: null,
    });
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

  it('the Charts default range is 30m, and a record saved before the slice gets it', () => {
    expect(DEFAULT_PREFERENCES.charts).toEqual({ defaultRange: '30m' });
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc' }));
    expect(loadPreferences().charts).toEqual({ defaultRange: '30m' });
  });

  it('keeps a known default range, and defaults an unknown one', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, charts: { defaultRange: '7d' } }));
    expect(loadPreferences().charts).toEqual({ defaultRange: '7d' });
    for (const charts of [{ defaultRange: '3w' }, { defaultRange: 6 }, 'x', null, []]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, charts }));
      expect(loadPreferences().charts).toEqual({ defaultRange: '30m' });
    }
  });

  it('has no saved filter by default, and a record saved before the slice gets none', () => {
    expect(DEFAULT_PREFERENCES.savedFilters).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc' }));
    expect(loadPreferences().savedFilters).toEqual([]);
  });

  it('keeps the valid saved filters and drops the others', () => {
    const good = {
      id: '1',
      page: 'alerts',
      name: 'Critical',
      search: 'severity=critical',
      createdAt: 5,
    };
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 1,
        savedFilters: [
          good,
          { ...good, id: '2', page: 'slurm' },
          { ...good, id: '3', name: '' },
          { ...good, id: '4', name: 'x'.repeat(61) },
          { ...good, id: '5', search: 4 },
          { ...good, id: '6', createdAt: 'now' },
          { ...good, id: 7 },
          { ...good, id: '1', name: 'Same id' },
          { ...good, id: '8', name: 'critical' },
          'nope',
          null,
        ],
      })
    );
    expect(loadPreferences().savedFilters).toEqual([good]);
    for (const savedFilters of ['x', { a: 1 }, null, 3]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, savedFilters }));
      expect(loadPreferences().savedFilters).toEqual([]);
    }
  });

  it('keeps 50 saved filters per page at most', () => {
    const many = Array.from({ length: 52 }, (_, i) => ({
      id: `${i}`,
      page: 'hosts',
      name: `f${i}`,
      search: '',
      createdAt: i,
    }));
    localStorage.setItem(KEY, JSON.stringify({ version: 1, savedFilters: many }));
    expect(loadPreferences().savedFilters).toHaveLength(50);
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
    expect(() => {
      (loadPreferences().savedFilters as unknown[]).push({});
    }).toThrow();
    expect(DEFAULT_PREFERENCES.savedFilters).toEqual([]);
  });

  it('reads whatHappened, and anything else as all', () => {
    for (const only of ['all', 'actions'] as const) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, whatHappened: only }));
      expect(loadPreferences().whatHappened).toBe(only);
    }
    for (const bad of ['x', '', null, true, 1, ['all'], {}]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, whatHappened: bad }));
      expect(loadPreferences().whatHappened).toBe('all');
    }
    expect(DEFAULT_PREFERENCES.whatHappened).toBe('all');
  });

  it('reads where the news shows, and anything else as the counter', () => {
    for (const news of ['counter', 'banner', 'bell'] as const) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, news }));
      expect(loadPreferences().news).toBe(news);
    }
    for (const bad of ['top', '', null, true, 1, ['bell'], {}, undefined]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc', news: bad }));
      expect(loadPreferences()).toMatchObject({ news: 'counter', times: 'utc' });
    }
    expect(DEFAULT_PREFERENCES.news).toBe('counter');
  });

  it('drops the row count of the old Recent actions, and keeps the rest', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc', recentActions: 20 }));
    const loaded = loadPreferences();
    expect(loaded.times).toBe('utc');
    savePreferences(loaded);
    expect(localStorage.getItem(KEY)).toContain('"times":"utc"');
    expect(localStorage.getItem(KEY)).not.toContain('recentActions');
  });

  it('preferences stored without it read all and keep the rest', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, times: 'utc', keyboard: { single: false } })
    );
    const loaded = loadPreferences();
    expect(loaded.whatHappened).toBe('all');
    expect(loaded.times).toBe('utc');
    expect(loaded.keyboard.single).toBe(false);
    expect(loaded.version).toBe(1);
  });

  it('defaults nodeMapStyle to null', () => {
    expect(DEFAULT_PREFERENCES.nodeMapStyle).toBeNull();
    expect(loadPreferences().nodeMapStyle).toBeNull();
  });

  it('loads a stored nodeMapStyle through its validation', () => {
    const style = {
      preset: 'colorblind',
      states: { power: { on: { intent: 'violet', fill: 'bogus', shape: 'square' } } },
    };
    localStorage.setItem(KEY, JSON.stringify({ version: 1, nodeMapStyle: style }));
    const loaded = loadPreferences().nodeMapStyle;
    expect(loaded?.preset).toBe('colorblind');
    expect(loaded?.states.power?.on?.intent).toBe('violet');
    expect(loaded?.states.power?.on?.shape).toBe('square');
    // the bad fill takes the preset's fill
    expect(loaded?.states.power?.on?.fill).toBe(presetLook('colorblind', 'power', 'ok').fill);
  });

  it('a nodeMapStyle that is not an object gives null, and the other fields stay', () => {
    for (const bad of ['shapes', 7, true, [1], null]) {
      localStorage.setItem(KEY, JSON.stringify({ version: 1, times: 'utc', nodeMapStyle: bad }));
      const loaded = loadPreferences();
      expect(loaded.nodeMapStyle).toBeNull();
      expect(loaded.times).toBe('utc');
    }
  });
});
