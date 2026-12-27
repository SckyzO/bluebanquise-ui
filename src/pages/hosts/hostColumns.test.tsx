import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { makeHost } from '../operations/fixtures/ops';
import type { HostReason } from './hostReasons';
import { hostColumnKeys, hostColumns, nameWidth } from './hostColumns';

const EVERYTHING = {
  supervision: true,
  operation: true,
  slurm: true,
  rack: true,
  wide: true,
  roomy: true,
};
const NO_PACK = { supervision: false, operation: false, slurm: false };

/** Every column of a site with every pack. */
const columnsOf = (hosts: Host[], reasons: Record<string, HostReason> = {}) =>
  hostColumns({
    keys: hostColumnKeys(EVERYTHING),
    hosts,
    reasons: new Map(Object.entries(reasons)),
    canRead: true,
    supervision: true,
    slurmRead: true,
  });
const columnOf = (key: string, ...args: Parameters<typeof columnsOf>) =>
  columnsOf(...args).find((c) => c.key === key)!;

describe('hostColumnKeys', () => {
  const ALL = ['name', 'state', 'for', 'reason', 'supervision', 'power', 'slurm', 'group', 'rack'];
  const without = (...left: string[]) => ALL.filter((key) => !left.includes(key));

  it.each([
    ['everything', {}, ALL],
    ['below 1600 px', { wide: false }, without('supervision')],
    ['below 1400 px', { wide: false, roomy: false }, without('supervision', 'group')],
    ['no Supervision', { supervision: false }, without('supervision')],
    ['no Operation', { operation: false }, without('power')],
    ['no Slurm', { slurm: false }, without('slurm')],
    ['no pack', NO_PACK, ['name', 'group', 'rack']],
    ['no rack', { rack: false }, without('rack')],
  ])('with %s', (_, over, keys) => {
    expect(hostColumnKeys({ ...EVERYTHING, ...over })).toEqual(keys);
  });
});

describe('nameWidth', () => {
  it.each([
    [[], '6rem'],
    [['c001'], '6rem'],
    [['c001', 'x'.repeat(12), 'c002'], '8.3rem'],
    [['x'.repeat(19)], '11.975rem'],
    [['x'.repeat(40)], '12rem'],
  ])('of %j is %s', (names, width) => {
    expect(nameWidth(names)).toBe(width);
  });
});

describe('hostColumns', () => {
  it('has a width for each column but Reason, which takes the rest', () => {
    const hosts = [makeHost('x'.repeat(12), { group: 'y'.repeat(16), rack: 'r01' })];
    const widths = columnsOf(hosts).map(({ key, width, minWidth }) => [key, width, minWidth]);
    expect(widths).toEqual([
      ['name', '8.3rem', undefined],
      ['state', '9rem', undefined],
      ['for', '6rem', undefined],
      ['reason', undefined, '12rem'],
      ['supervision', '10.5rem', undefined],
      ['power', '8rem', undefined],
      ['slurm', '8rem', undefined],
      ['group', '10.4rem', undefined],
      ['rack', '6.5rem', undefined],
    ]);
  });

  it('aligns the durations on the end side, and nothing else', () => {
    const aligned = columnsOf([makeHost('c001')]).filter((c) => c.align !== undefined);
    expect(aligned.map((c) => [c.key, c.align])).toEqual([['for', 'end']]);
  });

  it('finds a host by its group and its Supervision state, a line each', () => {
    const host = makeHost('c001', { packs: { supervision: 'error' } });
    expect(columnOf('name', [host]).searchValue!(host)).toBe('c001\nfn_compute\nError');
    const unreported = makeHost('c002', { packs: {} });
    expect(columnOf('name', [unreported]).searchValue!(unreported)).toBe(
      'c002\nfn_compute\nNot in Supervision'
    );
  });

  it('sorts and finds what a reason says, and nothing where there is none', () => {
    const [known, unknown, ok] = ['c001', 'c002', 'c003'].map((name) => makeHost(name));
    const reasons = {
      c001: { text: 'Never probed', since: 5 },
      c002: { text: null, since: null },
    };
    const reason = columnOf('reason', [known!, unknown!, ok!], reasons);
    const since = columnOf('for', [known!, unknown!, ok!], reasons);
    expect([known!, unknown!, ok!].map(reason.sortValue!)).toEqual(['never probed', null, null]);
    expect([known!, unknown!, ok!].map(reason.searchValue!)).toEqual(['Never probed', '', '']);
    expect([known!, unknown!, ok!].map(since.sortValue!)).toEqual([5, null, null]);
  });
});
