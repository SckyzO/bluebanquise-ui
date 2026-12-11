import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config';
import { exploreLogQLUrl, hostFilter, toLogQL } from './logql';

describe('toLogQL', () => {
  it('selects the journal stream alone when nothing is filtered', () => {
    expect(toLogQL({})).toBe('{job="systemd-journal"}');
  });

  it('matches a host name as a prefix, and filters on the levels', () => {
    expect(toLogQL({ host: 'g04', levels: ['error'] })).toBe(
      '{job="systemd-journal", host=~"g04.*"} | level=~"error"'
    );
  });

  it('gives the expanded names of a node set, four at most then an ellipsis', () => {
    expect(toLogQL({ host: 'c[001-002]' })).toBe('{job="systemd-journal", host=~"c001|c002"}');
    expect(toLogQL({ host: 'c[001-006]' })).toBe(
      '{job="systemd-journal", host=~"c001|c002|c003|c004|…"}'
    );
  });

  it('falls back to the raw text for a node set that does not parse, without throwing', () => {
    expect(toLogQL({ host: 'c[001-' })).toBe('{job="systemd-journal", host=~"c[001-"}');
  });

  it('puts the group and the unit in the selector, the text and the levels after it', () => {
    expect(
      toLogQL({
        group: 'fn_gpu',
        unit: 'slurmd',
        contains: 'job 12',
        levels: ['error', 'warning'],
      })
    ).toBe(
      '{job="systemd-journal", fn="fn_gpu", unit="slurmd"} |= "job 12" | level=~"error|warning"'
    );
  });

  it('escapes quotes and backslashes of the text', () => {
    expect(toLogQL({ contains: 'say "hi" \\o/' })).toBe(
      '{job="systemd-journal"} |= "say \\"hi\\" \\\\o/"'
    );
  });

  it('adds no level filter for no level', () => {
    expect(toLogQL({ levels: [] })).toBe('{job="systemd-journal"}');
  });
});

describe('hostFilter', () => {
  it('is null for a blank text', () => {
    expect(hostFilter('  ')).toBeNull();
  });

  it('matches prefixes, separated by commas', () => {
    const f = hostFilter('g04, io')!;
    expect(f.error).toBeNull();
    expect(['g041', 'io01', 'c001'].filter(f.matches)).toEqual(['g041', 'io01']);
  });

  it('matches the exact names of a node set', () => {
    const f = hostFilter('c[001-002]')!;
    expect(['c001', 'c002', 'c0021', 'c003'].filter(f.matches)).toEqual(['c001', 'c002']);
  });

  it('says why a node set does not parse, and matches nothing', () => {
    const f = hostFilter('c[001-')!;
    expect(f.error).toMatch(/not closed/);
    expect(f.matches('c001')).toBe(false);
  });
});

describe('exploreLogQLUrl', () => {
  it('carries the query in the panes parameter of Grafana Explore', () => {
    const logql = '{job="systemd-journal", host=~"g04.*"}';
    const url = new URL(exploreLogQLUrl(DEFAULT_CONFIG.links, logql));
    expect(`${url.origin}${url.pathname}`).toBe(DEFAULT_CONFIG.links.explore);
    expect(url.searchParams.get('schemaVersion')).toBe('1');
    const panes = JSON.parse(url.searchParams.get('panes')!) as Record<
      string,
      { queries: { expr: string }[] }
    >;
    expect(Object.values(panes)[0]!.queries[0]!.expr).toBe(logql);
  });
});
