import type { ColumnDef } from '@sckyzo/cosmos-react';
import { describe, expect, it } from 'vitest';
import { shownBy } from './shownBy';

interface Row {
  name: string;
  rack: string;
  note: string;
}

const ROWS: Row[] = [
  { name: 'c001', rack: 'r01', note: 'Disk' },
  { name: 'c002', rack: 'r02', note: 'c001 next' },
  { name: 'g001', rack: 'r01', note: '' },
];

const render = () => null;
const COLUMNS: ColumnDef<Row>[] = [
  // Its search text wins over its filter value.
  {
    key: 'name',
    label: 'Name',
    render,
    searchValue: (r) => r.name,
    filterValue: (r) => `host ${r.name}`,
  },
  { key: 'rack', label: 'Rack', render, filterValue: (r) => r.rack },
  // Neither: no search finds it, and a filter on it keeps no row.
  { key: 'note', label: 'Note', render },
];

const names = (search: string, filters: Record<string, string[]> = {}) =>
  shownBy(
    ROWS,
    COLUMNS,
    search,
    Object.fromEntries(Object.entries(filters).map(([key, values]) => [key, new Set(values)]))
  ).map((r) => r.name);

describe('shownBy', () => {
  it('keeps every row with no search and no filter', () => {
    expect(names('')).toEqual(['c001', 'c002', 'g001']);
    expect(names('  ')).toEqual(['c001', 'c002', 'g001']);
    expect(names('', { rack: [] })).toEqual(['c001', 'c002', 'g001']);
  });

  it('searches the trimmed text in any case, in the search text, else in the filter value', () => {
    expect(names(' C00 ')).toEqual(['c001', 'c002']);
    expect(names('R01')).toEqual(['c001', 'g001']);
  });

  it('searches no other text', () => {
    expect(names('host')).toEqual([]);
    expect(names('disk')).toEqual([]);
  });

  it('keeps the rows whose value is picked, in every column with a filter', () => {
    expect(names('', { rack: ['r01'] })).toEqual(['c001', 'g001']);
    expect(names('', { rack: ['r01', 'r02'] })).toEqual(['c001', 'c002', 'g001']);
    expect(names('', { rack: ['r01'], name: ['host c001', 'host c002'] })).toEqual(['c001']);
    expect(names('', { note: ['Disk'] })).toEqual([]);
  });

  it('keeps what both the search and the filters keep', () => {
    expect(names('c0', { rack: ['r02'] })).toEqual(['c002']);
  });
});
