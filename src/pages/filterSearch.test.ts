import { describe, expect, it } from 'vitest';
import { pageSearch } from './filterSearch';

describe('pageSearch', () => {
  it('keeps only the filters of the page, in their canonical form', () => {
    const url = new URLSearchParams('alert=abc&state=firing&severity=bogus&q=x&foo=1');
    expect(pageSearch('alerts', url)).toBe('state=firing&q=x');
    expect(pageSearch('hosts', new URLSearchParams('q=cn&state=error&alert=1&range=1h'))).toBe(
      'state=error&q=cn'
    );
    expect(pageSearch('logs', new URLSearchParams('host=cn01&range=1h&alert=1&state=x'))).toBe(
      'host=cn01&range=1h'
    );
    expect(pageSearch('logs', new URLSearchParams('range=3w'))).toBe('');
  });
});
