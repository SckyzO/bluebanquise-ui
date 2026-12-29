import { describe, expect, it } from 'vitest';
import { countText, isLarge } from './clusterSize';

describe('isLarge', () => {
  it.each([
    [488, false],
    [1000, false],
    [1001, true],
  ])('of %i hosts is %s', (hosts, large) => {
    expect(isLarge(hosts)).toBe(large);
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
