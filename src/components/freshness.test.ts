import { describe, expect, it } from 'vitest';
import type { SourceTile } from '../data/model';
import { freshness } from './freshness';

const tile = (over: Partial<SourceTile> = {}): SourceTile => ({
  text: 'fine',
  asOf: Date.UTC(2026, 11, 14, 14, 32, 5),
  refresh: 30,
  failure: null,
  ...over,
});
const at = (t: SourceTile, s: number) => t.asOf + s * 1000;

describe('freshness', () => {
  it('is none when the source never answered, and none beats stale', () => {
    const never = tile({ asOf: 0, refresh: null });
    expect(freshness(never, Date.UTC(2026, 11, 14))).toBe('none');
    // asOf 0 is far past any refresh interval: it is still none, not stale.
    expect(freshness(tile({ asOf: 0 }), Date.UTC(2026, 11, 14))).toBe('none');
  });

  it('is stale at more than three refresh intervals, by the rule of the packs', () => {
    const t = tile();
    expect(freshness(t, at(t, 90))).toBe('ok');
    expect(freshness(t, at(t, 91))).toBe('stale');
  });

  it('is fresh at exactly three refresh periods, stale 1 ms later', () => {
    const t = tile();
    expect(freshness(t, t.asOf + 90_000)).toBe('ok');
    expect(freshness(t, t.asOf + 90_001)).toBe('stale');
  });

  it('is ok otherwise', () => {
    const t = tile();
    expect(freshness(t, at(t, 0))).toBe('ok');
    expect(freshness(t, at(t, 30))).toBe('ok');
  });
});
