import { describe, expect, it } from 'vitest';
import { countText } from '../../data/clusterSize';
import type { AlertsHour, Host } from '../../data/model';
import type { Row } from '../operations/stages';
import {
  ageColumns,
  agesText,
  computeColumns,
  hasDay,
  hostMarks,
  hourColumns,
  hoursText,
  infrastructureColumns,
  jobsText,
} from './mixed';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const HOUR = 3_600_000;

const row = (hours: number, stage: Row['stage'] = 'detected') =>
  ({ stage, at: NOW - hours * HOUR }) as Row;

describe('the issues by age', () => {
  const rows = [row(0.5), row(1), row(3.99, 'taken'), row(4), row(26, 'maintenance')];

  it('puts an age at a bound in the older column', () => {
    const columns = ageColumns(rows, NOW);
    expect(columns.map(({ title }) => title)).toEqual([
      'Under 1 hour: 1 unassigned',
      '1 to 4 hours: 1 unassigned, 1 assigned',
      '4 to 24 hours: 1 unassigned',
      'over a day: 1 maint.',
    ]);
    expect(agesText(columns)).toBe('Under 1 hour 1, 1 to 4 hours 2, 4 to 24 hours 1, over a day 1');
  });

  it('has its four columns with no issue', () => {
    expect(ageColumns([], NOW).map(({ title }) => title)).toEqual([
      'Under 1 hour: none',
      '1 to 4 hours: none',
      '4 to 24 hours: none',
      'over a day: none',
    ]);
  });
});

const host = (name: string, over: Partial<Host> = {}): Host =>
  ({
    name,
    group: 'fn_compute',
    rack: null,
    island: null,
    slurm: 'alloc',
    fed: 'ok',
    notResponding: false,
    ...over,
  }) as Host;
const nodes = (count: number, of: (i: number) => Partial<Host>) =>
  Array.from({ length: count }, (_, i) => host(`c${String(i + 1).padStart(4, '0')}`, of(i)));
const rackOf = (size: number) => (i: number) => ({ rack: `r${Math.floor(i / size) + 1}` });

describe('the nodes by rack', () => {
  it('has a column a rack, in the order of the racks', () => {
    const { per, columns } = computeColumns(
      nodes(14 * 32, (i) => ({ ...rackOf(32)(i), ...(i >= 128 && i < 160 && { slurm: 'down' }) }))
    );
    expect(per).toBe('rack');
    expect(columns).toHaveLength(14);
    expect(columns[4]!.title).toBe('r5: 32 down');
    expect(columns[13]!.title).toBe('r14: 32 working');
  });

  it('has a column a node with two racks', () => {
    const { per, columns } = computeColumns(nodes(16, rackOf(8)));
    expect(per).toBe('host');
    expect(columns).toHaveLength(16);
    expect(columns[0]!.title).toBe('c0001: 1 working');
  });

  it('has a column a rack with two racks of more nodes than a tile can draw', () => {
    expect(computeColumns(nodes(200, rackOf(100))).per).toBe('host');
    const { per, columns } = computeColumns(
      nodes(202, (i) => ({ ...rackOf(101)(i), ...(i === 0 && { slurm: 'down' }) }))
    );
    expect(per).toBe('rack');
    expect(columns.map(({ title }) => title)).toEqual([
      'r1: 100 working, 1 down',
      'r2: 101 working',
    ]);
  });

  it('has a column an island above 40 racks, and a function with no island', () => {
    const many = (over: (i: number) => Partial<Host>) =>
      computeColumns(nodes(308 * 4, (i) => ({ ...rackOf(4)(i), ...over(i) })));
    const islands = many((i) => ({ island: `i${Math.floor(i / (44 * 4)) + 1}` }));
    expect(islands.per).toBe('island');
    expect(islands.columns).toHaveLength(7);
    const functions = many((i) => ({ group: i < 1000 ? 'fn_compute' : 'fn_gpu' }));
    expect(functions.per).toBe('function');
    expect(functions.columns.map(({ title }) => title)).toEqual([
      `fn_compute: ${countText(1000)} working`,
      'fn_gpu: 232 working',
    ]);
  });

  it('counts a run of names as a rack where there is none, and does not call it one', () => {
    const { per, columns } = computeColumns(nodes(448, () => ({})));
    expect(per).toBe('run of names');
    expect(columns).toHaveLength(14);
    expect(columns[0]!.title).toBe('c[0001-0032]: 32 working');
    expect(computeColumns(nodes(40, () => ({}))).columns).toHaveLength(40);
  });

  it('is there for the infrastructure', () => {
    const { columns } = infrastructureColumns(
      nodes(201, (i) => ({ ...rackOf(50)(i), slurm: null, fed: i === 0 ? 'error' : 'ok' }))
    );
    expect(columns).toHaveLength(5);
    expect(columns[0]!.title).toBe('r1: 49 ok, 1 error');
  });
});

it('has a mark a host, by function', () => {
  const groups = hostMarks([
    host('io07', { group: 'fn_storage', fed: 'error' }),
    host('login1', { group: 'fn_login' }),
    host('io08', { group: 'fn_storage', fed: 'maintenance' }),
  ]);
  expect(groups).toEqual([
    {
      group: 'fn_storage',
      marks: [
        { title: 'io07, error', tone: 'bad', shape: 'diamond' },
        { title: 'io08, maintenance', tone: 'free', shape: 'hatched' },
      ],
    },
    { group: 'fn_login', marks: [{ title: 'login1, OK', tone: 'good', shape: 'square' }] },
  ]);
});

describe('the last 24 hours', () => {
  const hour = (critical: number | null, warning = 0): AlertsHour => ({
    end: NOW,
    counts: critical === null ? null : { critical, warning, info: 0 },
  });

  it('has a hole for an hour that nothing is known of, and no column for a quiet one', () => {
    const columns = hourColumns([hour(null), hour(0), hour(2, 12), hour(5, 4)]);
    expect(columns.map((column) => column?.title ?? null)).toEqual([
      null,
      '2 to 3 h ago: none',
      '1 to 2 h ago: 2 critical, 12 warning',
      'The last hour: 5 critical, 4 warning',
    ]);
    expect(hoursText(columns)).toBe(
      'Alerts that fired in each of the last 24 hours, silenced ones included: 14 at most, 9 now'
    );
    expect(hoursText([...columns, null])).toMatch(/: 14 at most, none known now$/);
  });

  it('says the span of the jobs', () => {
    const series = (...values: number[]) => ({
      name: '',
      points: values.map((v, i) => ({ t: i, v })),
    });
    expect(jobsText(series(131, 98, 120), series(20, 71))).toBe(
      'Running, 98 to 131 over 24 hours. Pending, 20 to 71'
    );
  });

  it('needs two points', () => {
    expect([0, 1, 2].map(hasDay)).toEqual([false, false, true]);
  });
});
