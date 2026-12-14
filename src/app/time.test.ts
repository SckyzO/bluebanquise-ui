import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatClock, timeZoneOf } from './time';

describe('the time zone preference', () => {
  it('formats a clock time in UTC', () => {
    expect(formatClock(Date.UTC(2026, 11, 14, 8, 5, 9), 'UTC')).toBe('08:05:09');
  });

  it('leaves the zone to the browser for local', () => {
    expect(timeZoneOf('local')).toBeUndefined();
    expect(timeZoneOf('utc')).toBe('UTC');
  });
});

describe('formatClock cost', () => {
  afterEach(() => vi.restoreAllMocks());

  it('builds one formatter per zone, not one per call', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    for (let i = 0; i < 50; i++) {
      formatClock(i * 1000, 'Europe/Paris');
      formatClock(i * 1000, undefined);
    }
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
