import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { LogDetail } from './LogDetail';

const line = { id: 1, time: Date.UTC(2026, 11, 14, 14, 30), level: 'info', message: 'boot done' };

const drawer = (times: 'local' | 'utc') =>
  render(
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, times },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <LogDetail line={line} onClose={vi.fn()} onFilter={vi.fn()} />
    </PreferencesContext>
  );

describe('LogDetail', () => {
  it.each([
    ['utc', 'UTC'],
    ['local', undefined],
  ] as const)('the time names its zone (%s)', (times, timeZone) => {
    drawer(times);
    const zone = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
      .formatToParts(line.time)
      .find((part) => part.type === 'timeZoneName')!.value;
    expect(screen.getByText(/^Dec 14, 2026/).textContent.endsWith(` ${zone}`)).toBe(true);
    expect(screen.queryByText('Time in UTC')).not.toBeInTheDocument();
  });
});
