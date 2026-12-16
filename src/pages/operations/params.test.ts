import { describe, expect, it } from 'vitest';
import { journalParams, tabOf, withTab } from './params';

const q = (s: string) => new URLSearchParams(s);

describe('operations params', () => {
  it('an unknown or missing tab opens the first', () => {
    expect(tabOf(q(''))).toBe('journal');
    expect(tabOf(q('tab=nope'))).toBe('journal');
    expect(tabOf(q('tab=journal'))).toBe('journal');
  });

  it('withTab keeps the other parameters', () => {
    expect(withTab(q('tab=journal&node=c001&jq=fan'), 'journal').toString()).toBe(
      'node=c001&jq=fan'
    );
  });

  it('journalParams reads its parameters', () => {
    expect(
      journalParams(
        q(
          'jq=fan&kind=notes&period=7d&node=c[001-004]&group=rack1&by=jdoe&since=2026-12-15T08:00:00Z'
        )
      )
    ).toEqual({
      text: 'fan',
      chip: 'notes',
      period: '7d',
      node: 'c[001-004]',
      group: 'rack1',
      by: 'jdoe',
      since: Date.UTC(2026, 11, 15, 8),
    });
  });

  it('journalParams falls back to its defaults on ?period=1y, ?kind=foo and ?since=yesterday', () => {
    expect(journalParams(q('period=1y&kind=foo&since=yesterday'))).toEqual({
      text: '',
      chip: null,
      period: '90d',
      node: '',
      group: null,
      by: null,
      since: null,
    });
  });

  it('reads ?since only as an ISO date-time with Z or an offset', () => {
    const since = (v: string) => journalParams(q(`since=${encodeURIComponent(v)}`)).since;
    expect(since('12')).toBeNull();
    expect(since('2026-12-15T10:00')).toBeNull();
    expect(since('2026-12-15')).toBeNull();
    expect(since('2026-12-15T10:00:00Z')).toBe(Date.UTC(2026, 11, 15, 10));
    expect(since('2026-12-15T11:00:00+01:00')).toBe(Date.UTC(2026, 11, 15, 10));
  });
});
