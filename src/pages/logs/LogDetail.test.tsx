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
  it('the drawer says "Time in UTC" in UTC, nothing in Local', () => {
    const utc = drawer('utc');
    expect(screen.getByText('Time in UTC')).toBeInTheDocument();
    utc.unmount();
    drawer('local');
    expect(screen.queryByText('Time in UTC')).not.toBeInTheDocument();
  });
});
