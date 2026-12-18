import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_KEY, loadAvatar, saveAvatar, useAvatar } from './avatar';

const PHOTO = 'data:image/jpeg;base64,AAAA';

describe('avatar', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('saves a photo, and null removes it', () => {
    const { result } = renderHook(() => useAvatar());
    expect(result.current).toBeNull();
    act(() => {
      expect(saveAvatar(PHOTO)).toBe(true);
    });
    expect(result.current).toBe(PHOTO);
    expect(localStorage.getItem(AVATAR_KEY)).toBe(PHOTO);
    act(() => {
      expect(saveAvatar(null)).toBe(true);
    });
    expect(result.current).toBeNull();
    expect(localStorage.getItem(AVATAR_KEY)).toBeNull();
  });

  it('reads a getItem that throws as no photo', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadAvatar()).toBeNull();
    const { result } = renderHook(() => useAvatar());
    expect(result.current).toBeNull();
  });

  it('returns false from a setItem that throws and keeps the previous photo', () => {
    saveAvatar(PHOTO);
    const { result } = renderHook(() => useAvatar());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    act(() => {
      expect(saveAvatar('data:image/jpeg;base64,BBBB')).toBe(false);
    });
    expect(result.current).toBe(PHOTO);
    expect(loadAvatar()).toBe(PHOTO);
  });

  it('follows a storage event for the key from another tab', () => {
    const { result } = renderHook(() => useAvatar());
    localStorage.setItem(AVATAR_KEY, PHOTO);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: AVATAR_KEY }));
    });
    expect(result.current).toBe(PHOTO);
  });

  it('ignores another key, and follows localStorage.clear() from another tab', () => {
    localStorage.setItem(AVATAR_KEY, PHOTO);
    const { result } = renderHook(() => useAvatar());
    expect(result.current).toBe(PHOTO);
    localStorage.removeItem(AVATAR_KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bbui.other' }));
    });
    expect(result.current).toBe(PHOTO);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current).toBeNull();
  });
});
