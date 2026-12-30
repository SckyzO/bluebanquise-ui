import { describe, expect, it } from 'vitest';
import { nameRegex } from './nameRegex';

const numbered = (from: number, to: number, name: (i: string) => string, digits = 3) =>
  Array.from({ length: to - from + 1 }, (_, i) => name(String(from + i).padStart(digits, '0')));

describe('nameRegex', () => {
  it.each([
    [['c001'], 'c001'],
    [['g001', 'g002'], 'g00[12]'],
    [['g1', 'g3', 'g4', 'g5'], 'g[13-5]'],
    [['g003', 'x1'], '(g003|x1)'],
    [['c1', 'c12', 'c13'], 'c1([23])?'],
    [['login.a', 'login.b'], String.raw`login\.[ab]`],
    [['a-1', 'a.1', 'a]1'], String.raw`a[\-.\]]1`],
    [
      numbered(1, 384, (i) => `c${i}`),
      'c(0(0[1-9]|[1-9][0-9])|[12][0-9][0-9]|3([0-7][0-9]|8[0-4]))',
    ],
  ])('writes %j', (names, regex) => {
    expect(nameRegex(names)).toBe(regex);
  });

  it('holds for these names and for no other', () => {
    const all = [
      ...numbered(0, 999, (i) => `c${i}`),
      ...numbered(0, 99, (i) => `c${i}`, 1),
      ...numbered(0, 99, (i) => `gpu-${i}.rack.a`),
      'c',
      'gpu',
      'login.a',
      'login-a',
    ];
    // A third of them, with no order.
    const chosen = all.filter((_, i) => (i * 7919) % 3 === 0).reverse();
    const regex = new RegExp(`^(?:${nameRegex(chosen)})$`);
    expect(all.filter((name) => regex.test(name)).sort()).toEqual([...chosen].sort());
  });

  it('is short for the nodes of a large cluster', () => {
    expect(nameRegex(numbered(1, 10_000, (i) => `c${i}`, 5)).length).toBeLessThan(100);
  });
});
