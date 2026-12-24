import { describe, expect, it } from 'vitest';
import {
  addFilter,
  defaultFilterName,
  removeFilter,
  renameFilter,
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
      'Critical + warning, firing'
    );
    expect(defaultFilterName('alerts', 'q=nvme&rack=r01')).toBe('"nvme", rack r01');
    expect(defaultFilterName('logs', 'host=cn01&level=error&range=1h')).toBe(
      'Host cn01, error, last hour'
    );
    expect(defaultFilterName('logs', 'range=30m')).toBe('All logs, last 30 minutes');
    expect(defaultFilterName('logs', 'range=7d')).toBe('All logs, last 7 days');
    expect(defaultFilterName('hosts', 'state=error')).toBe('Error');
    expect(defaultFilterName('hosts', '')).toBe('All hosts');
    expect(defaultFilterName('alerts', '')).toBe('All alerts');
    expect(defaultFilterName('alerts', 'tab=rules')).toBe('All rules');
    expect(defaultFilterName('alerts', 'tab=rules&rule=critical')).toBe('Rules: critical');
    expect(defaultFilterName('alerts', 'tab=rules&rule=firing')).toBe('Rules: firing');
    expect(defaultFilterName('alerts', 'tab=rules&rule=critical&q=memory')).toBe(
      'Rules: critical, "memory"'
    );
    // No severity picked is written `severity=`.
    expect(defaultFilterName('alerts', 'severity=&state=firing')).toBe('No severity, firing');
    expect(defaultFilterName('alerts', 'severity=')).toBe('No severity');
  });
});

describe('renameFilter', () => {
  const list = [
    filter({ id: '1', name: 'Critical' }),
    filter({ id: '2', name: 'Warnings' }),
    filter({ id: '3', page: 'hosts', name: 'Compute', search: 'q=cn' }),
  ];

  it('trims the name and keeps everything else', () => {
    const result = renameFilter(list, '1', '  Pages  ');
    expect(result).toEqual({
      list: [filter({ id: '1', name: 'Pages' }), list[1], list[2]],
    });
  });

  it('refuses an empty name', () => {
    expect(renameFilter(list, '1', '')).toEqual({ error: 'empty' });
    expect(renameFilter(list, '1', '   ')).toEqual({ error: 'empty' });
  });

  it('refuses a name over 60 characters and accepts 60', () => {
    expect(renameFilter(list, '1', 'x'.repeat(61))).toEqual({ error: 'long' });
    expect(renameFilter(list, '1', 'x'.repeat(60))).toHaveProperty('list');
  });

  it('refuses the name of another filter of the page, in any case', () => {
    expect(renameFilter(list, '1', 'warnings')).toEqual({ error: 'duplicate' });
  });

  it('accepts its own name in another case', () => {
    const result = renameFilter(list, '1', 'critical');
    expect('list' in result && result.list[0].name).toBe('critical');
  });

  it('accepts the name of a filter of another page', () => {
    expect(renameFilter(list, '1', 'Compute')).toHaveProperty('list');
  });

  it('leaves the list unchanged for an unknown id', () => {
    expect(renameFilter(list, '99', 'Anything')).toEqual({ list });
  });
});
