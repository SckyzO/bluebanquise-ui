import { describe, expect, it } from 'vitest';
import { windowLabel } from './chartWindow';

const points = (n: number, stepMs: number) =>
  Array.from({ length: n }, (_, i) => ({ t: 1_000_000 + i * stepMs, v: i }));

describe('windowLabel', () => {
  it('says how far back the first point goes, in whole minutes', () => {
    expect(windowLabel(points(90, 5000))).toBe('7 min ago');
    expect(windowLabel(points(181, 5000))).toBe('15 min ago');
  });

  it('says it in seconds under a minute', () => {
    expect(windowLabel(points(7, 5000))).toBe('30 s ago');
  });

  it('says it in hours and in days for the long ranges', () => {
    expect(windowLabel(points(360, 60_000))).toBe('6 h ago');
    expect(windowLabel(points(361, 240_000))).toBe('24 h ago');
    expect(windowLabel(points(361, 1_680_000))).toBe('7 days ago');
  });

  it('has nothing to say with fewer than two points', () => {
    expect(windowLabel(points(1, 5000))).toBeNull();
    expect(windowLabel([])).toBeNull();
  });
});
