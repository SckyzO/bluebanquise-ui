import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { SparkAxis } from './SparkAxis';

const points = [{ t: Date.UTC(2026, 11, 14, 14, 0) }, { t: Date.UTC(2026, 11, 14, 14, 30) }];

const axis = (times: 'local' | 'utc', pausedAt: number | null) =>
  render(
    <PreferencesContext
      value={{
        preferences: { ...DEFAULT_PREFERENCES, times },
        setPreference: () => {},
        appearance: DEFAULT_APPEARANCE,
        setAppearance: () => {},
      }}
    >
      <SparkAxis points={points} pausedAt={pausedAt} />
    </PreferencesContext>
  );

describe('SparkAxis', () => {
  it('a paused sparkline\'s end reads "14:30:00 UTC" in UTC; a live one reads "now"', () => {
    const paused = axis('utc', points[1]!.t);
    expect(screen.getByText('14:30:00 UTC')).toBeInTheDocument();
    paused.unmount();
    axis('utc', null);
    expect(screen.getByText('now')).toBeInTheDocument();
    expect(screen.queryByText(/UTC/)).not.toBeInTheDocument();
  });
});
