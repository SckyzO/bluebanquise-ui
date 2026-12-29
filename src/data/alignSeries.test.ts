import { expect, it } from 'vitest';
import { alignSeries } from './alignSeries';

it('puts several series on one list of times, with a hole where one has no point', () => {
  const { times, data } = alignSeries([
    [
      { t: 1, v: 5 },
      { t: 3, v: 6 },
    ],
    [
      { t: 1, v: 7 },
      { t: 2, v: 8 },
    ],
  ]);
  expect(times).toEqual([1, 2, 3]);
  expect([data[0]![0], data[0]![2]]).toEqual([5, 6]);
  expect([data[1]![0], data[1]![1]]).toEqual([7, 8]);
  // A hole is no index at all: the chart draws a gap there, and not a zero.
  expect(1 in data[0]!).toBe(false);
  expect(2 in data[1]!).toBe(false);
});

it('gives a series with no point its place, with nothing in it', () => {
  const { times, data } = alignSeries([[], [{ t: 1, v: 7 }]]);
  expect(times).toEqual([1]);
  expect(data).toHaveLength(2);
  expect(0 in data[0]!).toBe(false);
  expect(data[1]).toEqual([7]);
});
