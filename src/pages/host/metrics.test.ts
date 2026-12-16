import { describe, expect, it } from 'vitest';
import { smooth } from './metrics';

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
