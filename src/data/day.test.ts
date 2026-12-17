import { describe, expect, it } from 'vitest';
import { fromWallClock, startOfDay, wallClock } from './day';

const HOUR = 3_600_000;

describe('startOfDay', () => {
  it('midnight of one instant in UTC and in Asia/Tokyo', () => {
    // 20:00 UTC on 11 December is 05:00 on 12 December in Tokyo (UTC+9).
    const t = Date.UTC(2026, 11, 11, 20, 0, 0, 123);
    expect(startOfDay(t, 'UTC')).toBe(Date.UTC(2026, 11, 11));
    expect(startOfDay(t, 'Asia/Tokyo')).toBe(Date.UTC(2026, 11, 11, 15));
    // Midnight is the start of its own day.
    expect(startOfDay(Date.UTC(2026, 11, 11), 'UTC')).toBe(Date.UTC(2026, 11, 11));
  });

  it('an entry at 23:50 yesterday in the chosen zone is not today', () => {
    // 23:00 UTC on 11 December is 08:00 on 12 December in Tokyo. An entry at 23:50 on 11 December
    // in Tokyo, 14:50 UTC, is today in UTC and yesterday in Tokyo: only the zone tells them apart.
    const now = Date.UTC(2026, 11, 11, 23);
    const entry = Date.UTC(2026, 11, 11, 14, 50);
    expect(entry).toBeGreaterThanOrEqual(startOfDay(now, 'UTC'));
    expect(entry).toBeLessThan(startOfDay(now, 'Asia/Tokyo'));
  });

  it('finds midnight across a change of daylight saving time', () => {
    // Paris moves to summer time on 29 March 2026 at 02:00: midnight was still UTC+1.
    const noon = Date.UTC(2026, 2, 29, 10);
    expect(startOfDay(noon, 'Europe/Paris')).toBe(Date.UTC(2026, 2, 28, 23));
    // And back to winter time on 25 October: midnight was UTC+2, the evening is UTC+1.
    const evening = Date.UTC(2026, 9, 25, 20);
    expect(startOfDay(evening, 'Europe/Paris')).toBe(Date.UTC(2026, 9, 24, 22));
    expect(startOfDay(evening, 'Europe/Paris') + 25 * HOUR).toBe(Date.UTC(2026, 9, 25, 23));
  });
});

describe('fromWallClock', () => {
  it('is the time a wall clock of the zone stands for, the inverse of wallClock', () => {
    const wall = Date.UTC(2026, 11, 12, 8, 30);
    expect(fromWallClock(wall, 'UTC')).toBe(wall);
    // Tokyo is 9 hours ahead.
    expect(fromWallClock(wall, 'Asia/Tokyo')).toBe(Date.UTC(2026, 11, 11, 23, 30));
    const t = Date.UTC(2026, 6, 14, 13, 5);
    expect(fromWallClock(wallClock(t, 'Europe/Paris'), 'Europe/Paris')).toBe(t);
  });

  it('keeps the offset of its own day across a change of daylight saving time', () => {
    // Paris: UTC+1 before 28 March 2027 at 02:00, UTC+2 after.
    expect(fromWallClock(Date.UTC(2027, 2, 28, 1, 30), 'Europe/Paris')).toBe(
      Date.UTC(2027, 2, 28, 0, 30)
    );
    expect(fromWallClock(Date.UTC(2027, 2, 28, 4, 0), 'Europe/Paris')).toBe(
      Date.UTC(2027, 2, 28, 2, 0)
    );
  });
});
