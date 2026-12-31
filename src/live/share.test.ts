import { describe, expect, it, vi } from 'vitest';
import { createShare, share } from './share';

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

  it.each(['fp', 'id', 'name'])('finds the items of a list again by their %s', (key) => {
    const item = (value: string) => ({ [key]: value, labels: { of: value } });
    const before = ['a', 'b', 'c'].map(item);
    const [a, b, c] = before;
    const first = share(before, ['new', 'a', 'b', 'c'].map(item));
    expect(first).toEqual(['new', 'a', 'b', 'c'].map(item));
    expect(first.slice(1).every((one, i) => one === before[i])).toBe(true);
    const moved = share(before, ['c', 'a'].map(item));
    expect(moved[0]).toBe(c);
    expect(moved[1]).toBe(a);
    const changed = share(before, [{ ...item('new') }, { ...item('b'), more: 1 }]);
    expect(changed).toEqual([item('new'), { ...item('b'), more: 1 }]);
    expect(changed[1]!.labels).toBe(b!.labels);
  });

  it('takes the fingerprint of an alert before its name', () => {
    const before = ['1', '2', '3'].map((fp) => ({ fp, name: 'NodeDown' }));
    const got = share(before, [{ fp: '0', name: 'NodeDown' }, ...structuredClone(before)]);
    expect(got.slice(1).every((one, i) => one === before[i])).toBe(true);
  });

  it('gives each item its own content when several have one key', () => {
    const lost = (host: string) => ({ name: 'NodeDown', host });
    const before = ['c1', 'c2', 'c3'].map(lost);
    expect(share(before, ['c1', 'c2', 'c3'].map(lost))).toBe(before);
    for (const hosts of [['c0', 'c1', 'c2', 'c3'], ['c3', 'c1'], ['c2', 'c2', 'c2'], ['c9']]) {
      expect(share(before, hosts.map(lost))).toEqual(hosts.map(lost));
    }
    expect(before).toEqual(['c1', 'c2', 'c3'].map(lost));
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

describe('createShare', () => {
  const host = (name: string) => ({ name, packs: { slurm: 'ok' } });

  it('gives a part that comes again as it was given then, and compares nothing in it', () => {
    const shareNext = createShare<{ now: number; hosts: { name: string }[] }>();
    const first = { now: 1, hosts: [host('c1'), host('c2')] };
    const hosts = [host('c1'), host('c3')];
    const second = shareNext(first, { now: 2, hosts });
    expect(second).toEqual({ now: 2, hosts });
    expect(second.hosts[0]).toBe(first.hosts[0]);
    // To see it read: a list that comes again is not looked into.
    const looked = vi.spyOn(hosts, 'map');
    const third = shareNext(second, { now: 3, hosts });
    expect(third).toEqual({ now: 3, hosts });
    expect(third.hosts).toBe(second.hosts);
    expect(looked).not.toHaveBeenCalled();
    expect(shareNext(third, { now: 3, hosts })).toBe(third);
  });

  it('gives what `share` gives, for parts that come again, change or leave', () => {
    const shareNext = createShare<Record<string, unknown>>();
    const [a, b] = [[host('c1')], [host('c2')]];
    let kept: Record<string, unknown> = { list: a };
    let whole = kept;
    for (const next of [{ list: a }, { list: b }, { list: a, more: undefined }, {}, { list: a }]) {
      kept = shareNext(kept, next);
      whole = share(whole, next);
      expect(kept).toStrictEqual(whole);
      expect(kept).toStrictEqual(next);
    }
  });
});
