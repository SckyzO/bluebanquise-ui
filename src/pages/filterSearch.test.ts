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

  it('a Hosts filter keeps the node set, folded', () => {
    expect(
      pageSearch('hosts', new URLSearchParams('nodes=c001,c002,c003&state=error&q=cn'), '1h')
    ).toBe('state=error&nodes=c%5B001-003%5D&q=cn');
    expect(pageSearch('hosts', new URLSearchParams('nodes=c[1-'), '1h')).toBe('');
  });

  it('a Logs filter holds the range in effect, the default one too', () => {
    expect(pageSearch('logs', new URLSearchParams(), '6h')).toBe('range=6h');
    expect(pageSearch('logs', new URLSearchParams('range=3w'), '30m')).toBe('range=30m');
  });
});
