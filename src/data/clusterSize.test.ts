import { describe, expect, it } from 'vitest';
import { DEFAULT_MAPS } from '../config';
import { countText, sizeClass } from './clusterSize';

describe('sizeClass', () => {
  it.each([
    [60, 'small'],
    [61, 'medium'],
    [1000, 'medium'],
    [1001, 'large'],
  ])('of %i hosts is %s by default', (hosts, size) => {
    expect(sizeClass(hosts, DEFAULT_MAPS)).toBe(size);
  });

  it.each([
    [1, 0, 1000, 'medium'],
    [150, 200, 100, 'small'],
    [201, 200, 100, 'large'],
  ])('of %i hosts, with %i and %i, is %s', (hosts, hostsMax, marksMax, size) => {
    expect(sizeClass(hosts, { ...DEFAULT_MAPS, hostsMax, marksMax })).toBe(size);
  });
});

describe('countText', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1\u00a0000'],
    [10000, '10\u00a0000'],
    [1234567, '1\u00a0234\u00a0567'],
  ])('of %i is "%s"', (n, text) => {
    expect(countText(n)).toBe(text);
  });
});
