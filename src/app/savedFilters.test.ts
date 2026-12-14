import { describe, expect, it } from 'vitest';
import {
  addFilter,
  defaultFilterName,
  pageSearch,
  removeFilter,
  type SavedFilter,
} from './savedFilters';

const filter = (over: Partial<SavedFilter> = {}): SavedFilter => ({
  id: '1',
  page: 'alerts',
  name: 'Critical',
  search: 'severity=critical',
  createdAt: 1,
  ...over,
});

describe('saved filters', () => {
  it('adds, and refuses a duplicate name on the same page', () => {
    const first = addFilter([], { page: 'alerts', name: ' Critical ', search: 'state=firing' }, 5);
    expect(first).toEqual({
      list: [{ id: '1', page: 'alerts', name: 'Critical', search: 'state=firing', createdAt: 5 }],
    });
    if (!('list' in first)) throw new Error('expected a list');
    expect(addFilter(first.list, { page: 'alerts', name: 'critical', search: 'q=x' }, 6)).toEqual({
      error: 'duplicate',
    });
  });

  it('allows the same name on another page', () => {
    const result = addFilter([filter()], { page: 'hosts', name: 'Critical', search: '' }, 2);
    expect('list' in result && result.list.map((f) => f.page)).toEqual(['alerts', 'hosts']);
  });

  it('gives each filter its own id, also after a removal', () => {
    const list = [filter({ id: '1', name: 'a' }), filter({ id: '2', name: 'b' })];
    const result = addFilter(removeFilter(list, '1'), { page: 'alerts', name: 'c', search: '' }, 3);
    expect('list' in result && result.list.map((f) => f.id)).toEqual(['2', '3']);
  });

  it('refuses the 51st on a page', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => filter({ id: `${i}`, name: `f${i}` }));
    expect(addFilter(fifty, { page: 'alerts', name: 'one more', search: '' }, 9)).toEqual({
      error: 'full',
    });
    expect(addFilter(fifty, { page: 'logs', name: 'one more', search: '' }, 9)).toHaveProperty(
      'list'
    );
  });

  it('removes', () => {
    const list = [filter({ id: '1' }), filter({ id: '2', name: 'b' })];
    expect(removeFilter(list, '1').map((f) => f.id)).toEqual(['2']);
    expect(removeFilter(list, 'nope')).toEqual(list);
  });

  it('defaultFilterName names the filters set', () => {
    expect(defaultFilterName('alerts', 'severity=critical%2Cwarning&state=firing')).toBe(
      'critical + warning, firing'
    );
    expect(defaultFilterName('alerts', 'q=nvme&rack=r01')).toBe('"nvme", rack r01');
    expect(defaultFilterName('logs', 'host=cn01&level=error&range=1h')).toBe(
      'host cn01, error, last 1h'
    );
    expect(defaultFilterName('hosts', 'state=error')).toBe('error');
    expect(defaultFilterName('hosts', '')).toBe('All hosts');
    expect(defaultFilterName('alerts', '')).toBe('All alerts');
  });
});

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
