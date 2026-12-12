import { describe, expect, it } from 'vitest';
import { hostFilter, matchesLogQuery, type LogQuery } from './logQuery';
import type { LogLine } from './model';

const line = (n: number, over: Partial<LogLine> = {}): LogLine => ({
  id: `l${n}`,
  ts: n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `line ${n}`,
  ...over,
});

const NONE: LogQuery = {
  host: '',
  group: '',
  unit: '',
  levels: [],
  contains: '',
  windowMs: 900_000,
  limit: 1000,
};
const groupOf = new Map([
  ['c001', 'fn_compute'],
  ['g001', 'fn_gpu'],
]);

describe('matchesLogQuery', () => {
  it('filters on host, group, unit, levels and text together', () => {
    const logs = [
      line(1),
      line(2, { host: 'g001', unit: 'slurmd', level: 'error', text: 'Job 12 failed' }),
      line(3, { host: 'g001', unit: 'slurmd', level: 'warning', text: 'job 13 slow' }),
      line(4, { host: null, unit: null, level: null }),
    ];
    const ids = (q: Partial<LogQuery>) =>
      logs.filter((l) => matchesLogQuery(l, { ...NONE, ...q }, groupOf)).map((l) => l.id);
    expect(ids({})).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(ids({ host: 'g00' })).toEqual(['l2', 'l3']);
    expect(ids({ group: 'fn_gpu' })).toEqual(['l2', 'l3']);
    expect(ids({ unit: 'sshd' })).toEqual(['l1']);
    expect(ids({ levels: ['error'] })).toEqual(['l2']);
    expect(ids({ contains: 'JOB 1' })).toEqual(['l2', 'l3']);
    expect(ids({ host: 'c[0-' })).toEqual([]);
  });

  it('matches a line of any level when levels is empty', () => {
    const q = { ...NONE, levels: [] };
    expect(matchesLogQuery(line(1, { level: 'debug' }), q, groupOf)).toBe(true);
    expect(matchesLogQuery(line(2, { level: null }), q, groupOf)).toBe(true);
  });

  it('does not look at the time: the window is the source business', () => {
    expect(matchesLogQuery(line(1), { ...NONE, windowMs: 1 }, groupOf)).toBe(true);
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
