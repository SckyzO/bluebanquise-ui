import { applyAppearance } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from './appearance';
import { PreferencesProvider } from './PreferencesProvider';
import { usePreferences } from './preferencesContext';
import { DEFAULT_PREFERENCES } from './preferences';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  applyAppearance: vi.fn(),
}));

function Reader() {
  const { preferences, setPreference, appearance, setAppearance } = usePreferences();
  return (
    <>
      <p>times:{preferences.times}</p>
      <p>accent:{appearance.accent}</p>
      <button type="button" onClick={() => setPreference('times', 'utc')}>
        utc
      </button>
      <p>group:{String(preferences.notifications.group)}</p>
      <button
        type="button"
        onClick={() => {
          // Three updaters in one event: each one reads what the one before left.
          for (let i = 0; i < 3; i++) {
            setPreference('notifications', (n) => ({ ...n, group: !n.group }));
          }
        }}
      >
        flip group three times
      </button>
      <button
        type="button"
        onClick={() => setAppearance({ ...DEFAULT_APPEARANCE, accent: 'teal' })}
      >
        teal
      </button>
    </>
  );
}

describe('PreferencesProvider', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.clearAllMocks());

  it('setPreference saves and re-renders readers', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    expect(screen.getByText('times:local')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'utc' }));
    expect(screen.getByText('times:utc')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}')).toEqual({
      ...DEFAULT_PREFERENCES,
      times: 'utc',
    });
  });

  it('setPreference takes an updater, which gets the value at the time it runs', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'flip group three times' }));
    expect(screen.getByText('group:false')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}')).toMatchObject({
      notifications: { group: false },
    });
  });

  it('setAppearance applies and saves under bbui.appearance', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'teal' }));
    const next = { ...DEFAULT_APPEARANCE, accent: 'teal' };
    expect(applyAppearance).toHaveBeenLastCalledWith(next);
    expect(JSON.parse(localStorage.getItem('bbui.appearance') ?? '{}')).toEqual(next);
  });

  it('follows another tab: a change of bbui.preferences reaches the readers', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    localStorage.setItem('bbui.preferences', JSON.stringify({ version: 1, times: 'utc' }));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bbui.preferences' }));
    });
    expect(screen.getByText('times:utc')).toBeInTheDocument();
  });

  it('follows another tab: a change of bbui.appearance is applied and read', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    const next = { ...DEFAULT_APPEARANCE, accent: 'teal' };
    localStorage.setItem('bbui.appearance', JSON.stringify(next));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bbui.appearance' }));
    });
    expect(screen.getByText('accent:teal')).toBeInTheDocument();
    expect(applyAppearance).toHaveBeenLastCalledWith(next);
  });

  it('ignores the storage events of other keys, and stops listening on unmount', () => {
    const { unmount } = render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    localStorage.setItem('bbui.preferences', JSON.stringify({ version: 1, times: 'utc' }));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bbui.sources' }));
    });
    expect(screen.getByText('times:local')).toBeInTheDocument();
    const remove = vi.spyOn(window, 'removeEventListener');
    unmount();
    expect(remove).toHaveBeenCalledWith('storage', expect.any(Function));
  });

  it('a reload does not write the record back with a different content', () => {
    render(
      <PreferencesProvider>
        <Reader />
      </PreferencesProvider>
    );
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const record = { ...DEFAULT_PREFERENCES, times: 'utc' };
    localStorage.setItem('bbui.preferences', JSON.stringify(record));
    set.mockClear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'bbui.preferences' }));
    });
    for (const [key, value] of set.mock.calls) {
      if (key === 'bbui.preferences') expect(JSON.parse(value)).toEqual(record);
    }
    set.mockRestore();
  });

  it('a reader outside the provider gets the defaults', () => {
    const { result } = renderHook(() => usePreferences());
    const seen = result.current;
    expect(seen.preferences).toEqual(DEFAULT_PREFERENCES);
    expect(seen.appearance).toEqual(DEFAULT_APPEARANCE);
    expect(() => seen.setPreference('times', 'utc')).toThrow(
      'usePreferences setters need a PreferencesProvider'
    );
    expect(() => seen.setAppearance(DEFAULT_APPEARANCE)).toThrow(
      'usePreferences setters need a PreferencesProvider'
    );
  });
});
