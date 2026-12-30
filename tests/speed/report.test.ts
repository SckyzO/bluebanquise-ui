import { describe, expect, it } from 'vitest';
import { cannotCompare, tableOf, type Result } from './report';

const result = (more: Partial<Result> = {}): Result => ({
  part: 'load',
  size: 488,
  commit: 'abc1234',
  settings: { runs: 5 },
  machine: { cores: 32, load: [0.5, 0.7], freeMb: 8000, containers: 3, loopMs: [100, 104] },
  rows: [{ what: 'Overview', measure: 'first data', unit: 'ms', values: [120, 100, 110] }],
  ...more,
});
const withValues = (values: number[], unit = 'ms') =>
  result({ rows: [{ what: 'Overview', measure: 'first data', unit, values }] });
const lineOf = (text: string) => text.split('\n').find((line) => line.startsWith('Overview'))!;

describe('the table', () => {
  it('gives the median of the runs, with the lowest and the highest', () => {
    expect(lineOf(tableOf(result()))).toMatch(/^Overview +first data +110 ms +100 to 120$/);
  });

  it('takes the middle of the two in an even number of runs', () => {
    expect(lineOf(tableOf(withValues([1, 2, 4, 9])))).toMatch(/ 3 ms +1 to 9$/);
  });

  it('gives the 95th percentile of a long series, whose highest says little', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(lineOf(tableOf(withValues(values)))).toMatch(/ 50\.5 ms +1 to 100, p95 95$/);
  });

  it('gives a value measured once alone', () => {
    expect(lineOf(tableOf(withValues([42])))).toMatch(/ 42 ms$/);
  });

  it('puts a kept run beside this one, with the change', () => {
    const text = lineOf(tableOf(withValues([50, 55, 60]), withValues([100, 110, 120])));
    expect(text).toMatch(/ 55 ms +50 to 60 +was 110 ms +-50 %$/);
  });

  it.each([
    ['this run', [50, 80, 120], [109, 110, 111]],
    ['the kept run', [79, 80, 81], [70, 110, 121]],
  ])('does not call a change what the values of %s already differ by', (_, now, before) => {
    const text = lineOf(tableOf(withValues(now), withValues(before)));
    expect(text).toMatch(/was 110 ms +within the spread$/);
  });

  // Two runs of the same code differ by as much, each with values close to one another.
  it.each([
    ['under 10 %', [101, 102, 103], [109, 110, 111], '-7 %'],
    ['under half a millisecond', [0.35, 0.36, 0.37], [0.47, 0.48, 0.49], '-25 %'],
  ])('says that a change of time is too small to count: %s', (_, now, before, change) => {
    const text = lineOf(tableOf(withValues(now), withValues(before)));
    expect(text).toMatch(new RegExp(` ${change}, too small to count$`));
  });

  it('says the same of what an answer weighs, under 3 %', () => {
    const text = lineOf(tableOf(withValues([102], 'KB'), withValues([100], 'KB')));
    expect(text).toMatch(/ \+2 %, measured once, too small to count$/);
  });

  it('takes a count as it is, however small its change', () => {
    const text = lineOf(tableOf(withValues([21, 21], 'per min'), withValues([22, 22], 'per min')));
    expect(text).toMatch(/was 22 per min +-5 %$/);
  });

  it('says that nothing changed, or that there was nothing before', () => {
    expect(lineOf(tableOf(result(), result()))).toMatch(/was 110 ms +the same$/);
    expect(lineOf(tableOf(withValues([60, 61]), withValues([0, 0])))).toMatch(/ from nothing$/);
  });

  it('says what a kept run did not measure', () => {
    expect(lineOf(tableOf(result(), result({ rows: [] })))).toMatch(/was not measured$/);
  });

  it('does not hide a change behind one slow answer of a long series', () => {
    const series = (ms: number) => [...Array.from({ length: 29 }, (_, i) => ms + i / 100), ms * 9];
    const text = lineOf(tableOf(withValues(series(20)), withValues(series(10))));
    expect(text).toMatch(/ was 10\.1 ms +\+99 %$/);
  });

  it('says that a change comes from one figure alone', () => {
    const text = lineOf(tableOf(withValues([55]), withValues([110])));
    expect(text).toMatch(/was 110 ms +-50 %, measured once$/);
  });

  it('gives the way of a change from a figure under zero', () => {
    const text = lineOf(tableOf(withValues([2]), withValues([-1])));
    expect(text).toContain('+300 %');
  });

  it('says what a kept run had and this one has no more', () => {
    expect(lineOf(tableOf(result({ rows: [] }), result()))).toMatch(/ none now +was 110 ms$/);
  });
});

describe('a busy machine', () => {
  const { machine } = result();
  const ran = (...loopMs: [number, number]) => result({ machine: { ...machine, loopMs } });

  it.each([
    [ran(100, 109), false],
    [ran(100, 115), true],
    [ran(115, 100), true],
  ])('is told when it was during the run, %#', (of, busy) => {
    expect(tableOf(of).includes('The machine was busy')).toBe(busy);
  });

  it('is told when only one of the two runs had it', () => {
    expect(tableOf(ran(100, 101), ran(102, 103))).not.toContain('busier');
    expect(tableOf(ran(150, 151), ran(100, 101))).toContain('busier in one of the two runs');
  });
});

describe('a kept run that cannot be compared', () => {
  const { machine } = result();
  it.each([
    ['another part', { part: 'server' as const }, 'part'],
    ['another size', { size: 10000 as const }, 'size'],
    ['other settings', { settings: { runs: 3 } }, 'settings'],
    ['another number of cores', { machine: { ...machine, cores: 8 } }, 'cores'],
  ])('%s', (_, more, named) => {
    expect(cannotCompare(result(), result(more))).toContain(named);
  });

  it('is not one of another commit', () => {
    expect(cannotCompare(result(), result({ commit: 'def5678' }))).toBeNull();
  });
});
