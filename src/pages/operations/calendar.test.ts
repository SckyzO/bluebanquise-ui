import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayKey, momentOf, mondayOf } from './calendar';

// The browser's zone: Paris, where daylight saving time ends on 25 October 2026 and starts on
// 29 March. Restored after each test.
const saved = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Paris';
});
afterEach(() => {
  if (saved === undefined) delete process.env.TZ;
  else process.env.TZ = saved;
});

describe('calendar days', () => {
  it('the day of a moment is the one the zone shows', () => {
    // 23:30 UTC on 13 December: past midnight in Paris and in Tokyo.
    const t = Date.UTC(2026, 11, 13, 23, 30);
    expect(dayKey(t, 'UTC')).toBe('2026-12-13');
    expect(dayKey(t, undefined)).toBe('2026-12-14');
    expect(dayKey(t, 'Asia/Tokyo')).toBe('2026-12-14');
  });

  it('a day gives a moment of its own in every zone, on the days the clocks change too', () => {
    // Santiago skips midnight on 6 September 2026: that day starts at 01:00.
    for (const zone of ['UTC', undefined, 'Asia/Tokyo', 'America/Santiago', 'Pacific/Kiritimati']) {
      for (const day of ['2026-03-29', '2026-09-06', '2026-10-25', '2026-12-14']) {
        expect(dayKey(momentOf(day, zone).getTime(), zone)).toBe(day);
      }
    }
  });

  it('a week is the Monday of its day', () => {
    // 16 December 2026 is a Wednesday; 14 December, its Monday.
    expect(mondayOf('2026-12-16')).toBe('2026-12-14');
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    // Sunday belongs to the week before; a week can start in another month.
    expect(mondayOf('2026-11-01')).toBe('2026-10-26');
  });
});
