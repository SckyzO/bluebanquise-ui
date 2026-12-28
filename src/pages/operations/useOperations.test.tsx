import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL, CAN_NOTHING, CAN_STORE } from '../../data/fixtures/can';
import { ConfigContext, validateConfig } from '../../config';
import type { Host, HostDetail, ReadState, Snapshot } from '../../data/model';
import { MAINTENANCE_MAX } from '../../data/production';
import { fromBbuiBoard } from '../../data/normalize/bbui';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { boardOf } from '../../sim/serialize/bbui';
import { simStore } from '../../sim/store';
import { createWorld } from '../../sim/world';
import { makeReturn } from './fixtures/back';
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
  playScenario,
} from './fixtures/ops';
import { BOARD_UNREAD, fakeSource, nowWrapper, storeSource } from './fixtures/source';
import { maintenanceNode } from './fixtures/stages';
import { handoverOf } from './handover';
import { useErrorDetails, useMaintenanceDetails, useOperations } from './useOperations';
import { useReportFirstSeen } from './useReportFirstSeen';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

// The GPU scenario runs the 488 hosts for minutes of simulated time, rendering at every tick: past
// Vitest's 5 s on a GitHub runner.
const SCENARIO_TIMEOUT = 30_000;

/** A node whose dmesg check fails with no Error event naming it: a signal with no time. */
const failing = (name: string): Host =>
  makeHost(name, {
    packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
    failed: ['ssh_check_dmesg_errors'],
  });

describe('useReportFirstSeen', () => {
  it('drops a report that fails, with no toast, and sends the next one at its time', async () => {
    const hosts = [failing('c001')];
    const { source, publish } = fakeSource(makeSnapshot({ hosts }));
    const sent: unknown[][] = [];
    // No spy, which would handle the rejection itself: left alone, it fails the run.
    const reportFirstSeen = (...report: unknown[]) => {
      sent.push(report);
      return Promise.reject(new Error('The store does not answer'));
    };
    const failingStore = { ...source, store: { ...source.store, reportFirstSeen } };
    renderHook(() => useReportFirstSeen(), { wrapper: nowWrapper(failingStore) });
    await act(async () => {});
    expect(sent).toHaveLength(1);
    for (const said of [toast.error, toast.warning]) expect(said).not.toHaveBeenCalled();
    act(() => publish(makeSnapshot({ hosts, now: NOW + 10 * MINUTE })));
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual([NOW + 10 * MINUTE, ['c001|check:ssh_check_dmesg_errors'], [], false]);
  });

  it('reports the untimed keys on a change, a new revision and every 10 minutes, not every tick', () => {
    const first = makeSnapshot({ hosts: [failing('c001'), makeHost('c002')] });
    const { source, reportFirstSeen, publish } = fakeSource(first);
    renderHook(() => useReportFirstSeen(), { wrapper: nowWrapper(source) });
    expect(reportFirstSeen).toHaveBeenCalledTimes(1);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(
      NOW,
      ['c001|check:ssh_check_dmesg_errors'],
      [],
      false
    );

    const at = (ms: number, over: Partial<Snapshot> = {}) =>
      makeSnapshot({ hosts: first.hosts, board: first.board, now: NOW + ms, ...over });
    act(() => {
      for (let s = 1; s <= 30; s++) publish(at(s * 1000));
    });
    expect(reportFirstSeen).toHaveBeenCalledTimes(1);

    const both = [failing('c001'), failing('c002')];
    act(() => publish(at(31_000, { hosts: both })));
    expect(reportFirstSeen).toHaveBeenCalledTimes(2);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(
      NOW + 31_000,
      ['c001|check:ssh_check_dmesg_errors', 'c002|check:ssh_check_dmesg_errors'],
      [],
      false
    );

    // Another write to the store: the keys go again.
    const board = makeBoard({ revision: 2 });
    act(() => publish(at(32_000, { hosts: both, board })));
    expect(reportFirstSeen).toHaveBeenCalledTimes(3);

    // Every 10 minutes, so a key the store keeps never goes a day without being sent.
    act(() => publish(at(10 * MINUTE - 1000, { hosts: both, board })));
    expect(reportFirstSeen).toHaveBeenCalledTimes(3);
    act(() => publish(at(10 * MINUTE, { hosts: both, board })));
    expect(reportFirstSeen).toHaveBeenCalledTimes(4);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(
      NOW + 10 * MINUTE,
      ['c001|check:ssh_check_dmesg_errors', 'c002|check:ssh_check_dmesg_errors'],
      [],
      false
    );
  });

  it('sends nothing for a viewer; reports at once for an operator, and for another user', () => {
    const first = makeSnapshot({ hosts: [failing('c001')] });
    const { source, reportFirstSeen, publish } = fakeSource(first);
    // One wrapper for the whole test, reading the role as it is: a new one would mount the hook
    // again, which reports whatever the hook does.
    let role: Role = 'viewer';
    function Wrapper({ children }: { children: ReactNode }) {
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
            {children}
          </RoleContext>
        </DataSourceProvider>
      );
    }
    const { rerender } = renderHook(() => useReportFirstSeen(), { wrapper: Wrapper });
    // The keys carry Slurm reasons: phase 2's store answers a viewer 403, so the UI sends nothing,
    // not even when a key comes.
    expect(reportFirstSeen).not.toHaveBeenCalled();
    const both = [failing('c001'), failing('c002')];
    act(() => publish({ ...first, hosts: both }));
    expect(reportFirstSeen).not.toHaveBeenCalled();

    // An operator's report goes at once.
    role = 'operator';
    rerender();
    expect(reportFirstSeen).toHaveBeenCalledTimes(1);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(
      NOW,
      ['c001|check:ssh_check_dmesg_errors', 'c002|check:ssh_check_dmesg_errors'],
      [],
      false
    );
    rerender();
    expect(reportFirstSeen).toHaveBeenCalledTimes(1);

    // Another user, as the board names who reads it: the same revision, the same keys.
    const alice = makeBoard({ me: { user: 'alice', lastVisit: null } });
    act(() => publish({ ...first, hosts: both, board: alice }));
    expect(reportFirstSeen).toHaveBeenCalledTimes(2);
  });

  it('sends nothing before the board has answered, then the keys at once', () => {
    const read = makeSnapshot({ hosts: [failing('c001')] });
    const { source, reportFirstSeen, publish } = fakeSource({
      ...read,
      reads: { ...read.reads, board: { asOf: null, failure: null } },
    });
    renderHook(() => useReportFirstSeen(), { wrapper: nowWrapper(source) });
    expect(reportFirstSeen).not.toHaveBeenCalled();
    // The board that comes is the same: its read alone tells that it was read.
    act(() => publish(read));
    expect(reportFirstSeen.mock.calls).toEqual([
      [NOW, ['c001|check:ssh_check_dmesg_errors'], [], false],
    ]);
  });

  it.each(['supervision', 'slurm'] as const)(
    'adds no key while %s is not read, in a hidden tab, then sends them as they are',
    (pack) => {
      const first = makeSnapshot({ hosts: [failing('c001')] });
      const { source, reportFirstSeen, publish } = fakeSource(first);
      renderHook(() => useReportFirstSeen(), { wrapper: nowWrapper(source) });
      reportFirstSeen.mockClear();
      // Its states are those of when the tab was hidden: another page may have seen them end.
      const frozen = (now: number) => {
        const { sources } = makeSnapshot({ now });
        const tile = { ...sources[pack], judgedAt: NOW };
        return makeSnapshot({ hosts: first.hosts, now, sources: { ...sources, [pack]: tile } });
      };
      act(() => publish(frozen(NOW + 10 * MINUTE)));
      act(() => publish(frozen(NOW + 20 * MINUTE)));
      act(() => publish(makeSnapshot({ hosts: [makeHost('c001')], now: NOW + 21 * MINUTE })));
      const keys = ['c001|check:ssh_check_dmesg_errors'];
      expect(reportFirstSeen.mock.calls).toEqual([
        [NOW + 10 * MINUTE, keys, [], true],
        [NOW + 20 * MINUTE, keys, [], true],
        [NOW + 21 * MINUTE, [], [], false],
      ]);
    }
  );

  it('reports a key that ended when it can say so, though nothing else has changed', () => {
    const key = 'c001|check:ssh_check_dmesg_errors';
    const board = makeBoard({ firstSeen: { [key]: NOW } });
    const { source, reportFirstSeen, publish } = fakeSource(
      makeSnapshot({ hosts: [failing('c001')], board })
    );
    renderHook(() => useReportFirstSeen(), { wrapper: nowWrapper(source) });
    const repaired = (now: number) =>
      act(() => publish(makeSnapshot({ hosts: [makeHost('c001')], board, now })));
    // Repaired at once: what the page read may be of before the key was seen, for 90 s.
    repaired(NOW + 10_000);
    repaired(NOW + 90_000);
    expect(reportFirstSeen).toHaveBeenCalledTimes(2);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(NOW + 10_000, [], [], false);
    repaired(NOW + 91_000);
    repaired(NOW + 92_000);
    expect(reportFirstSeen).toHaveBeenCalledTimes(3);
    expect(reportFirstSeen).toHaveBeenLastCalledWith(
      NOW + 91_000,
      [],
      [{ key, at: NOW + 1000 }],
      false
    );
  });

  it('sends nothing for an operator on a source without a store', () => {
    const { source, reportFirstSeen } = fakeSource(makeSnapshot({ hosts: [failing('c001')] }));
    renderHook(() => useReportFirstSeen(), {
      wrapper: nowWrapper({ ...source, can: CAN_NOTHING }),
    });
    expect(reportFirstSeen).not.toHaveBeenCalled();
  });
});

/** A store that keeps what the pages report, its clock at `ms` after NOW, and pages of Now on it. */
function storeOfPages() {
  const world = createWorld(NOW);
  const jdoe = { user: 'jdoe', role: 'operator' } as const;
  const board = () => fromBbuiBoard(boardOf(world, jdoe, NOW));
  function open() {
    const { source, publish } = fakeSource(makeSnapshot({ board: board() }));
    const reportFirstSeen = vi.fn<DataSource['store']['reportFirstSeen']>(async (...report) =>
      simStore(world, jdoe).reportFirstSeen(...report)
    );
    const { result } = renderHook(
      () => {
        useReportFirstSeen();
        return useOperations('today', 'cause').items;
      },
      { wrapper: nowWrapper({ ...source, store: { ...source.store, reportFirstSeen } }) }
    );
    /** The nodes and the start of each line, once the store has the report and the page its board. */
    const at = (ms: number, hosts: Host[]) => {
      world.now = NOW + ms;
      const show = () => publish(makeSnapshot({ hosts, now: world.now, board: board() }));
      act(show);
      act(show);
      return result.current.map((i) => [i.hosts, i.start - NOW, i.startIsFallback]);
    };
    return { at, reportFirstSeen };
  }
  return { open, revision: () => world.bbui.revision, board };
}

describe('a failure with no time of its own', () => {
  const ok = (name: string) => makeHost(name);
  // Supervision has no fresh data on it.
  const silent = (name: string) =>
    makeHost(name, { packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' } });

  it('starts over once the check was repaired: two nodes that fail together are one line', () => {
    const { at } = storeOfPages().open();
    expect(at(0, [failing('c001'), ok('c002')])).toEqual([[['c001'], 0, false]]);
    expect(at(HOUR, [ok('c001'), ok('c002')])).toEqual([]);
    expect(at(7 * HOUR, [failing('c001'), failing('c002')])).toEqual([
      [['c001', 'c002'], 7 * HOUR, false],
    ]);
  });

  it('keeps its age while its pack does not answer', () => {
    const { at } = storeOfPages().open();
    at(0, [failing('c001')]);
    expect(at(HOUR, [silent('c001')])).toEqual([]);
    expect(at(2 * HOUR, [failing('c001')])).toEqual([[['c001'], 0, false]]);
  });

  it('is settled between two pages, one of which has lost its pack', () => {
    const store = storeOfPages();
    const [fresh, late] = [store.open(), store.open()];
    for (const page of [fresh, late]) page.at(0, [failing('c001')]);
    const pages = [fresh, late].map((page) => page.reportFirstSeen);
    const before = store.revision();
    for (const report of pages) report.mockClear();
    // Repaired after an hour. What the late page read last says that it fails, for three refreshes.
    for (let s = 0; s <= 600; s += 10) {
      fresh.at(HOUR + s * 1000, [ok('c001')]);
      late.at(HOUR + s * 1000, [s <= 90 ? failing('c001') : silent('c001')]);
    }
    expect(store.board().firstSeen.size).toBe(0);
    // It ends, the late page brings it back, it ends again.
    expect(store.revision() - before).toBe(3);
    for (const report of pages) expect(report.mock.calls.length).toBeLessThan(10);
  });
});

describe('useMaintenanceDetails', () => {
  it('reads the details of the nodes in maintenance, once per snapshot', () => {
    const node = makeHost('c020', {
      packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
    });
    const detail = maintenanceDetail(node, { since: NOW - HOUR, by: 'jdoe', reason: 'BIOS' });
    const snapshot = makeSnapshot({ hosts: [makeHost('c001'), node] });
    const { source, hostDetail, publish } = fakeSource(snapshot, (name) =>
      name === 'c020' ? detail : null
    );
    const { result, rerender } = renderHook(() => useMaintenanceDetails(), {
      wrapper: nowWrapper(source),
    });
    expect([...result.current]).toEqual([['c020', detail]]);
    expect(hostDetail.mock.calls).toEqual([['c020']]);
    rerender();
    expect(hostDetail).toHaveBeenCalledTimes(1);
    act(() => publish({ ...snapshot, now: NOW + 1000 }));
    expect(hostDetail).toHaveBeenCalledTimes(2);
  });

  const inMaintenance = (name: string) =>
    makeHost(name, { packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' } });

  it('has them read while it is open, and again when another node joins them', () => {
    const snapshot = makeSnapshot({ hosts: [makeHost('c001'), inMaintenance('c020')] });
    const { source, watchHosts, unwatch, publish } = fakeSource(snapshot);
    const { unmount } = renderHook(() => useMaintenanceDetails(), {
      wrapper: nowWrapper(source),
    });
    expect(watchHosts.mock.calls).toEqual([[['c020'], 'maintenance']]);
    // The same nodes: nothing to ask again.
    act(() => publish({ ...snapshot, now: NOW + 1000 }));
    expect(watchHosts).toHaveBeenCalledTimes(1);
    act(() => publish({ ...snapshot, hosts: [...snapshot.hosts, inMaintenance('c021')] }));
    expect(watchHosts).toHaveBeenLastCalledWith(['c020', 'c021'], 'maintenance');
    expect(unwatch).toHaveBeenCalledTimes(1);
    unmount();
    expect(unwatch).toHaveBeenCalledTimes(2);
  });

  it('has nothing read with no node in maintenance, nor for who only counts them', () => {
    const quiet = fakeSource(makeSnapshot({ hosts: [makeHost('c001')] }));
    renderHook(() => useMaintenanceDetails(), { wrapper: nowWrapper(quiet.source) });
    expect(quiet.watchHosts).not.toHaveBeenCalled();
    const counted = fakeSource(makeSnapshot({ hosts: [inMaintenance('c020')] }));
    renderHook(() => useMaintenanceDetails({ watch: false }), {
      wrapper: nowWrapper(counted.source),
    });
    expect(counted.hostDetail).toHaveBeenCalledWith('c020');
    expect(counted.watchHosts).not.toHaveBeenCalled();
  });

  it('leaves out a node whose detail is loading', () => {
    const { source } = fakeSource(makeSnapshot({ hosts: [inMaintenance('c020')] }), () => ({
      status: 'loading',
    }));
    const { result } = renderHook(() => useMaintenanceDetails(), { wrapper: nowWrapper(source) });
    expect([...result.current]).toEqual([]);
  });
});

describe('useErrorDetails', () => {
  const inError = (name: string, over: Partial<Host> = {}) =>
    makeHost(name, {
      failed: ['ssh_check_dmesg_errors'],
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      ...over,
    });

  it('has the events of the nodes in error read, not of those in maintenance or gone silent', () => {
    const snapshot = makeSnapshot({
      hosts: [
        makeHost('c001'),
        inError('c002'),
        inError('c003', { failed: [], latched: true }),
        inError('c004', { packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' } }),
        inError('c005', { packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' } }),
      ],
    });
    const { source, watchHosts, unwatch } = fakeSource(snapshot);
    const { unmount } = renderHook(() => useErrorDetails(), { wrapper: nowWrapper(source) });
    expect(watchHosts.mock.calls).toEqual([[['c002', 'c003'], 'error']]);
    unmount();
    expect(unwatch).toHaveBeenCalledTimes(1);
  });

  it('has nothing read for who only counts them', () => {
    const { source, watchHosts } = fakeSource(makeSnapshot({ hosts: [inError('c002')] }));
    renderHook(() => useErrorDetails({ watch: false }), { wrapper: nowWrapper(source) });
    expect(watchHosts).not.toHaveBeenCalled();
  });
});

describe('useOperations', () => {
  it('counts the same items for the Overview as for Now, whatever events are read', () => {
    const bmc = (name: string) =>
      makeHost(name, {
        failed: ['check_bmc'],
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      });
    const failedAt: Record<string, number> = { c017: NOW - 3 * HOUR, c330: NOW - 6 * HOUR };
    const read = (name: string) => ({
      ...maintenanceDetail(bmc(name), { since: null, by: '', reason: '' }),
      supervision: null,
      events: [errorEvent(name, failedAt[name]!, ['check_bmc'])],
    });
    const snapshot = makeSnapshot({ hosts: [bmc('c017'), bmc('c330')] });
    const count = (detail: Parameters<typeof fakeSource>[1], watch: boolean) =>
      renderHook(() => useOperations('today', 'cause', { watch }), {
        wrapper: nowWrapper(fakeSource(snapshot, detail).source),
      }).result.current.stages.counters.detected.count;
    const counts = [read, () => null].flatMap((d) => [count(d, true), count(d, false)]);
    expect(counts).toEqual([1, 1, 1, 1]);
  });

  it('dates a failed check from the events of its node, and keeps it out of the maintenances', () => {
    const node = makeHost('c017', {
      latched: true,
      failed: ['ssh_check_dmesg_errors'],
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
    });
    const detail = {
      ...maintenanceDetail(node, { since: null, by: '', reason: '' }),
      supervision: null,
      events: [errorEvent('c017', NOW - 3 * HOUR, ['ssh_check_dmesg_errors'])],
    };
    const { source } = fakeSource(makeSnapshot({ hosts: [node] }), () => detail);
    const { result } = renderHook(() => useOperations('today', 'cause'), {
      wrapper: nowWrapper(source),
    });
    expect(result.current.items).toMatchObject([
      { title: 'Kernel errors (dmesg)', start: NOW - 3 * HOUR, startIsFallback: false },
    ]);
    expect([...result.current.details]).toEqual([]);
  });

  // c001 came back 20 hours ago, before midnight; c002 an hour ago; c003 too, but an alert fires
  // on it now.
  const hosts = [makeHost('c001'), makeHost('c002'), makeHost('c003')];
  const back = [
    makeReturn({ id: 'j-3', hosts: ['c003'], at: NOW - HOUR }),
    makeReturn({ id: 'j-2', hosts: ['c002'], at: NOW - HOUR }),
    makeReturn({ id: 'j-1', hosts: ['c001'], at: NOW - 20 * HOUR }),
  ];
  const alerts = [makeAlert({ name: 'NodeHighLoad', host: 'c003', since: NOW - 10 * MINUTE })];
  const render = (snapshot: Snapshot, window: 'today' | 'visit') =>
    renderHook(() => useOperations(window, 'cause'), {
      wrapper: nowWrapper(fakeSource(snapshot).source),
    }).result.current;
  // The Back today rows, in the table's order: the oldest return first.
  const backOf = (ops: ReturnType<typeof render>) =>
    ops.stages.rows.filter((r) => r.stage === 'back').map((r) => r.hosts[0]);

  it('Back today starts at midnight; with ?since=visit, where the band starts: the last visit, else 24 hours back', () => {
    const visited = makeBoard({ me: { user: 'jdoe', lastVisit: NOW - 22 * HOUR }, back });
    const snapshot = makeSnapshot({ hosts, alerts, board: visited });

    const today = render(snapshot, 'today');
    // c003 is in an item: not back, whatever its return says.
    expect(backOf(today)).toEqual(['c002']);
    expect(today.stages.counters.back).toMatchObject({ label: 'Back today', count: 1 });

    const since = render(snapshot, 'visit');
    expect(backOf(since)).toEqual(['c001', 'c002']);
    expect(since.stages.counters.back).toMatchObject({
      label: 'Returned since your visit',
      count: 2,
    });
    expect(handoverOf(since.items, visited, snapshot).returned).toBe(2);

    const none = makeSnapshot({ hosts, alerts, board: makeBoard({ back }) });
    const day = render(none, 'visit');
    expect(backOf(day)).toEqual(['c001', 'c002']);
    expect(day.stages.counters.back).toMatchObject({ label: 'In the last 24 hours', count: 2 });
    expect(handoverOf(day.items, none.board, none).returned).toBe(2);
  });

  describe('waiting', () => {
    const waitingOn = (can: Can, board: ReadState, over: Partial<Snapshot> = {}) => {
      const { source } = fakeSource(makeSnapshot({ hosts, ...over }));
      return renderHook(() => useOperations('today', 'cause'), {
        wrapper: nowWrapper(storeSource(source, board, can)),
      }).result.current.waiting;
    };
    const store = { read: BOARD_UNREAD, source: "BBUI's store", since: null };

    it('has the store for who is on the issues, until its board has answered', () => {
      expect(waitingOn(CAN_STORE, BOARD_UNREAD)).toEqual({
        detected: store,
        taken: store,
        maintenance: null,
      });
      const none = { detected: null, taken: null, maintenance: null };
      expect(waitingOn(CAN_STORE, { asOf: NOW, failure: null })).toEqual(none);
      // Then its failures are the banner's.
      const failure = {
        kind: 'down',
        message: 'BBUI does not answer.',
        since: NOW - MINUTE,
        count: 3,
        refusedLogin: false,
      } as const;
      expect(waitingOn(CAN_STORE, { asOf: NOW - HOUR, failure })).toEqual(none);
      expect(waitingOn(CAN_STORE, { asOf: null, failure })).toMatchObject({
        detected: { read: { failure }, source: "BBUI's store" },
      });
    });

    it('has it after what the packs and the alerts miss', () => {
      const { sources } = makeSnapshot();
      const slurm = { ...sources.slurm, asOf: NOW - HOUR };
      const said = waitingOn(CAN_STORE, BOARD_UNREAD, { sources: { ...sources, slurm } });
      expect(said).toMatchObject({
        detected: { source: 'Slurm', since: NOW - HOUR },
        taken: { source: 'Slurm', since: NOW - HOUR },
        maintenance: null,
      });
    });

    it('never has it on a source without one', () => {
      expect(waitingOn(CAN_NOTHING, BOARD_UNREAD)).toEqual({
        detected: null,
        taken: null,
        maintenance: null,
      });
    });
  });

  describe('tooMany', () => {
    const maintenance = { since: NOW - HOUR, by: 'jdoe', reason: 'BIOS' };
    const never: ReadState = { asOf: null, failure: null };
    // One more than a live site reads, the last by name first.
    const crowd = Array.from({ length: MAINTENANCE_MAX + 1 }, (_, i) =>
      maintenanceNode(`n${String(i + 1).padStart(3, '0')}`, maintenance, {
        record: NOW - 30 * MINUTE,
        probed: NOW - 20 * MINUTE,
      })
    ).reverse();
    const last = crowd[0]!.host.name;
    const nowOf = (bend: (detail: HostDetail) => HostDetail, role: Role = 'operator') => {
      const { source } = fakeSource(makeSnapshot({ hosts: crowd.map((n) => n.host) }), (name) => {
        const { detail } = crowd.find((n) => n.host.name === name)!;
        return name === last ? bend(detail) : detail;
      });
      return renderHook(() => useOperations('today', 'cause'), {
        wrapper: nowWrapper({ ...source, can: CAN_STORE }, role),
      }).result.current;
    };
    const noRecord = (d: HostDetail): HostDetail => ({
      ...d,
      store: { claim: null, notes: [], logbook: [] },
      reads: { ...d.reads, store: never },
    });

    it('is null once every one of them is read', () => {
      expect(nowOf((d) => d).tooMany).toBeNull();
    });

    it('counts them while one past the hundred has neither its detail nor its record', () => {
      const now = nowOf((d) => ({ ...noRecord(d), supervision: null }));
      expect(now.tooMany).toBe(101);
      const row = now.stages.rows.find((r) => r.hosts.includes(last))!;
      expect(row).toMatchObject({ hosts: [last], ready: 0, lastUpdate: { kind: 'unknown' } });
      expect(now.stages.counters.maintenance.line).toBe('101 nodes');
    });

    it('counts them while its record alone is not read', () => {
      const now = nowOf(noRecord);
      expect(now.tooMany).toBe(101);
      expect(now.stages.rows[0]!.lastUpdate).toEqual({ kind: 'unknown' });
    });

    it('is not for a viewer, who sees who and why of none', () => {
      expect(nowOf(noRecord, 'viewer').tooMany).toBeNull();
    });
  });

  it('names the packs with no fresh data, and counts the firing alerts about no host', () => {
    const base = makeSnapshot({ hosts, alerts });
    const snapshot: Snapshot = {
      ...base,
      alerts: [
        ...alerts,
        makeAlert({ name: 'Watchdog', host: null }),
        makeAlert({ name: 'TargetDown', host: null, state: 'pending' }),
      ],
      sources: {
        ...base.sources,
        operation: { ...base.sources.operation, asOf: 0 },
        slurm: { ...base.sources.slurm, asOf: NOW - 10 * MINUTE },
      },
    };
    const ops = render(snapshot, 'today');
    expect(ops.stale).toEqual([
      { pack: 'operation', since: null },
      { pack: 'slurm', since: NOW - 10 * MINUTE },
    ]);
    expect(ops.hostless).toBe(1);
    expect(ops.items.map((i) => i.hosts)).toEqual([['c003']]);
    expect(ops.board).toBe(snapshot.board);
  });

  it('reads which alert says that a host is down from the configuration', () => {
    const snapshot = makeSnapshot({
      hosts,
      alerts: [makeAlert({ name: 'HostGone', host: 'c001' })],
    });
    const { config } = validateConfig({ alerts: { hostDown: 'alertname="HostGone"' } });
    const Now = nowWrapper(fakeSource(snapshot).source);
    const { result } = renderHook(() => useOperations('today', 'cause'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ConfigContext value={{ config, warning: null }}>
          <Now>{children}</Now>
        </ConfigContext>
      ),
    });
    expect(result.current.items.map((i) => i.title)).toEqual(['Node down']);
    expect(render(snapshot, 'today').items.map((i) => i.title)).toEqual(['HostGone']);
  });
});

describe('the GPU scenario', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it(
    'g042 is In maintenance after step 5, then Back today after the last step',
    () => {
      const play = playScenario('gpu');
      const { result } = renderHook(() => useOperations('today', 'cause'), {
        wrapper: nowWrapper(play.source),
      });
      const g042 = () => result.current.stages.rows.find((r) => r.hosts.includes('g042'));
      act(() => play.step(5));
      expect(g042()).toMatchObject({ stage: 'maintenance' });
      act(() => play.step(3));
      expect(g042()).toMatchObject({
        stage: 'back',
        who: { holders: [{ user: 'jdoe', mine: true }] },
      });
      expect(result.current.items.some((i) => i.hosts.includes('g042'))).toBe(false);
      play.unsubscribe();
    },
    SCENARIO_TIMEOUT
  );
});
