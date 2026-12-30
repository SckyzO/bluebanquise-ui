import { describe, expect, it } from 'vitest';
import { compileLogQuery, hostFilter, placesOf, type LogQuery } from './logQuery';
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
  rack: '',
  unit: '',
  levels: [],
  contains: '',
  windowMs: 900_000,
  limit: 1000,
};
const placeOf = placesOf([
  { name: 'c001', group: 'fn_compute', rack: 'r01' },
  { name: 'g001', group: 'fn_gpu', rack: 'g01' },
  { name: 'io1', group: 'fn_storage', rack: null },
]);

describe('compileLogQuery', () => {
  it('filters on host, group, unit, levels and text together', () => {
    const logs = [
      line(1),
      line(2, { host: 'g001', unit: 'slurmd', level: 'error', text: 'Job 12 failed' }),
      line(3, { host: 'g001', unit: 'slurmd', level: 'warning', text: 'job 13 slow' }),
      line(4, { host: null, unit: null, level: null }),
    ];
    const ids = (q: Partial<LogQuery>) =>
      logs.filter(compileLogQuery({ ...NONE, ...q }, placeOf)).map((l) => l.id);
    expect(ids({})).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(ids({ host: 'g00' })).toEqual(['l2', 'l3']);
    expect(ids({ group: 'fn_gpu' })).toEqual(['l2', 'l3']);
    expect(ids({ unit: 'sshd' })).toEqual(['l1']);
    expect(ids({ levels: ['error'] })).toEqual(['l2']);
    expect(ids({ contains: 'JOB 1' })).toEqual(['l2', 'l3']);
    expect(ids({ host: 'c[0-' })).toEqual([]);
  });

  it('keeps the lines of the hosts of a rack, of a group in it when both are asked', () => {
    // c999 is not in the inventory.
    const hosts = ['c001', 'g001', 'io1', 'c999', null];
    const kept = (q: Partial<LogQuery>) =>
      hosts
        .map((host, i) => line(i, { host }))
        .filter(compileLogQuery({ ...NONE, ...q }, placeOf))
        .map((l) => l.host);
    expect(kept({ rack: 'r01' })).toEqual(['c001']);
    expect(kept({ rack: 'r01', group: 'fn_compute' })).toEqual(['c001']);
    expect(kept({ rack: 'r01', group: 'fn_gpu' })).toEqual([]);
    expect(kept({ rack: 'r01', host: 'g' })).toEqual([]);
    expect(kept({ rack: 'r99' })).toEqual([]);
  });

  it('matches a line of any level when levels is empty', () => {
    const matches = compileLogQuery({ ...NONE, levels: [] }, placeOf);
    expect(matches(line(1, { level: 'info' }))).toBe(true);
    expect(matches(line(2, { level: null }))).toBe(true);
  });

  it('keeps the lines of one host by its exact name, not of those it begins', () => {
    const logs = ['c01', 'c010', 'c0', null].map((host, i) => line(i, { host }));
    const matches = compileLogQuery({ ...NONE, only: 'c01' }, placeOf);
    expect(logs.filter(matches).map((l) => l.host)).toEqual(['c01']);
  });

  it('does not look at the time: the window is the source business', () => {
    const q: LogQuery = { ...NONE, windowMs: 1 };
    expect(compileLogQuery(q, placeOf)(line(1))).toBe(true);
  });

  it('ignores a node set over the text cap, without expanding it', () => {
    const chain = `c[1-10000]${'[1]'.repeat(800)}`;
    const filter = hostFilter(chain);
    expect(filter?.error).toMatch(/2048/);
    expect(filter?.matches('c11')).toBe(false);
  });

  it('matches exactly the hosts of a node set', () => {
    const hosts = ['c001', 'c002', 'c004', 'c005', 'c0010', 'g001'];
    const logs = hosts.map((h, i) => line(i, { host: h }));
    const matches = compileLogQuery({ ...NONE, host: 'c[001-004]' }, placeOf);
    expect(logs.filter(matches).map((l) => l.host)).toEqual(['c001', 'c002', 'c004']);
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
