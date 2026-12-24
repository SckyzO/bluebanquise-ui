import { describe, expect, it } from 'vitest';
import { firstSeenChange } from './firstSeen';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 11, 9);

// What the store holds: each key with how long ago it was last sent.
const held = (ages: Record<string, number>) =>
  new Map(
    Object.entries(ages).map(([key, age]) => [key, { at: NOW - 2 * DAY, lastSent: NOW - age }])
  );

describe('firstSeenChange', () => {
  it('a key last sent a day ago is gone, one sent a millisecond later stays', () => {
    const store = held({ old: DAY, young: DAY - 1 });
    expect(firstSeenChange(store, [], NOW)).toEqual({ gone: ['old'], fresh: [], kept: [] });
    expect(firstSeenChange(store, ['young'], NOW)).toEqual({
      gone: ['old'],
      fresh: [],
      kept: ['young'],
    });
  });

  it('a key that is old and sent again is gone and fresh, and a new key is fresh', () => {
    expect(firstSeenChange(held({ old: DAY }), ['old', 'new'], NOW)).toEqual({
      gone: ['old'],
      fresh: ['old', 'new'],
      kept: [],
    });
  });

  it('a key sent twice counts once, and nothing held changes', () => {
    const store = held({ a: 0 });
    expect(firstSeenChange(store, ['a', 'b', 'a', 'b'], NOW)).toEqual({
      gone: [],
      fresh: ['b'],
      kept: ['a'],
    });
    expect(store).toEqual(held({ a: 0 }));
  });
});
