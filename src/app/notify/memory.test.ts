import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadNotified, rememberNotified } from './memory';

const DAY = 86_400_000;

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('notification memory', () => {
  it('remembers keys across loads', () => {
    rememberNotified(['a@1', 'b@2'], 1000);
    rememberNotified(['c@3'], 2000);
    expect(loadNotified(3000)).toEqual(new Set(['a@1', 'b@2', 'c@3']));
  });

  it('prunes after 24 h', () => {
    rememberNotified(['old@1'], 1000);
    rememberNotified(['new@2'], 1000 + DAY - 1);
    expect(loadNotified(1000 + DAY + 1)).toEqual(new Set(['new@2']));
  });

  it('survives a throwing localStorage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => rememberNotified(['a@1'], 1)).not.toThrow();
    expect(loadNotified(1)).toEqual(new Set());
  });

  it('starts empty on corrupt storage', () => {
    localStorage.setItem('bbui.notified', '{nope');
    expect(loadNotified(1)).toEqual(new Set());
    localStorage.setItem('bbui.notified', '[1]');
    expect(loadNotified(1)).toEqual(new Set());
  });

  it('a re-fired alert has a new key', () => {
    rememberNotified(['fp1@1000'], 1000);
    expect(loadNotified(2000).has('fp1@5000')).toBe(false);
  });
});
