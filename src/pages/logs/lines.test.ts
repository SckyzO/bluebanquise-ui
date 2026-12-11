import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../data/model';
import { LOKI_LEVELS } from './levels';
import { MAX_LINES, selectLines, toViewerLine, type LogFilters } from './lines';

const line = (n: number, over: Partial<LogLine> = {}): LogLine => ({
  id: `l${n}`,
  ts: n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `line ${n}`,
  ...over,
});

const NONE: LogFilters = {
  host: '',
  group: '',
  unit: '',
  levels: new Set(LOKI_LEVELS),
  contains: '',
};
const groupOf = new Map([
  ['c001', 'fn_compute'],
  ['g001', 'fn_gpu'],
]);

describe('selectLines', () => {
  it('keeps the newest 400 lines, oldest first', () => {
    const logs = Array.from({ length: MAX_LINES + 50 }, (_, i) => line(i));
    const { lines } = selectLines(logs, groupOf, NONE, null);
    expect(lines).toHaveLength(MAX_LINES);
    expect(lines[0]!.id).toBe('l50');
    expect(lines.at(-1)!.id).toBe(`l${MAX_LINES + 49}`);
  });

  it('filters on host, group, unit, levels and text together', () => {
    const logs = [
      line(1),
      line(2, { host: 'g001', unit: 'slurmd', level: 'error', text: 'Job 12 failed' }),
      line(3, { host: 'g001', unit: 'slurmd', level: 'warning', text: 'job 13 slow' }),
      line(4, { host: null, unit: null, level: null }),
    ];
    const ids = (f: Partial<LogFilters>) =>
      selectLines(logs, groupOf, { ...NONE, ...f }, null).lines.map((l) => l.id);
    expect(ids({})).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(ids({ host: 'g00' })).toEqual(['l2', 'l3']);
    expect(ids({ group: 'fn_gpu' })).toEqual(['l2', 'l3']);
    expect(ids({ unit: 'sshd' })).toEqual(['l1']);
    expect(ids({ levels: new Set(['error']) })).toEqual(['l2']);
    expect(ids({ contains: 'JOB 1' })).toEqual(['l2', 'l3']);
    expect(ids({ host: 'c[0-' })).toEqual([]);
  });

  it('counts exactly the lines after the pause and does not draw them', () => {
    const logs = Array.from({ length: 10 }, (_, i) => line(i + 1));
    const paused = selectLines(logs, groupOf, NONE, 6);
    expect(paused.lines.map((l) => l.ts)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(paused.fresh).toBe(4);
    // Resumed, they all show.
    expect(selectLines(logs, groupOf, NONE, null)).toMatchObject({ fresh: 0 });
    expect(selectLines(logs, groupOf, NONE, null).lines).toHaveLength(10);
  });

  it('counts only the new lines that match the filters', () => {
    const logs = [line(1), line(2, { host: 'g001' }), line(3, { host: 'g001' })];
    expect(selectLines(logs, groupOf, { ...NONE, host: 'g' }, 1).fresh).toBe(2);
    expect(selectLines(logs, groupOf, { ...NONE, host: 'c' }, 1).fresh).toBe(0);
  });
});

describe('toViewerLine', () => {
  it('maps warning to warn, the host to the source and the unit to the message', () => {
    expect(toViewerLine(line(1, { level: 'warning' }))).toMatchObject({
      level: 'warn',
      source: 'c001',
      message: 'sshd: line 1',
      fields: { host: 'c001', unit: 'sshd', level: 'warning' },
    });
  });
});
