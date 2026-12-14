import { describe, expect, it } from 'vitest';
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
