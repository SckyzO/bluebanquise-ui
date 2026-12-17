import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dayKey, fromCalendarDate, mondayOf, toCalendarDate } from './calendar';

// The browser's zone, as the calendar draws in it: Paris, where daylight saving time ends on
// 25 October 2026 and starts on 29 March. Restored after each test.
const saved = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Paris';
});
afterEach(() => {
  if (saved === undefined) delete process.env.TZ;
  else process.env.TZ = saved;
});

/** What the calendar reads of a date: its fields in the browser's zone. */
const fields = (d: Date) => [
  d.getFullYear(),
  d.getMonth() + 1,
  d.getDate(),
  d.getHours(),
  d.getMinutes(),
];

describe('calendar dates', () => {
  it('with UTC chosen, a plan at 08:00 UTC sits at 08:00 in a Paris browser, before and after the end of daylight saving time', () => {
    // The browser is in Paris: UTC+2 on 24 October, UTC+1 on 26 October.
    expect(new Date(Date.UTC(2026, 9, 24, 8)).getHours()).toBe(10);
    expect(new Date(Date.UTC(2026, 9, 26, 8)).getHours()).toBe(9);
    expect(fields(toCalendarDate(Date.UTC(2026, 9, 24, 8), 'UTC'))).toEqual([2026, 10, 24, 8, 0]);
    expect(fields(toCalendarDate(Date.UTC(2026, 9, 26, 8), 'UTC'))).toEqual([2026, 10, 26, 8, 0]);
    // The browser's own zone draws as the browser does.
    expect(fields(toCalendarDate(Date.UTC(2026, 9, 26, 8), undefined))).toEqual([
      2026, 10, 26, 9, 0,
    ]);
    // Another zone than the browser's: 08:00 UTC is 17:00 in Tokyo.
    expect(fields(toCalendarDate(Date.UTC(2026, 9, 26, 8), 'Asia/Tokyo'))).toEqual([
      2026, 10, 26, 17, 0,
    ]);
  });

  it('fromCalendarDate undoes it', () => {
    const times = [
      Date.UTC(2026, 9, 24, 8),
      Date.UTC(2026, 9, 25, 0, 30),
      Date.UTC(2026, 9, 25, 1, 30),
      // 02:30 in Paris twice that night: the calendar reads the same fields back either way.
      Date.UTC(2026, 9, 25, 2, 30),
      Date.UTC(2026, 11, 14, 23, 59, 59, 999),
    ];
    for (const zone of ['UTC', 'Asia/Tokyo', undefined]) {
      for (const t of times) expect(fromCalendarDate(toCalendarDate(t, zone), zone)).toBe(t);
    }
    // A slot the calendar gives, 08:00 on its 14 December, is 08:00 UTC with UTC chosen.
    expect(fromCalendarDate(new Date(2026, 11, 14, 8), 'UTC')).toBe(Date.UTC(2026, 11, 14, 8));
  });

  it('the hour Paris skips in spring draws an hour late, with UTC chosen (accepted, M13)', () => {
    // 02:30 UTC on 29 March: 02:30 does not exist in Paris that night, which goes from 02:00 to
    // 03:00. The calendar draws it at 03:30 until Cosmos takes a time zone.
    expect(fields(toCalendarDate(Date.UTC(2026, 2, 29, 2, 30), 'UTC'))).toEqual([
      2026, 3, 29, 3, 30,
    ]);
    // The hours around it keep their place.
    expect(fields(toCalendarDate(Date.UTC(2026, 2, 29, 1, 30), 'UTC'))).toEqual([
      2026, 3, 29, 1, 30,
    ]);
    expect(fields(toCalendarDate(Date.UTC(2026, 2, 29, 3, 30), 'UTC'))).toEqual([
      2026, 3, 29, 3, 30,
    ]);
  });

  it('a week is the Monday of its day, and a day reads back as its key', () => {
    // 16 December 2026 is a Wednesday; 14 December, its Monday.
    expect(fields(mondayOf('2026-12-16'))).toEqual([2026, 12, 14, 0, 0]);
    expect(fields(mondayOf('2026-12-14'))).toEqual([2026, 12, 14, 0, 0]);
    // Sunday belongs to the week before; a week can start in another month.
    expect(fields(mondayOf('2026-11-01'))).toEqual([2026, 10, 26, 0, 0]);
    expect(dayKey(mondayOf('2026-11-01'))).toBe('2026-10-26');
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
