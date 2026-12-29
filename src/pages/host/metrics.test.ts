import { describe, expect, it } from 'vitest';
import { lineOf, type Thresholds } from '../../data/thresholds';
import {
  axisFloor,
  bands,
  formatWithLimits,
  limitsOf,
  METRICS,
  rangeStats,
  tileScaleOf,
} from './metrics';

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

describe('formatWithLimits', () => {
  it('writes a threshold with its own decimals, and rounds every other value', () => {
    const format = formatWithLimits(metric('memory').format, '%', [87.5, 92.5]);
    expect([87.5, 92.5].map(format)).toEqual(['87.5 %', '92.5 %']);
    expect([87.4, 92.6, 90].map(format)).toEqual(['87 %', '93 %', '90 %']);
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
