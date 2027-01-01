import { describe, expect, it } from 'vitest';
import {
  fileSystemStates,
  fillLevel,
  fullText,
  notAShare,
  othersText,
  spaceText,
  type FileSystemState,
} from './storage';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const END = Date.UTC(2026, 11, 11, 9);

/** A file system that fills by `perDay`, with a point an hour for `days`, up to `end`. */
function filling(mountpoint: string, now: number, perDay = 0, days = 7, end = END) {
  const points = Array.from({ length: days * 24 + 1 }, (_, i) => {
    const t = end - days * DAY + i * HOUR;
    return { t, v: now - (perDay * (end - t)) / DAY };
  });
  return { mountpoint, points };
}
const states = (...fileSystems: ReturnType<typeof filling>[]) =>
  fileSystemStates({ end: END, fileSystems });
const one = (fs: ReturnType<typeof filling>) => states(fs)[0]!;

describe('the state of the file systems', () => {
  it('has the fullest first, then by name', () => {
    expect(
      states(filling('/b', 0.4), filling('/a', 0.4), filling('/full', 0.9)).map((s) => s.mountpoint)
    ).toEqual(['/full', '/a', '/b']);
  });

  it('writes the percentage under the share, so that it goes with its color', () => {
    expect([0.29, 0.799, 0.8, 0.8999, 0.9, 1.04].map((v) => one(filling('/a', v)).percent)).toEqual(
      [29, 79, 80, 89, 90, 104]
    );
    expect([79, 80, 89, 90, 104].map(fillLevel)).toEqual([null, 'high', 'high', 'full', 'full']);
  });

  it('says when it is full, at the pace of the 7 days', () => {
    expect(one(filling('/a', 0.91, 0.01)).fullInMs! / DAY).toBeCloseTo(9);
    expect(one(filling('/a', 1.02, 0.01)).fullInMs).toBe(0);
  });

  it.each([
    ['steady', filling('/a', 0.9)],
    ['emptying', filling('/a', 0.9, -0.01)],
    ['full in more than 6 months', filling('/a', 0.5, 0.0027)],
    ['known for less than a day', filling('/a', 0.9, 0.01, 7).points.slice(-20)],
    [
      'known by its two ends',
      [filling('/a', 0.9, 0.01).points[0]!, filling('/a', 0.9, 0.01).points.at(-1)!],
    ],
    ['known by one point', filling('/a', 0.9).points.slice(-1)],
  ])('does not say when for one that is %s', (_, given) => {
    const fs = Array.isArray(given) ? { mountpoint: '/a', points: given } : given;
    expect(one(fs).fullInMs).toBeNull();
  });

  it('is silent since its last value, with no pace, for one that has none now', () => {
    const at = END - 5 * HOUR;
    expect(one(filling('/a', 0.9, 0.01, 6, at))).toMatchObject({
      percent: 90,
      silentSince: at,
      fullInMs: null,
    });
  });
});

it.each([
  [0, 'full'],
  [0.3 * DAY, 'full in less than a day'],
  [1.2 * DAY, 'full in about 1 day'],
  [9 * DAY, 'full in about 9 days'],
  [59 * DAY, 'full in about 59 days'],
  [150 * DAY, 'full in about 5 months'],
])('writes %d ms as %s', (ms, text) => expect(fullText(ms)).toBe(text));

it.each([
  [0, '0 B'],
  [999, '999 B'],
  [999_600, '1 MB'],
  [2.5e15, '2.5 PB'],
  [9.96e12, '10 TB'],
  [378e12, '378 TB'],
  [5e21, '5000 EB'],
])('writes %d bytes as %s', (bytes, text) => expect(spaceText(bytes)).toBe(text));

describe('what is no share', () => {
  const use = (v: number) => ({ end: END, fileSystems: [filling('/ok', 0.5), filling('/a', v)] });
  it('is a percentage or a negative number, and not a quota that is passed', () => {
    expect(notAShare(use(1.04))).toBeNull();
    expect(notAShare(use(0))).toBeNull();
    expect(notAShare(use(91))).toEqual({ mountpoint: '/a', value: 91 });
    expect(notAShare(use(-0.2))).toEqual({ mountpoint: '/a', value: -0.2 });
  });
});

describe('the text of those left out', () => {
  const fs = (percent: number, silentSince: number | null = null): FileSystemState => ({
    ...{ mountpoint: '/a', points: [], fullInMs: null },
    percent,
    silentSince,
  });
  it('names one that is soon full, once', () => {
    const soon = (percent: number, days: number) => ({ ...fs(percent), fullInMs: days * DAY });
    expect(othersText([soon(75, 2.5), soon(85, 2), soon(60, 8)])).toBe(
      '3 more, 1 from 80 %, 1 full within 7 days'
    );
  });

  it.each([
    [[fs(69), fs(12)], '2 more below 70 %'],
    [[fs(70)], '1 more below 80 %'],
    [[fs(95), fs(81), fs(12)], '3 more, 2 from 80 %'],
    [[fs(40, END), fs(12)], '2 more, 1 with no value'],
    [[fs(85), fs(95, END)], '2 more, 1 from 80 %, 1 with no value'],
  ])('says what would worry somebody: %#', (others, text) => expect(othersText(others)).toBe(text));
});
