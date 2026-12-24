import { describe, expect, it } from 'vitest';
import { formatAxis } from '../../app/time';
import { RANGES } from '../../app/timeRange';
import { stepFor } from '../../data/range';
import { lineOf, type Thresholds } from '../../data/thresholds';
import {
  axisCategories,
  axisFloor,
  bands,
  formatTick,
  limitsOf,
  METRICS,
  rangeStats,
  smooth,
  tileScaleOf,
  timeTicks,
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

const metric = (key: string) => METRICS.find((m) => m.key === key)!;

describe('limitsOf', () => {
  /** The line of a rule on the memory available, under `value`. */
  const line = (severity: 'warning' | 'critical', value: number) =>
    lineOf({
      name: 'HostOutOfMemory',
      severity,
      query: '',
      forMs: 0,
      keepFiringMs: 0,
      evaluated: true,
      error: null,
      condition: { measure: 'instance:node_memory_available:percent', op: '<', value },
      ignored: false,
    })!;
  const thresholds = (warning: number | null, critical: number | null): Thresholds => ({
    warning: warning === null ? null : line('warning', warning),
    critical: critical === null ? null : line('critical', critical),
    covering: [],
  });

  it('gives the warning, then the critical, each as the page writes it', () => {
    expect(limitsOf(metric('memory'), thresholds(10, 5))).toEqual([
      { level: 'warning', intent: 'warning', at: 90, text: 'warning 90 %' },
      { level: 'critical', intent: 'danger', at: 95, text: 'critical 95 %' },
    ]);
  });

  it('writes a threshold with its own decimals, which a value has not', () => {
    const [limit] = limitsOf(metric('memory'), thresholds(7.5, null));
    expect(limit!.text).toBe('warning 92.5 %');
    expect(metric('memory').format(92.5)).toBe('93 %');
  });

  it('gives one for one severity, and nothing for none', () => {
    expect(limitsOf(metric('memory'), thresholds(null, 5)).map((l) => l.text)).toEqual([
      'critical 95 %',
    ]);
    expect(limitsOf(metric('memory'), thresholds(null, null))).toEqual([]);
    expect(limitsOf(metric('memory'), null)).toEqual([]);
  });
});

describe('tileScaleOf', () => {
  // A sparkline does not draw a reference line outside its scale, and a scale fitted to the data
  // would leave the threshold out on a host that runs cool.
  it("reads Temperature's tile on 20 to 90 °C, and leaves the Metrics section's scale to the data", () => {
    const temperature = metric('temperature');
    expect(tileScaleOf(temperature, [])).toEqual({ min: 20, max: 90 });
    expect(tileScaleOf(temperature, [75, 85])).toEqual({ min: 20, max: 90 });
    expect([temperature.min, temperature.max]).toEqual([undefined, undefined]);
  });

  it('is widened to hold its highest line', () => {
    expect(tileScaleOf(metric('temperature'), [75, 95])).toEqual({ min: 20, max: 95 });
  });

  it("is the metric's own scale otherwise", () => {
    expect(tileScaleOf(metric('memory'), [90, 95])).toEqual({ min: 0, max: 100 });
    expect(tileScaleOf(metric('cpu'), [])).toEqual({});
  });
});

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
    expect(axisFloor(metric('temperature'), [54, 60], [])).toBe(40);
    expect(axisFloor(metric('powerW'), [782, 900], [])).toBe(700);
  });

  it('starts Load and Memory at 0', () => {
    expect(axisFloor(metric('cpu'), [117], [])).toBe(0);
    expect(axisFloor(metric('memory'), [88], [90, 95])).toBe(0);
  });

  it('keeps the lowest line a step above the bottom of a host that runs at or past it', () => {
    // From the points alone, 90 °C or more would start the axis on the 80 °C line or above it.
    expect(axisFloor(metric('temperature'), [90, 93], [80, 90])).toBe(70);
    expect(axisFloor(metric('temperature'), [101, 105], [80, 90])).toBe(70);
    // Just under the line, the lowest point already puts the axis a step under it.
    expect(axisFloor(metric('temperature'), [79, 99], [80, 90])).toBe(60);
  });

  it('is 0 with no point, and never under 0', () => {
    expect(axisFloor(metric('temperature'), [], [75])).toBe(0);
    expect(axisFloor(metric('temperature'), [5], [75])).toBe(0);
  });
});

describe('bands', () => {
  it('runs in amber from the warning to the critical, then in red to the top', () => {
    expect(bands(metric('memory'), [88], { warning: 90, critical: 95 })).toEqual([
      { from: 90, to: 95, intent: 'warning' },
      { from: 95, to: 100, intent: 'danger' },
    ]);
  });

  it("ends at the metric's own top, for thresholds under it", () => {
    expect(bands(metric('temperature'), [60], { warning: 75, critical: 85 })).toEqual([
      { from: 75, to: 85, intent: 'warning' },
      { from: 85, to: 90, intent: 'danger' },
    ]);
  });

  it('ends one step above the highest line, for one at that top or past it', () => {
    expect(bands(metric('temperature'), [60], { warning: 75, critical: 95 })).toEqual([
      { from: 75, to: 95, intent: 'warning' },
      { from: 95, to: 105, intent: 'danger' },
    ]);
    expect(bands(metric('temperature'), [60], { warning: 75, critical: 90 }).at(-1)!.to).toBe(100);
  });

  it('ends no lower than the highest point', () => {
    const at = { warning: 75, critical: 85 };
    expect(bands(metric('temperature'), [50, 107], at).at(-1)!.to).toBe(107);
  });

  it('is one band for one severity, up to the top', () => {
    expect(bands(metric('memory'), [88], { warning: 90, critical: null })).toEqual([
      { from: 90, to: 100, intent: 'warning' },
    ]);
    expect(bands(metric('memory'), [88], { warning: null, critical: 95 })).toEqual([
      { from: 95, to: 100, intent: 'danger' },
    ]);
  });

  it('has no amber unless the warning is below the critical', () => {
    const red = [{ from: 90, to: 100, intent: 'danger' }];
    expect(bands(metric('memory'), [88], { warning: 90, critical: 90 })).toEqual(red);
    expect(bands(metric('memory'), [88], { warning: 95, critical: 90 })).toEqual(red);
  });

  it('is none without a threshold', () => {
    expect(bands(metric('cpu'), [117], { warning: null, critical: null })).toEqual([]);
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
