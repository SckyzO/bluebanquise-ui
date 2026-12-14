import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useTimeRange } from './timeRangeContext';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { DEFAULT_APPEARANCE } from './appearance';
import { DEFAULT_PREFERENCES } from './preferences';
import { PreferencesContext } from './preferencesContext';
import { RANGES } from './timeRange';
import { TimeRangeProvider } from './TimeRangeProvider';

function Page({ name }: { name: string }) {
  const [paused, setPaused] = useState(false);
  const navigate = useNavigate();
  return (
    <section aria-label={name}>
      <TimeRangeControls paused={paused} onPaused={setPaused} />
      <button onClick={() => void navigate(name === 'a' ? '/b' : '/a')}>go</button>
      <button onClick={() => void navigate('/b?range=5m')}>link</button>
      <button onClick={() => void navigate('/c?state=firing')}>reader</button>
      <output data-testid="search">{useLocation().search}</output>
    </section>
  );
}

// A page that only reads the range, as the Alerts and Hosts pages do through SavedFilters.
function Reader() {
  const { range } = useTimeRange();
  return (
    <section aria-label="c">
      <output data-testid="range">{range}</output>
      <output data-testid="search">{useLocation().search}</output>
    </section>
  );
}

function mount(url: string, defaultRange = '30m', wrap = (n: ReactNode) => n) {
  return render(
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, charts: { defaultRange } },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <TimeRangeProvider>
        <MemoryRouter initialEntries={[url]}>
          {wrap(
            <Routes>
              <Route path="/a" element={<Page key="a" name="a" />} />
              <Route path="/b" element={<Page key="b" name="b" />} />
              <Route path="/c" element={<Reader />} />
            </Routes>
          )}
        </MemoryRouter>
      </TimeRangeProvider>
    </PreferencesContext>
  );
}

const select = () => screen.getByRole('combobox', { name: 'Time range' });

describe('the shared time range', () => {
  it('offers 5m, 15m, 30m, 1h, 6h, 24h and 7d', () => {
    expect(RANGES.map((r) => r.value)).toEqual(['5m', '15m', '30m', '1h', '6h', '24h', '7d']);
  });

  it('the URL wins, then the session pick, then the default', () => {
    mount('/a?range=1h', '6h');
    expect(select()).toHaveValue('1h');
    fireEvent.change(select(), { target: { value: '24h' } });
    expect(select()).toHaveValue('24h');
    // A page opened without a parameter takes the pick; one opened with a parameter takes that.
    fireEvent.click(screen.getByText('go'));
    expect(select()).toHaveValue('24h');
    fireEvent.click(screen.getByText('link'));
    expect(select()).toHaveValue('5m');
  });

  it('?range=3w falls back', () => {
    mount('/a?range=3w', '6h');
    expect(select()).toHaveValue('6h');
  });

  it('a pick on one page is the range of the next page without a parameter', () => {
    mount('/a');
    fireEvent.change(select(), { target: { value: '7d' } });
    expect(screen.getByTestId('search')).toHaveTextContent('?range=7d');
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByRole('region', { name: 'b' })).toBeInTheDocument();
    expect(select()).toHaveValue('7d');
  });

  it('a range that arrives in the URL becomes the range of the session', () => {
    mount('/a?range=1h');
    expect(select()).toHaveValue('1h');
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByRole('region', { name: 'b' })).toBeInTheDocument();
    expect(select()).toHaveValue('1h');
  });

  it('writes the pick into the URL of a page reached without one', () => {
    mount('/a');
    fireEvent.change(select(), { target: { value: '6h' } });
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByRole('region', { name: 'b' })).toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('?range=6h');
    // A fresh mount of that URL shows the same range.
    cleanup();
    mount('/b?range=6h');
    expect(select()).toHaveValue('6h');
  });

  it('reading the range on a page without the controls never writes the URL', () => {
    mount('/a');
    fireEvent.change(select(), { target: { value: '6h' } });
    fireEvent.click(screen.getByText('reader'));
    expect(screen.getByTestId('range')).toHaveTextContent('6h');
    expect(screen.getByTestId('search')).toHaveTextContent(/^\?state=firing$/);
  });

  it('never writes the default into the URL', () => {
    mount('/a', '6h');
    expect(screen.getByTestId('search')).toHaveTextContent('');
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByTestId('search')).toHaveTextContent('');
  });

  it('keeps the other parameters of the page when it writes the range', () => {
    mount('/a?alert=x');
    fireEvent.change(select(), { target: { value: '1h' } });
    expect(new URLSearchParams(screen.getByTestId('search').textContent!).get('alert')).toBe('x');
  });

  it('the pause does not carry to another page', () => {
    mount('/a');
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('go'));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('the Charts default applies to a fresh session', () => {
    mount('/a', '6h');
    expect(select()).toHaveValue('6h');
    expect(select()).toHaveDisplayValue('Last 6 hours');
  });
});
