import { describe, expect, it } from 'vitest';
import { formatAxis } from '../../app/time';
import { RANGES } from '../../app/timeRange';
import { stepFor } from '../../data/range';
import {
  axisFloor,
  formatTick,
  METRICS,
  overThreshold,
  rangeStats,
  smooth,
  tileScaleOf,
  timeTicks,
  warnBand,
} from './metrics';

describe('smooth', () => {
  it('keeps a series of at most `buckets` points as it is', () => {
    expect(smooth([1, 2, 3], 60)).toEqual([1, 2, 3]);
    const sixty = Array.from({ length: 60 }, (_, i) => i);
    expect(smooth(sixty, 60)).toEqual(sixty);
  });

  it('averages a longer series into `buckets` consecutive groups', () => {
    expect(smooth([1, 3, 5, 7, 9, 11], 3)).toEqual([2, 6, 10]);
  });

  it('spreads an uneven split over the groups, every point in one group', () => {
    // 7 points into 3: groups of 2, 2 and 3.
    expect(smooth([0, 2, 4, 6, 8, 10, 12], 3)).toEqual([1, 5, 10]);
  });

  it('draws the longest series, 360 points, as 30, and flattens what only jitters', () => {
    const jitter = Array.from({ length: 360 }, (_, i) => (i % 2 === 0 ? 0 : 10));
    const out = smooth(jitter);
    expect(out).toHaveLength(30);
    expect(out.every((v) => v === 5)).toBe(true);
  });

  it('gives nothing for nothing', () => {
    expect(smooth([])).toEqual([]);
  });
});

describe('overThreshold', () => {
  const by = (key: string) => METRICS.find((m) => m.key === key)!;

  it('Memory: the value as shown, rounded, above 85', () => {
    expect(overThreshold(by('memory'), 85)).toBe(false);
    expect(overThreshold(by('memory'), 85.4)).toBe(false);
    expect(overThreshold(by('memory'), 85.5)).toBe(true);
  });

  it('Temperature: above 80', () => {
    expect(overThreshold(by('temperature'), 80)).toBe(false);
    expect(overThreshold(by('temperature'), 80.6)).toBe(true);
  });

  it('Load and Power have no threshold, and no value is none', () => {
    expect(overThreshold(by('cpu'), 1e6)).toBe(false);
    expect(overThreshold(by('powerW'), 1e6)).toBe(false);
    expect(overThreshold(by('memory'), undefined)).toBe(false);
  });
});

describe('tileScaleOf', () => {
  // A sparkline does not draw a reference line outside its scale, and a scale fitted to the data
  // would leave the threshold out on a host that runs cool.
  it('pins the tile of every threshold around it, so its line is always drawn', () => {
    for (const m of METRICS.filter((m) => m.warnAbove !== undefined)) {
      const { min, max } = tileScaleOf(m);
      expect(min, m.key).toBeDefined();
      expect(max, m.key).toBeDefined();
      expect(m.warnAbove!, m.key).toBeGreaterThan(min!);
      expect(m.warnAbove!, m.key).toBeLessThan(max!);
    }
  });

  it("reads Temperature's tile on 20 to 90 °C, and leaves the Metrics section's scale to the data", () => {
    const temperature = METRICS.find((m) => m.key === 'temperature')!;
    expect(tileScaleOf(temperature)).toEqual({ min: 20, max: 90 });
    expect([temperature.min, temperature.max]).toEqual([undefined, undefined]);
  });

  it("is the metric's own scale otherwise", () => {
    expect(tileScaleOf(METRICS.find((m) => m.key === 'memory')!)).toEqual({ min: 0, max: 100 });
    expect(tileScaleOf(METRICS.find((m) => m.key === 'cpu')!)).toEqual({});
  });
});

const metric = (key: string) => METRICS.find((m) => m.key === key)!;

describe('rangeStats', () => {
  it('gives the lowest, the average and the highest point', () => {
    expect(rangeStats([1, 2, 6])).toEqual({ min: 1, avg: 3, max: 6 });
  });

  it('gives nothing for no point', () => {
    expect(rangeStats([])).toBeNull();
  });
});

describe('axisFloor', () => {
  it('starts Temperature and Power one step under their lowest point, rounded down to the step', () => {
    expect(axisFloor(metric('temperature'), [54, 60])).toBe(40);
    expect(axisFloor(metric('powerW'), [782, 900])).toBe(700);
  });

  it('starts Load and Memory at 0', () => {
    expect(axisFloor(metric('cpu'), [117])).toBe(0);
    expect(axisFloor(metric('memory'), [88])).toBe(0);
  });

  it('is 0 with no point, and never under 0', () => {
    expect(axisFloor(metric('temperature'), [])).toBe(0);
    expect(axisFloor(metric('temperature'), [5])).toBe(0);
  });

  it('keeps the warning line one step above the floor of a hot Temperature', () => {
    // 95 °C would round down to 80, putting the 80 °C warning line on the bottom edge.
    expect(axisFloor(metric('temperature'), [95, 99])).toBe(70);
    expect(axisFloor(metric('temperature'), [101, 105])).toBe(70);
  });
});

describe('warnBand', () => {
  it('runs from the threshold to the top of the warning zone', () => {
    expect(warnBand(metric('memory'), [88])).toEqual({ from: 85, to: 100 });
    expect(warnBand(metric('temperature'), [60])).toEqual({ from: 80, to: 90 });
  });

  it('reaches the highest point when it is higher, so a host that overheats is in it whole', () => {
    expect(warnBand(metric('temperature'), [60, 95])).toEqual({ from: 80, to: 95 });
  });

  it('is none for a metric with no threshold', () => {
    expect(warnBand(metric('cpu'), [117])).toBeNull();
    expect(warnBand(metric('powerW'), [800])).toBeNull();
  });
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

  it('does not repeat a label when both ends of the window fall on a tick', () => {
    const day = 86_400_000;
    // 24 hours is eight 3-hour steps: a window from 21:00 to 21:00 labels that time twice.
    const hours = Array.from(
      { length: 361 },
      (_, i) => at('2026-10-18T19:00:00Z') - day + i * 240_000
    );
    const byHour = timeTicks(hours, day, 'Europe/Paris').map((t) =>
      formatTick(t, day, 'Europe/Paris')
    );
    expect(new Set(byHour).size).toBe(byHour.length);

    // 7 days is seven daily steps: a window from midnight to midnight repeats the weekday.
    const week = 7 * day;
    const days = Array.from(
      { length: 361 },
      (_, i) => at('2026-12-14T00:00:00Z') - week + i * 1_680_000
    );
    const byDay = timeTicks(days, week, UTC).map((t) => formatTick(t, week, UTC));
    expect(new Set(byDay).size).toBe(byDay.length);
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
