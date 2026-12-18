import { describe, expect, it } from 'vitest';
import {
  axisFloor,
  METRICS,
  overThreshold,
  rangeStats,
  smooth,
  tileScaleOf,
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
