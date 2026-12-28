import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatAxis,
  formatClock,
  formatDayTime,
  formatFull,
  formatWhen,
  formatPickerDay,
  formatWithinWeek,
  pickedDay,
  pickerClock,
  pickerDay,
  timeOf,
  timeZoneOf,
  zoneSuffix,
} from './time';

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

describe('formatAxis', () => {
  const t = Date.UTC(2026, 11, 14, 8, 5, 9); // a Monday

  it('per range: seconds to 1 h, minutes to 24 h, the weekday beyond', () => {
    expect(formatAxis(t, 3_600_000, 'UTC')).toBe('08:05:09');
    expect(formatAxis(t, 3_600_001, 'UTC')).toBe('08:05');
    expect(formatAxis(t, 86_400_000, 'UTC')).toBe('08:05');
    expect(formatAxis(t, 604_800_000, 'UTC')).toBe('Mon 08:05');
  });

  it('follows the zone', () => {
    expect(formatAxis(t, 86_400_000, 'Asia/Tokyo')).toBe('17:05');
  });

  it('builds one formatter per zone and style, not one per call', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat');
    for (let i = 0; i < 50; i++) {
      formatAxis(i * 1000, 3_600_000, 'Europe/Paris');
      formatAxis(i * 1000, 86_400_000, 'Europe/Paris');
      formatAxis(i * 1000, 604_800_000, 'Europe/Paris');
    }
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
    spy.mockRestore();
  });
});

describe('zoneSuffix', () => {
  it('says UTC for UTC only', () => {
    expect(zoneSuffix('UTC')).toBe(' UTC');
    expect(zoneSuffix(undefined)).toBe('');
    expect(zoneSuffix('Europe/Paris')).toBe('');
  });
});

describe('formatWhen', () => {
  const now = Date.UTC(2026, 11, 15, 12, 0, 0);

  it('gives the time on the same day, the date before it, and UTC after it', () => {
    expect(formatWhen(Date.UTC(2026, 11, 15, 9, 12), now, 'UTC')).toBe('09:12 UTC');
    expect(formatWhen(Date.UTC(2026, 11, 14, 9, 12), now, 'UTC')).toBe('14 Dec 09:12 UTC');
    expect(formatWhen(Date.UTC(2026, 11, 15, 9, 12), now, 'Europe/Paris')).toBe('10:12');
  });

  it('compares the day in the chosen zone', () => {
    const t = Date.UTC(2026, 11, 14, 23, 50);
    const later = Date.UTC(2026, 11, 15, 0, 10);
    expect(formatWhen(t, later, 'UTC')).toBe('14 Dec 23:50 UTC');
    expect(formatWhen(t, later, 'Asia/Tokyo')).toBe('08:50');
  });

  it('writes September as Sep, whatever the locale data says', () => {
    expect(formatWhen(Date.UTC(2026, 8, 14, 9, 12), Date.UTC(2026, 8, 15, 12), 'UTC')).toBe(
      '14 Sep 09:12 UTC'
    );
  });

  it('does not take the same day of another year for today', () => {
    expect(formatWhen(Date.UTC(2025, 11, 15, 9, 12), Date.UTC(2026, 11, 15, 12), 'UTC')).toBe(
      '15 Dec 09:12 UTC'
    );
  });
});

describe('formatDayTime', () => {
  it('gives the day and the time whatever the day, in the chosen zone, and UTC after it', () => {
    expect(formatDayTime(Date.UTC(2026, 11, 11, 8, 59), 'UTC')).toBe('11 Dec 08:59 UTC');
    expect(formatDayTime(Date.UTC(2026, 11, 11, 23, 50), 'Asia/Tokyo')).toBe('12 Dec 08:50');
  });
});

describe('formatFull', () => {
  it('gives the day, the year and the time whatever the day, in the chosen zone, and UTC after it', () => {
    expect(formatFull(Date.UTC(2026, 11, 15, 9, 12), 'UTC')).toBe('15 Dec 2026 09:12 UTC');
    // Two digits for the day, as `formatWhen` writes it.
    expect(formatFull(Date.UTC(2025, 8, 4, 9, 12), 'UTC')).toBe('04 Sep 2025 09:12 UTC');
    expect(formatFull(Date.UTC(2026, 11, 31, 23, 50), 'Asia/Tokyo')).toBe('01 Jan 2027 08:50');
  });
});

describe('formatWithinWeek', () => {
  const now = Date.UTC(2026, 11, 11, 9, 0); // Friday 11 December, 09:00 UTC

  it('gives the time alone for a time today, even later in the day', () => {
    expect(formatWithinWeek(Date.UTC(2026, 11, 11, 14, 0), now, 'UTC')).toBe('14:00 UTC');
  });

  it('gives the weekday and the time for another day within 6 days', () => {
    expect(formatWithinWeek(Date.UTC(2026, 11, 12, 8, 0), now, 'UTC')).toBe('Sat 08:00 UTC');
    expect(formatWithinWeek(Date.UTC(2026, 11, 17, 23, 30), now, 'UTC')).toBe('Thu 23:30 UTC');
  });

  it('gives the day and month and the time 7 days ahead, on the same weekday', () => {
    expect(formatWithinWeek(Date.UTC(2026, 11, 18, 8, 0), now, 'UTC')).toBe('18 Dec 08:00 UTC');
  });

  it('counts the days in the zone asked for, not in the browser zone', () => {
    // 23:30 UTC on Friday is 08:30 on Saturday in Tokyo: with "now" at 09:00 UTC (18:00 Friday
    // there), it is tomorrow, not today.
    const t = Date.UTC(2026, 11, 11, 23, 30);
    expect(formatWithinWeek(t, now, 'Asia/Tokyo')).toBe('Sat 08:30');
    expect(formatWithinWeek(t, now, 'UTC')).toBe('23:30 UTC');
    // 7 calendar days on there, the same weekday as now: the date.
    expect(formatWithinWeek(Date.UTC(2026, 11, 18, 8, 0), now, 'Asia/Tokyo')).toBe('18 Dec 17:00');
  });
});

describe('the pickers', () => {
  it('a time is the day and the clock the pickers hold in the Times zone, and back', () => {
    const t = Date.UTC(2026, 11, 17, 23, 30);
    expect(pickerClock(t, 'UTC')).toBe('23:30');
    expect(pickerClock(t, 'Asia/Tokyo')).toBe('08:30');
    for (const zone of ['UTC', 'Asia/Tokyo', undefined]) {
      expect(timeOf(pickerDay(t, zone), pickerClock(t, zone), zone)).toBe(t);
    }
  });

  it('a day DatePicker gives is held at its midnight, and written as the app writes a day', () => {
    const picked = pickedDay(new Date(2026, 11, 12, 15, 30));
    expect(picked).toEqual(new Date(2026, 11, 12));
    expect(formatPickerDay(picked)).toBe('12 Dec 2026');
  });
});
