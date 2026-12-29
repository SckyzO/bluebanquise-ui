import { describe, expect, it } from 'vitest';
import { pageSearch } from './filterSearch';

describe('pageSearch', () => {
  it('keeps only the filters of the page, in their canonical form', () => {
    const url = new URLSearchParams('alert=abc&state=firing&severity=bogus&q=x&foo=1');
    expect(pageSearch('alerts', url, '30m')).toBe('state=firing&q=x');
    expect(
      pageSearch('hosts', new URLSearchParams('q=cn&state=error&alert=1&range=1h'), '1h')
    ).toBe('state=error&q=cn');
    expect(
      pageSearch('logs', new URLSearchParams('host=cn01&range=1h&alert=1&state=x'), '1h')
    ).toBe('host=cn01&range=1h');
  });

  it('a filter of the rules keeps its tab, the chip and the search', () => {
    const rules = (url: string) => pageSearch('alerts', new URLSearchParams(url), '30m');
    expect(rules('q=memory&foo=1&state=firing&rule=critical&tab=rules')).toBe(
      'tab=rules&rule=critical&q=memory'
    );
    expect(rules('tab=rules&rule=bogus&q=')).toBe('tab=rules');
    // The chip belongs to the rules, and another tab is the first one.
    expect(rules('tab=bogus&rule=critical&state=firing')).toBe('state=firing');
  });

  it('a Hosts filter keeps the node set, folded', () => {
    expect(
      pageSearch('hosts', new URLSearchParams('nodes=c001,c002,c003&state=error&q=cn'), '1h')
    ).toBe('state=error&nodes=c%5B001-003%5D&q=cn');
    expect(pageSearch('hosts', new URLSearchParams('nodes=c[1-'), '1h')).toBe('');
  });

  it('a Hosts filter keeps the group, and not the tab', () => {
    expect(
      pageSearch(
        'hosts',
        new URLSearchParams('q=g0&tab=groups&group=fn_gpu&nodes=c001&state=ok'),
        '1h'
      )
    ).toBe('state=ok&group=fn_gpu&nodes=c001&q=g0');
    expect(pageSearch('hosts', new URLSearchParams('group='), '1h')).toBe('');
  });

  it('a Hosts filter keeps the whole node set of a link, whoever is in the inventory', () => {
    expect(pageSearch('hosts', new URLSearchParams('nodes=c[001-009]&q=cn'), '1h')).toBe(
      'nodes=c%5B001-009%5D&q=cn'
    );
  });

  it('a Hosts filter drops a node set that is too long, without expanding it', () => {
    const heavy = `c[1-10000]${'1'.repeat(1000)}a1`;
    expect(heavy.length).toBe(1012);
    expect(pageSearch('hosts', new URLSearchParams({ nodes: heavy }), '1h')).toBe('');
  });

  it('a Hosts filter keeps a node set as it was written when folded it would be too long to open', () => {
    // A number that does not end the name is not folded: 600 names, one by one.
    const nodes = 'r[001-600]x';
    const saved = pageSearch('hosts', new URLSearchParams({ nodes }), '1h');
    expect(new URLSearchParams(saved).get('nodes')).toBe(nodes);
    // Two ranges that fold into one whose names are too many characters.
    const long = 'p'.repeat(500);
    const ranges = `${long}[001-400],${long}[401-800]`;
    const kept = pageSearch('hosts', new URLSearchParams({ nodes: ranges }), '1h');
    expect(new URLSearchParams(kept).get('nodes')).toBe(ranges);
  });

  it('a Logs filter holds the range in effect, the default one too', () => {
    expect(pageSearch('logs', new URLSearchParams(), '6h')).toBe('range=6h');
    expect(pageSearch('logs', new URLSearchParams('range=3w'), '30m')).toBe('range=30m');
  });
});
