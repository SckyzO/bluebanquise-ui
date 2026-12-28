import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { readsAt } from '../../data/fixtures/snapshot';
import type { Host, HostDetail, ReadFailure, Snapshot } from '../../data/model';
import { fedState } from '../../data/rules';
import {
  HOUR,
  MINUTE,
  NOW,
  errorEvent,
  maintenanceDetail,
  makeAlert,
  makeBoard,
  makeHost,
  makeSnapshot,
  seededOps,
  type Ops,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { itemsOf } from '../operations/issues';
import { useOperations } from '../operations/useOperations';
import { reasonsOf, useHostReasons } from './hostReasons';

/** c001 with these packs, in the state they give it. */
function node(packs: Host['packs'], over: Partial<Host> = {}): Host {
  const said: Host['packs'] = { supervision: 'ok', operation: 'ok', slurm: 'ok', ...packs };
  return makeHost('c001', { packs: said, fed: fedState(Object.values(said)), ...over });
}

const itemsIn = ({ snapshot, board, details }: Ops) =>
  itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, DEFAULT_CONFIG.alerts.hostDown);

/** What is said of c001 in a snapshot of it alone. */
function reasonOf(
  host: Host,
  over: Partial<Snapshot> = {},
  { canRead = true, detail }: { canRead?: boolean; detail?: HostDetail } = {}
) {
  const snapshot = makeSnapshot({ hosts: [host], ...over });
  const details = new Map(detail && [[host.name, detail]]);
  const items = itemsIn({ snapshot, board: snapshot.board, details });
  return reasonsOf(snapshot, items, canRead).get(host.name);
}

const ROLES = [
  { who: 'an operator', canRead: true },
  { who: 'a viewer', canRead: false },
];

const failing = node({ supervision: 'error' }, { failed: ['ssh_check_dmesg_errors'] });
const firstSeen = { 'c001|check:ssh_check_dmesg_errors': NOW - HOUR };
const drained = node(
  { slurm: 'maintenance' },
  {
    slurm: 'drain',
    slurmReason: '[mlefevre] IB link flapping',
    slurmReasonAt: NOW - 3 * HOUR,
  }
);
const maintained = node({ supervision: 'maintenance' });
const swap = maintenanceDetail(maintained, {
  since: NOW - 2 * HOUR,
  by: 'jdoe',
  reason: 'DIMM B2 swap',
});
const neverProbed = node({ supervision: 'unknown' }, { neverProbed: true });

describe('a node just resumed', () => {
  it.each(ROLES)('says so to $who, though Now has no signal of it', ({ canRead }) => {
    const resuming = node({ slurm: 'error' }, { slurm: 'resuming' });
    expect(reasonOf(resuming, {}, { canRead })).toEqual({ text: 'Slurm: resuming', since: null });
  });
});

describe('a host with no probe checked', () => {
  const TEMPERATURE = 'check_prometheus@node_temperature';
  const unknown = (notChecked: string[], noneChecked: boolean) =>
    node({ supervision: 'unknown' }, { notChecked, noneChecked });

  it('says which, and not that its data is old', () => {
    expect(reasonOf(unknown([TEMPERATURE], true))).toEqual({
      text: 'Node temperature was not checked',
      since: null,
    });
    expect(reasonOf(unknown([TEMPERATURE, 'check_bmc'], true))?.text).toBe(
      '2 probes were not checked'
    );
    expect(reasonOf(unknown([TEMPERATURE], false))?.text).toBe('No fresh data from Supervision');
  });

  it('says first what another pack finds wrong', () => {
    const bmc = { ...unknown([TEMPERATURE], true), power: 'bmc' as const };
    expect(reasonOf(bmc)?.text).toBe('BMC error');
  });
});

describe('reasonsOf, from the signal that names the host in Now', () => {
  it('says nothing of a host that is OK, whatever fires on it', () => {
    const alerts = [makeAlert({ name: 'CpuTemperatureHigh', host: 'c001' })];
    expect(reasonOf(node({}), { alerts })).toBeUndefined();
  });

  it('names a check that fails, since it was first seen', () => {
    expect(reasonOf(failing, { board: makeBoard({ firstSeen }) })).toEqual({
      text: 'Kernel errors (dmesg)',
      since: NOW - HOUR,
    });
  });

  it('has no time for a signal that nobody dated', () => {
    expect(reasonOf(failing)).toEqual({ text: 'Kernel errors (dmesg)', since: null });
  });

  it('gives the reason of a drain, which a viewer does not read', () => {
    const since = NOW - 3 * HOUR;
    expect(reasonOf(drained)).toEqual({ text: 'Slurm: drained, IB link flapping', since });
    expect(reasonOf(drained, {}, { canRead: false })).toEqual({ text: 'Slurm: drained', since });
  });

  it('gives what the person wrote for a maintenance, which a viewer does not read', () => {
    const since = NOW - 2 * HOUR;
    expect(reasonOf(maintained, {}, { detail: swap })).toEqual({ text: 'DIMM B2 swap', since });
    expect(reasonOf(maintained, {}, { detail: swap, canRead: false })).toEqual({
      text: 'In maintenance',
      since,
    });
  });

  it.each(ROLES)('names the alert of a host never probed that is down, for $who', ({ canRead }) => {
    const down = makeAlert({
      name: 'NodeDown',
      host: 'c001',
      severity: 'critical',
      since: NOW - 5 * MINUTE,
    });
    expect(reasonOf(neverProbed, { alerts: [down] }, { canRead })).toEqual({
      text: 'Node down',
      since: NOW - 5 * MINUTE,
    });
  });

  it('gives every host that Now lists and that is not OK the label of its signal there', () => {
    const ops = seededOps();
    const items = itemsIn(ops);
    const listed = items.flatMap((item) => [...item.signals.values()]);
    const notOk = new Set(ops.snapshot.hosts.filter((h) => h.fed !== 'ok').map((h) => h.name));
    const signals = listed.filter((s) => notOk.has(s.host));
    // A check, a drain and a maintenance at least, or the seeds would prove little.
    expect(signals.map((s) => s.chip)).toEqual(
      expect.arrayContaining(['Error', 'Drained', 'Maintenance'])
    );
    const operator = reasonsOf(ops.snapshot, items, true);
    const viewer = reasonsOf(ops.snapshot, items, false);
    expect(new Set(operator.keys())).toEqual(notOk);
    for (const { host, label, publicLabel, since } of signals) {
      expect([host, operator.get(host)]).toEqual([host, { text: label, since }]);
      expect([host, viewer.get(host)]).toEqual([host, { text: publicLabel, since }]);
    }
  });
});

describe('reasonsOf, with no signal', () => {
  const unread = { ...readsAt(NOW), supervisionSummary: readsAt(null).supervisionSummary };
  const { sources } = makeSnapshot();
  const failure: ReadFailure = {
    kind: 'down',
    message: 'x',
    since: NOW - MINUTE,
    count: 3,
    refusedLogin: false,
  };
  /** The tile of a pack whose summary is a 404. */
  const absent = (pack: 'supervision' | 'operation' | 'slurm'): Partial<Snapshot> => ({
    sources: {
      ...sources,
      [pack]: { ...sources[pack], asOf: 0, failure: { ...failure, kind: 'absent' } },
    },
  });
  const silent = (pack: 'operation' | 'slurm'): Partial<Snapshot> => ({
    reads: { ...readsAt(NOW), [`${pack}Summary`]: { asOf: NOW - MINUTE, failure } },
  });
  const bmc = node({ operation: 'error' }, { power: 'bmc' });
  const allOld = { supervision: 'unknown', operation: 'unknown', slurm: 'unknown' } as const;

  const CASES: [string, Host, Partial<Snapshot>, string | null][] = [
    ['a BMC that does not answer', bmc, {}, 'BMC error'],
    [
      'the BMC before a Supervision that has not answered',
      node({ operation: 'error', supervision: 'unknown' }, { power: 'bmc' }),
      { reads: unread },
      'BMC error',
    ],
    [
      'not a BMC whose data is old',
      node({ operation: 'unknown' }, { power: 'bmc' }),
      {},
      'No fresh data from Operation',
    ],
    [
      // Its error is not in the state of the host, which does without the pack.
      'not a BMC of an Operation that no longer answers',
      { ...bmc, packs: { ...bmc.packs, supervision: 'unknown' }, fed: 'unknown' },
      silent('operation'),
      'No fresh data from Supervision',
    ],
    [
      'a Supervision that has not answered yet',
      node({ supervision: 'unknown' }),
      { reads: unread },
      'No data yet from Supervision',
    ],
    ['a host never probed', neverProbed, {}, 'Never probed'],
    ['old data of Supervision, first', node(allOld), {}, 'No fresh data from Supervision'],
    [
      'old data of Operation, then',
      node({ ...allOld, supervision: 'ok' }),
      {},
      'No fresh data from Operation',
    ],
    ['old data of Slurm, last', node({ slurm: 'unknown' }), {}, 'No fresh data from Slurm'],
    [
      'nothing of old data that is not what puts the host aside',
      node({ supervision: 'error', slurm: 'unknown' }),
      {},
      null,
    ],
    [
      'not a Slurm that the state does without',
      { ...node({ slurm: 'unknown' }), fed: 'unknown' },
      silent('slurm'),
      null,
    ],
    [
      'no pack that the site does not have',
      node({ operation: 'unknown', slurm: 'unknown' }),
      absent('operation'),
      'No fresh data from Slurm',
    ],
    [
      'no Supervision that the site does not have, while its summary is not read',
      makeHost('c001', { packs: {}, fed: 'unknown' }),
      { ...absent('supervision'), reads: unread },
      null,
    ],
    [
      'nothing when no pack knows the host',
      makeHost('c001', { packs: {}, fed: 'unknown' }),
      {},
      null,
    ],
  ];

  it.each(CASES)('says %s', (_, host, over, text) => {
    for (const { canRead } of ROLES) {
      expect(reasonOf(host, over, { canRead })).toEqual({ text, since: null });
    }
  });
});

describe('useHostReasons', () => {
  /** The detail of a host in error: its events alone, as a live site reads them. */
  const withError = (host: Host, at: number): HostDetail => ({
    ...maintenanceDetail(host, { since: null, by: '', reason: '' }),
    supervision: null,
    events: [errorEvent(host.name, at, ['ssh_check_dmesg_errors'])],
  });

  it('reads the details that Now reads, and says what Now says', () => {
    const inError = { ...failing, name: 'c002' };
    const details: Record<string, HostDetail> = {
      c001: swap,
      c002: withError(inError, NOW - 4 * HOUR),
    };
    const { source, watchHosts } = fakeSource(
      makeSnapshot({ hosts: [maintained, inError] }),
      (name) => details[name] ?? null
    );
    const wrapper = nowWrapper(source);
    const { result } = renderHook(() => useHostReasons(), { wrapper });
    expect([...result.current]).toEqual([
      ['c001', { text: 'DIMM B2 swap', since: NOW - 2 * HOUR }],
      ['c002', { text: 'Kernel errors (dmesg)', since: NOW - 4 * HOUR }],
    ]);
    expect(watchHosts.mock.calls).toEqual([
      [['c001'], 'maintenance'],
      [['c002'], 'error'],
    ]);
    const now = renderHook(() => useOperations('today', 'cause'), { wrapper }).result.current;
    for (const { host, label, since } of now.items.flatMap((i) => [...i.signals.values()])) {
      expect(result.current.get(host)).toEqual({ text: label, since });
    }
  });

  it('gives a viewer no text that someone typed', () => {
    const { source } = fakeSource(makeSnapshot({ hosts: [maintained] }), () => swap);
    const { result } = renderHook(() => useHostReasons(), {
      wrapper: nowWrapper(source, 'viewer'),
    });
    expect(result.current.get('c001')?.text).toBe('In maintenance');
  });

  it('is the same object until a reason or its time changes', () => {
    const first = makeSnapshot({ hosts: [failing] });
    const { source, publish } = fakeSource(first);
    const { result, rerender } = renderHook(() => useHostReasons(), {
      wrapper: nowWrapper(source),
    });
    const before = result.current;
    rerender();
    expect(result.current).toBe(before);
    // A tick of the clock, with nothing new.
    act(() => publish({ ...first, now: NOW + 1000 }));
    expect(result.current).toBe(before);
    act(() => publish({ ...first, now: NOW + 2000, board: makeBoard({ firstSeen }) }));
    expect([...result.current]).toEqual([
      ['c001', { text: 'Kernel errors (dmesg)', since: NOW - HOUR }],
    ]);
    act(() => publish({ ...first, now: NOW + 3000, hosts: [makeHost('c001')] }));
    expect(result.current.size).toBe(0);
  });
});
