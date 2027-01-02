import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { RANGES } from '../app/timeRange';
import { TimeRangeProvider } from '../app/TimeRangeProvider';
import { setWindowWidth } from '../test-window';
import { TimeRangeControls } from './TimeRangeControls';

function Bench() {
  const [paused, setPaused] = useState(false);
  return (
    <>
      <TimeRangeControls paused={paused} onPaused={setPaused} />
      <output data-testid="search">{useLocation().search}</output>
    </>
  );
}

function mount() {
  render(
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, charts: { defaultRange: '30m' } },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <TimeRangeProvider>
        <MemoryRouter initialEntries={['/a']}>
          <Bench />
        </MemoryRouter>
      </TimeRangeProvider>
    </PreferencesContext>
  );
}

const select = () => screen.getByRole('combobox', { name: 'Time range' });

describe('TimeRangeControls', () => {
  afterEach(cleanup);

  it('offers the seven ranges with their labels ("Last 24 hours")', () => {
    mount();
    const labels = within(select())
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(labels).toEqual(RANGES.map((r) => r.label));
    expect(labels).toHaveLength(7);
    expect(labels).toContain('Last 24 hours');
  });

  it('a range picked reaches the URL', () => {
    mount();
    fireEvent.change(select(), { target: { value: '6h' } });
    expect(select()).toHaveValue('6h');
    expect(new URLSearchParams(screen.getByTestId('search').textContent!).get('range')).toBe('6h');
  });

  it('Pause, then Resume', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('on a phone, Pause is its icon alone, with its name', () => {
    setWindowWidth(390);
    mount();
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause).toHaveTextContent('');
    fireEvent.click(pause);
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveTextContent('');
  });
});
