import { describe, expect, it } from 'vitest';
import { share } from './share';

describe('share', () => {
  const prev = {
    hosts: [
      { name: 'c1', packs: { slurm: 'ok' } },
      { name: 'c2', packs: {} },
    ],
    n: 1,
  };
  const copy = () => structuredClone(prev);

  it('gives the old value for an equal one', () => {
    expect(share(prev, copy())).toBe(prev);
    expect(share([Number.NaN], [Number.NaN])).toEqual([Number.NaN]);
  });

  it('keeps the parts that did not change, and never writes in the old ones', () => {
    const next = copy();
    next.hosts[1]!.name = 'c3';
    const got = share(prev, next);
    expect(got).toEqual(next);
    expect(got.hosts[0]).toBe(prev.hosts[0]);
    expect(got.hosts[1]!.packs).toBe(prev.hosts[1]!.packs);
    expect(prev).toEqual(copy());
  });

  it.each([
    ['a key gone', { a: 1, b: 2 }, { a: 1 }],
    ['a key come, though undefined', { a: 1 }, { a: 1, b: undefined }],
    ['another key', { a: undefined }, { b: undefined }],
    ['a longer list', [1], [1, 2]],
    ['a shorter list', [1, 2], [1]],
    ['a list for an object', { 0: 1 }, [1]],
    ['null for an object', { a: 1 }, null],
  ])('sees %s', (_, before, after) => {
    const got = share<unknown>(before, after);
    expect(got).toStrictEqual(after);
    expect(got).not.toBe(before);
  });

  it('takes anything but a plain object or a list as it is', () => {
    const map = new Map([['c1', 1]]);
    expect(share<unknown>({ map: new Map(map) }, { map })).toStrictEqual({ map });
    expect((share<unknown>({ map: new Map() }, { map }) as { map: unknown }).map).toBe(map);
  });
});
