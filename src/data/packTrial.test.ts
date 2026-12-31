import { describe, expect, it } from 'vitest';
import { packVerdict, type Tried } from './packTrial';
import type { Reach } from './probeTargets';

const row = (host: string, ok: boolean | null): Tried => ({
  host,
  test: { ok, exitCode: ok === null ? 3 : ok ? 0 : 2, tookMs: 400, output: '' },
  error: null,
});
const none = (host: string): Tried => ({ host, test: null, error: 'No answer' });
const names = (count: number) =>
  Array.from({ length: count }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);

/** Slurm nodes that a group drains, unless `over` says otherwise. */
const reach = (hosts: string[], over: Partial<Reach> = {}): Reach => ({
  hosts,
  missing: [],
  nodes: hosts,
  drained: { hosts, by: ['fn_compute'], unread: [] },
  ...over,
});
const NO_DRAIN = { nodes: [], drained: { hosts: [], by: [], unread: [] } };

const lines = (rows: Tried[], to: Reach | null) => packVerdict(rows, to).lines;

describe('packVerdict', () => {
  it('says that the probe would stop no host once every one was tried', () => {
    const [a, b, c] = names(3).map((n) => row(n, true)) as [Tried, Tried, Tried];
    const end = 'Once added, this probe would stop no host.';
    expect(lines([a], reach(names(1)))).toEqual([`It passes. ${end}`]);
    expect(lines([a, b], reach(names(2)))).toEqual([`Both pass. ${end}`]);
    expect(lines([a, b, c], reach(names(3)))).toEqual([`All 3 pass. ${end}`]);
    expect(packVerdict([a], reach(names(1)))).toMatchObject({ intent: 'success', failing: [] });
  });

  it('counts the hosts that were not tried, and promises nothing of them', () => {
    const four = names(4).map((n) => row(n, true));
    expect(lines(four, reach(names(384)))).toEqual([
      'None of the 4 fails. The other 380 were not tried.',
    ]);
    expect(lines(four, reach(names(5)))).toEqual([
      'None of the 4 fails. 1 other host was not tried.',
    ]);
    expect(lines(four.slice(0, 1), reach(names(384)))).toEqual([
      'It passes. The other 383 were not tried.',
    ]);
    // A group that BBUI does not know: how many are left is not known either.
    expect(lines(four, null)).toEqual(['None of the 4 fails.']);
  });

  it('names the hosts it would stop, and what Slurm would do', () => {
    const rows = names(4).map((n, i) => row(n, i !== 2));
    const said = packVerdict(rows, reach(names(384)));
    expect(said).toEqual({
      intent: 'warning',
      failing: ['c003'],
      lines: [
        '1 of 4 fails. Once added, this probe would stop c003 and Slurm would drain it. The other 380 were not tried. The trial itself stopped nothing.',
      ],
      allFail: false,
    });
    const two = names(4).map((n, i) => row(n, i > 1));
    expect(lines(two, reach(names(4)))[0]).toMatch(
      /^2 of 4 fail\. .* stop c\[001-002\] and Slurm would drain them\. /
    );
    expect(lines([row('c001', false)], reach(names(1)))[0]).toMatch(/^It fails\. Once added/);
  });

  it('counts the hosts that were not tried after a failure too', () => {
    const four = names(4).map((n) => row(n, false));
    const end = 'The trial itself stopped nothing.';
    expect(lines(four, reach(names(384)))).toEqual([
      `4 of 4 fail. Once added, this probe would stop c[001-004] and Slurm would drain them. The other 380 were not tried. ${end}`,
    ]);
    expect(lines(four, reach(names(5)))[0]).toMatch(
      /drain them\. 1 other host was not tried\. The trial/
    );
    expect(lines(four, reach(names(4)))[0]).not.toContain('not tried');
    expect(lines(four, null)).toEqual([`4 of 4 fail: c[001-004]. ${end}`]);
    expect(packVerdict(four, null, true).lines).toEqual([
      `4 of 4 fail: c[001-004]. BBUI cannot say how many others were not tried. ${end}`,
    ]);
  });

  it('counts no host that has left the list since the trial', () => {
    const four = names(4).map((n) => row(n, true));
    expect(lines(four, reach(names(3)))[0]).not.toContain('not tried');
    expect(lines(four, reach([...names(3), 'c009']))[0]).toContain('1 other host was not tried.');
  });

  it('tells a trial where every host that was checked fails', () => {
    const all = (rows: Tried[]) => packVerdict(rows, reach(names(384))).allFail;
    expect(all([row('c001', false), row('c002', false)])).toBe(true);
    // A host with no answer is no proof that the probe passes somewhere.
    expect(all([row('c001', false), row('c002', null), none('c003')])).toBe(true);
    expect(all([row('c001', false), row('c002', true)])).toBe(false);
    expect(all([row('c001', true)])).toBe(false);
    expect(all([row('c001', null), none('c002')])).toBe(false);
  });

  it.each([
    [NO_DRAIN, 'would put c001 in error. The trial'],
    [
      { nodes: null, drained: null },
      'would put c001 in error. BBUI cannot see whether Slurm would drain it. The trial',
    ],
    [
      { drained: { hosts: [], by: [], unread: ['fn_x'] } },
      'would put c001 in error. BBUI cannot see whether Slurm would drain it. The trial',
    ],
  ])('says what it knows of the drain: %j', (over, text) => {
    const rows = names(2).map((n) => row(n, n !== 'c001'));
    expect(lines(rows, reach(names(2), over))[0]).toContain(text);
  });

  it('says only which fail where the hosts of step 2 are not known', () => {
    expect(lines([row('c001', false), row('c002', true)], null)).toEqual([
      '1 of 2 fails: c001. The trial itself stopped nothing.',
    ]);
  });

  it('never says that a host with no answer passes', () => {
    const rows = [row('c001', true), row('c002', null), none('c003')];
    expect(packVerdict(rows, reach(names(3)))).toEqual({
      intent: 'warning',
      failing: [],
      allFail: false,
      lines: [
        'The one that was checked passes.',
        'Not checked on 1 host: c002.',
        'No result on 1 host: c003.',
      ],
    });
    expect(lines([...rows, row('c004', true)], reach(names(4)))[0]).toBe(
      'None of the 2 that were checked fails.'
    );
    // Neither says anything of the hosts that were not tried.
    expect(lines(rows, reach(names(384)))).toEqual([
      'The one that was checked passes. The other 381 were not tried.',
      'Not checked on 1 host: c002.',
      'No result on 1 host: c003.',
    ]);
    expect(lines([none('c001'), none('c002')], reach(names(2)))).toEqual([
      'The trial says nothing of this probe.',
      'No result on 2 hosts: c[001-002].',
    ]);
  });
});
