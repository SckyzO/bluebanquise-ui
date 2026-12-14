import { describe, expect, it } from 'vitest';
import type { SourceTile } from '../../data/model';
import { freshness, freshnessName, freshnessText } from './freshness';

const tile = (over: Partial<SourceTile> = {}): SourceTile => ({
  state: 'ok',
  text: 'fine',
  version: '1.0.0',
  asOf: Date.UTC(2026, 11, 14, 14, 32, 5),
  refresh: 30,
  ...over,
});
const at = (t: SourceTile, s: number) => t.asOf + s * 1000;

describe('freshness', () => {
  it('is none when the source never answered, and none beats stale', () => {
    const never = tile({ asOf: 0, refresh: 0, version: null });
    expect(freshness(never, Date.UTC(2026, 11, 14))).toBe('none');
    // asOf 0 is far past any refresh interval: it is still none, not stale.
    expect(freshness(tile({ asOf: 0 }), Date.UTC(2026, 11, 14))).toBe('none');
  });

  it('is stale at more than three refresh intervals, by the README rule', () => {
    const t = tile();
    expect(freshness(t, at(t, 90))).toBe('ok');
    expect(freshness(t, at(t, 91))).toBe('stale');
  });

  it('is ok otherwise', () => {
    const t = tile();
    expect(freshness(t, at(t, 0))).toBe('ok');
    expect(freshness(t, at(t, 30))).toBe('ok');
  });
});

describe('freshnessText', () => {
  it('reads for a pack, a tool and no data', () => {
    const t = tile();
    expect(freshnessText(t, at(t, 9), 'UTC', 'Slurm')).toBe(
      'Data from 14:32:05, 9 seconds ago. Refreshes every 30 s. Slurm pack 1.0.0.'
    );
    expect(freshnessText(tile({ version: null }), at(t, 9), 'UTC', 'Slurm')).toBe(
      'Data from 14:32:05, 9 seconds ago. Refreshes every 30 s.'
    );
    expect(freshnessText(tile({ version: null }), at(t, 9), 'UTC')).toBe(
      'Last answer at 14:32:05.'
    );
    expect(freshnessText(tile({ asOf: 0, version: null }), at(t, 9), 'UTC', 'Slurm')).toBe(
      'No data from this source.'
    );
  });

  it('says "just now" under a second, and refreshes in minutes from 60 s', () => {
    const t = tile({ refresh: 60 });
    expect(freshnessText(t, t.asOf + 400, 'UTC', 'Slurm')).toContain('14:32:05, just now. ');
    expect(freshnessText(t, t.asOf, 'UTC', 'Slurm')).toContain('Refreshes every minute.');
    expect(freshnessText(tile({ refresh: 1800 }), t.asOf, 'UTC', 'Slurm')).toContain(
      'Refreshes every 30 minutes.'
    );
    expect(freshnessText(tile({ refresh: 59 }), t.asOf, 'UTC', 'Slurm')).toContain(
      'Refreshes every 59 s.'
    );
  });

  it('counts the time since in the unit that fits', () => {
    const t = tile({ refresh: 1800 });
    expect(freshnessText(t, at(t, 1), 'UTC', 'Slurm')).toContain('1 second ago');
    expect(freshnessText(t, at(t, 120), 'UTC', 'Slurm')).toContain('2 minutes ago');
    expect(freshnessText(t, at(t, 7200), 'UTC', 'Slurm')).toContain('2 hours ago');
  });

  it('follows the chosen zone', () => {
    const t = tile();
    expect(freshnessText(t, at(t, 9), 'UTC', 'Slurm')).toContain('Data from 14:32:05');
    expect(freshnessText(t, at(t, 9), 'Asia/Tokyo', 'Slurm')).toContain('Data from 23:32:05');
  });
});

describe('freshnessName', () => {
  it('names the status, short', () => {
    expect(freshnessName('ok', 'Slurm')).toBe('Slurm: data up to date');
    expect(freshnessName('stale', 'Slurm')).toBe('Slurm: data stale');
    expect(freshnessName('none', 'Slurm')).toBe('Slurm: no data');
  });
});
