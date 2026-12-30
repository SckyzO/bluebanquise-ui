import { describe, expect, it } from 'vitest';
import { logFilterParams, logFiltersFromParams, logFiltersToParams } from './filterParams';
import { LOG_LEVELS } from '../../data/logLevels';
import type { LogFilters } from './lines';

const DEFAULT: LogFilters = {
  host: '',
  group: '',
  rack: '',
  unit: '',
  levels: new Set(LOG_LEVELS),
  contains: '',
};

describe('the log filters in the URL', () => {
  it('round-trips every filter', () => {
    const filters: LogFilters = {
      host: 'c[001-016]',
      group: 'fn_compute',
      rack: 'r05',
      unit: 'sshd',
      levels: new Set(['error', 'info']),
      contains: 'failed password',
    };
    const params = logFiltersToParams(filters, '6h');
    expect(params.get('level')).toBe('error,info');
    expect(logFiltersFromParams(new URLSearchParams(params.toString()))).toEqual({
      filters,
      range: '6h',
    });
  });

  it('reads an address or a saved filter of before the racks as one with every rack', () => {
    const { filters } = logFiltersFromParams(new URLSearchParams('group=fn_gpu&range=1h'));
    expect(filters).toEqual({ ...DEFAULT, group: 'fn_gpu' });
  });

  it('writes the range of a saved filter even when it is the default', () => {
    expect(logFiltersToParams(DEFAULT, '30m').toString()).toBe('range=30m');
  });

  it('leaves defaults out of the URL', () => {
    expect(logFilterParams(DEFAULT).toString()).toBe('');
    expect(logFiltersFromParams(new URLSearchParams())).toEqual({ filters: DEFAULT, range: '30m' });
  });

  it('an unknown level or range falls back to the default', () => {
    const { filters, range } = logFiltersFromParams(new URLSearchParams('level=bogus&range=3w'));
    expect(filters.levels).toEqual(new Set(LOG_LEVELS));
    expect(range).toBe('30m');
    expect(logFiltersFromParams(new URLSearchParams('level=bogus,info')).filters.levels).toEqual(
      new Set(['info'])
    );
  });
});
