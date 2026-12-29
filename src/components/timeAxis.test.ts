import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatAxis } from '../app/time';
import { RANGES } from '../app/timeRange';
import { stepFor } from '../data/range';
import { axisCategories, formatTick, timeTicks, useTimeAxis } from './timeAxis';

const zone = vi.hoisted(() => ({ current: 'UTC' }));
vi.mock('../app/time', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../app/time')>()),
  useTimeZone: () => zone.current,
}));
afterEach(() => {
  zone.current = 'UTC';
});

describe('timeTicks', () => {
  const UTC = 'UTC';
  const at = (iso: string) => Date.parse(iso);
  const every = (from: string, count: number, stepMs: number) =>
    Array.from({ length: count }, (_, i) => at(from) + i * stepMs);
  const clocks = (ts: number[], zone = UTC) => ts.map((t) => formatTick(t, 1_800_000, zone));

  it('labels every round 5 minutes of half an hour sampled every 5 seconds', () => {
    const times = every('2026-12-18T10:47:35Z', 360, 5000);
    expect(clocks(timeTicks(times, 1_800_000, UTC))).toEqual([
      '10:50',
      '10:55',
      '11:00',
      '11:05',
      '11:10',
      '11:15',
    ]);
  });

  it('labels a point that falls on the round time itself, the first one included', () => {
    const times = every('2026-12-18T10:50:00Z', 360, 5000);
    expect(clocks(timeTicks(times, 1_800_000, UTC))[0]).toBe('10:50');
  });

  it('labels every hour of 6 hours, and the first point after midnight of each day of 7', () => {
    const six = every('2026-12-18T06:20:00Z', 360, 60_000);
    expect(timeTicks(six, 21_600_000, UTC).map((t) => formatTick(t, 21_600_000, UTC))).toEqual([
      '07:00',
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
    ]);
    const week = every('2026-12-11T13:00:00Z', 360, 1_680_000);
    const days = timeTicks(week, 604_800_000, UTC);
    expect(days.map((t) => formatTick(t, 604_800_000, UTC))).toEqual([
      'Sat',
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
    ]);
    // Each is the first point of its day: the one before it is still the day before.
    for (const t of days)
      expect(formatTick(t - 1_680_000, 604_800_000, UTC)).not.toBe(formatTick(t, 604_800_000, UTC));
  });

  it('rounds on the wall clock of the zone, half-hour offsets included', () => {
    // Kolkata is UTC+5:30: 10:47:35 UTC is 16:17:35 there.
    const times = every('2026-12-18T10:47:35Z', 360, 5000);
    expect(clocks(timeTicks(times, 1_800_000, 'Asia/Kolkata'), 'Asia/Kolkata')).toEqual([
      '16:20',
      '16:25',
      '16:30',
      '16:35',
      '16:40',
      '16:45',
    ]);
  });

  it('gives nothing for no point', () => {
    expect(timeTicks([], 1_800_000, UTC)).toEqual([]);
  });

  it('labels three to eight points of every range, on points whose category is theirs alone', () => {
    const end = at('2026-12-18T10:47:35Z');
    for (const range of RANGES) {
      // The points of a series: the multiples of the range's step, up to its end.
      const step = stepFor(range.ms);
      const last = Math.floor(end / step) * step;
      const times = Array.from(
        { length: Math.floor(range.ms / step) },
        (_, i) => last - i * step
      ).reverse();
      const ticks = timeTicks(times, range.ms, UTC);
      expect(ticks.length, range.value).toBeGreaterThanOrEqual(3);
      expect(ticks.length, range.value).toBeLessThanOrEqual(8);
      // The axis finds a tick by its category: no two points of the series share one.
      const categories = times.map((t) => formatAxis(t, range.ms, UTC));
      expect(new Set(categories).size, range.value).toBe(categories.length);
    }
  });
});

/** The points of a series over `rangeMs` ending at `end`: the multiples of its step, as the source answers. */
function seriesTimes(end: number, rangeMs: number): number[] {
  const step = stepFor(rangeMs);
  const last = Math.floor(end / step) * step;
  return Array.from({ length: Math.floor(rangeMs / step) }, (_, i) => last - i * step).reverse();
}

describe('the time axis across a change of daylight saving time', () => {
  const PARIS = 'Europe/Paris';
  const DAY = 86_400_000;
  const WEEK = 7 * DAY;
  // In Paris, summer time starts on 2026-03-29 at 01:00 UTC and ends on 2026-10-25 at 01:00 UTC.
  const SUMMER = Date.parse('2026-03-29T01:00:00Z');
  const WINTER = Date.parse('2026-10-25T01:00:00Z');
  const labels = (ticks: number[], rangeMs: number) =>
    ticks.map((t) => formatTick(t, rangeMs, PARIS));

  it('names each weekday once over 7 days that gain the hour of summer time, the newest kept', () => {
    // 7 days of the clock that end on Monday 00:20 hold the hour before the Monday a week earlier.
    const times = seriesTimes(Date.parse('2026-03-29T22:20:00Z'), WEEK);
    const ticks = timeTicks(times, WEEK, PARIS);
    expect(labels(ticks, WEEK)).toEqual(['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
    // The Monday named is the last one, as on any other week.
    expect(ticks.at(-1)).toBeGreaterThan(Date.parse('2026-03-29T22:00:00Z'));
  });

  it('names each hour once over 24 hours that hold 25 on the clock, the newest kept', () => {
    // 03:16 summer time back to 02:16 winter time the day before: 03:00 comes twice on the clock.
    const end = Date.parse('2026-03-29T01:16:00Z');
    const ticks = timeTicks(seriesTimes(end, DAY), DAY, PARIS);
    const named = labels(ticks, DAY);
    expect(new Set(named).size).toBe(named.length);
    expect(named.at(-1)).toBe('03:00');
    expect(ticks.at(-1)).toBe(SUMMER);
  });

  it('never names a time twice, at either change, on any range', () => {
    for (const change of [SUMMER, WINTER])
      for (const range of RANGES) {
        // Every window that holds the change, ended 40 times a range apart.
        for (let end = change; end <= change + range.ms; end += range.ms / 40) {
          const named = labels(timeTicks(seriesTimes(end, range.ms), range.ms, PARIS), range.ms);
          expect(new Set(named).size, `${range.value} to ${new Date(end).toISOString()}`).toBe(
            named.length
          );
        }
      }
  });

  it('gives each point a category of its own, the hour the clock repeats included', () => {
    for (const change of [SUMMER, WINTER])
      for (const range of RANGES) {
        const times = seriesTimes(change + range.ms / 2, range.ms);
        const categories = axisCategories(times, range.ms, PARIS);
        expect(new Set(categories).size, range.value).toBe(categories.length);
      }
  });

  it('adds the offset only to the times the clock gives twice', () => {
    // 6 hours to 04:00 winter time: 02:00 to 02:59 come once in summer time, then in winter time.
    const times = seriesTimes(WINTER + 2 * 3_600_000, 6 * 3_600_000);
    const categories = axisCategories(times, 6 * 3_600_000, PARIS);
    expect(categories[times.indexOf(WINTER - 3_600_000 + 15 * 60_000)]).toBe('02:15 GMT+2');
    expect(categories[times.indexOf(WINTER + 15 * 60_000)]).toBe('02:15 GMT+1');
    expect(categories[times.indexOf(WINTER + 2 * 3_600_000)]).toBe('04:00');
    expect(categories[0]).toBe('23:01');
  });

  it('writes the times of a window with no change as formatAxis does', () => {
    const times = seriesTimes(Date.parse('2026-12-18T10:47:35Z'), DAY);
    expect(axisCategories(times, DAY, PARIS)).toEqual(times.map((t) => formatAxis(t, DAY, PARIS)));
  });
});

describe('useTimeAxis', () => {
  const labels = ({ xTicks, formatXTick }: ReturnType<typeof useTimeAxis>) =>
    xTicks.map(formatXTick);

  it('labels every round 5 minutes over 30 minutes', () => {
    const times = seriesTimes(Date.parse('2026-12-18T09:01:00Z'), 1_800_000);
    const { result } = renderHook(() => useTimeAxis(times, 1_800_000));
    expect(result.current.categories).toHaveLength(times.length);
    expect(labels(result.current)).toEqual(['08:35', '08:40', '08:45', '08:50', '08:55', '09:00']);
  });

  it('writes no label and no category twice on the night the clocks go back', () => {
    zone.current = 'Europe/Paris';
    const day = 86_400_000;
    const times = seriesTimes(Date.parse('2026-10-25T11:00:00Z'), day);
    const { result } = renderHook(() => useTimeAxis(times, day));
    const { categories, xTicks } = result.current;
    expect(new Set(categories).size).toBe(times.length);
    expect(xTicks.length).toBeGreaterThan(3);
    // A tick is one of the categories, or the axis would not draw it.
    for (const tick of xTicks) expect(categories).toContain(tick);
    const named = labels(result.current);
    expect(new Set(named).size).toBe(named.length);
  });

  it('keeps its three values while the times and the range do', () => {
    const times = seriesTimes(Date.parse('2026-12-18T09:01:00Z'), 1_800_000);
    const { result, rerender } = renderHook(({ ms }) => useTimeAxis(times, ms), {
      initialProps: { ms: 1_800_000 },
    });
    const { categories, xTicks, formatXTick } = result.current;
    rerender({ ms: 1_800_000 });
    expect(result.current.categories).toBe(categories);
    expect(result.current.xTicks).toBe(xTicks);
    expect(result.current.formatXTick).toBe(formatXTick);
    rerender({ ms: 3_600_000 });
    expect(result.current.xTicks).not.toBe(xTicks);
  });
});
