import { describe, expect, it } from 'vitest';
import type { SourceTile } from '../data/model';
import { freshness, refreshNote } from './freshness';

const tile = (over: Partial<SourceTile> = {}): SourceTile => ({
  state: 'ok',
  text: 'fine',
  version: '1.0.0',
  asOf: Date.UTC(2026, 11, 14, 14, 32, 5),
  refresh: 30,
  failure: null,
  ...over,
});
const at = (t: SourceTile, s: number) => t.asOf + s * 1000;

describe('freshness', () => {
  it('is none when the source never answered, and none beats stale', () => {
    const never = tile({ asOf: 0, refresh: null, version: null });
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

describe('refreshNote', () => {
  it('has nothing to say of a pack that never gave its refresh period', () => {
    expect(refreshNote(tile({ asOf: 0, refresh: null, version: null }), 'Slurm')).toBeNull();
  });

  it('says the refresh period and the pack version, when there is one', () => {
    expect(refreshNote(tile(), 'Slurm')).toBe('Refreshes every 30 s. Slurm pack 1.0.0.');
    expect(refreshNote(tile({ version: null }), 'Slurm')).toBe('Refreshes every 30 s.');
  });

  it('says the period in minutes from 60 s', () => {
    expect(refreshNote(tile({ refresh: 60, version: null }), 'Slurm')).toBe(
      'Refreshes every minute.'
    );
    expect(refreshNote(tile({ refresh: 1800, version: null }), 'Slurm')).toBe(
      'Refreshes every 30 minutes.'
    );
    expect(refreshNote(tile({ refresh: 59, version: null }), 'Slurm')).toBe(
      'Refreshes every 59 s.'
    );
  });
});
