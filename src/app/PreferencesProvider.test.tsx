import { applyAppearance } from '@sckyzo/cosmos-react';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';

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
  const { preferences, setPreference, setAppearance } = usePreferences();
  return (
    <>
      <p>times:{preferences.times}</p>
      <button type="button" onClick={() => setPreference('times', 'utc')}>
        utc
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
      version: 1,
      times: 'utc',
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
