import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { Claim, ClusterEvent, HostDetail } from '../../data/model';
import { expand, fold } from '../../data/nodeset';
import { noUpdateText } from './age';
import { backRowsOf } from './backToday';
import { itemsOf } from './issues';
import {
  HOUR,
  MINUTE,
  NOW,
  errorEvent,
  maintenanceDetail,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeItem,
  makeSnapshot,
  playScenario,
  seededOps,
} from './fixtures/ops';
import { makeReturn } from './fixtures/back';
import { BOARD_UNREAD } from './fixtures/source';
import {
  TODAY,
  maintenanceNode,
  makeBack,
  makeClaim,
  makeEntry,
  stagesInput,
} from './fixtures/stages';
import { filterRows, freeHosts } from './rows';
import { nextStep, stagesOf, stepsOfHosts, type Row, type StagesInput } from './stages';

// The GPU scenario runs the 488 hosts for minutes of simulated time: past Vitest's 5 s on a GitHub
// runner.
const SCENARIO_TIMEOUT = 20_000;

/** The seeded world at NOW, as Now reads it, with the returns a case gives. */
function seeded(over: Partial<StagesInput> = {}): StagesInput {
  const { snapshot, board, details } = seededOps();
  return stagesInput({
    items: itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, DEFAULT_CONFIG.alerts.hostDown),
    board,
    snapshot,
    details,
    ...over,
  });
}

const rowOf = (rows: Row[], host: string) => rows.find((r) => r.hosts.includes(host))!;

describe('the last update of a row whose nodes failed days apart', () => {
  it('keeps a drain set since its node failed, and drops one from before', () => {
    const failing = (name: string, drainedAt: number) =>
      makeHost(name, {
        latched: true,
        failed: ['ssh'],
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
        slurm: 'drain',
        slurmReason: '[jdoe] ssh',
        slurmReasonAt: drainedAt,
      });
    const lastUpdate = (drainedAt: number, firstFailedAt: number | null = NOW - 72 * HOUR) => {
      const hosts = [failing('c001', drainedAt), makeHost('c002', { failed: ['ssh'] })];
      const snapshot = makeSnapshot({ hosts });
      const failedAt = [firstFailedAt, NOW - 2 * MINUTE];
      const details = new Map<string, HostDetail>(
        hosts.map((h, i) => [
          h.name,
          {
            ...maintenanceDetail(h, { since: null, by: '', reason: '' }),
            events: failedAt[i] === null ? [] : [errorEvent(h.name, failedAt[i]!, ['ssh'])],
          },
        ])
      );
      const { board } = snapshot;
      const hostDown = DEFAULT_CONFIG.alerts.hostDown;
      const items = itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, hostDown);
      expect(items).toMatchObject([{ hosts: ['c001', 'c002'], start: NOW - 2 * MINUTE }]);
      return stagesOf(stagesInput({ items, board, snapshot, details })).rows[0]!.lastUpdate;
    };
    expect(lastUpdate(NOW - 48 * HOUR)).toMatchObject({ entryKind: 'drain', by: 'jdoe' });
    expect(lastUpdate(NOW - 80 * HOUR)).toBeNull();
    // Its events are not read: nothing says that the drain is from before.
    expect(lastUpdate(NOW - 48 * HOUR, null)).toMatchObject({ entryKind: 'drain', by: 'jdoe' });
  });
});

describe('stages and who', () => {
  it('Detected and Assigned follow the claims; a partial claim reads "jdoe, on 21 of 32 nodes"; a maintenance with no claim reads "started by mlefevre"', () => {
    const rack = makeItem({ hosts: expand('c[129-160]') });
    const free = makeItem({ hosts: ['c001'] });
    const quiet = makeItem({
      hosts: ['g013'],
      kind: 'maintenance',
      maintenance: { by: 'mlefevre', reason: 'GPU firmware update', since: NOW - HOUR },
    });
    const held = makeItem({
      hosts: ['g014'],
      kind: 'maintenance',
      maintenance: { by: 'mlefevre', reason: 'GPU firmware update', since: NOW - HOUR },
    });
    // Supervision says maintenance, its detail is not read yet: nobody is named.
    const unread = makeItem({
      hosts: ['g015'],
      kind: 'maintenance',
      maintenance: { by: '', reason: '', since: NOW },
    });
    const board = makeBoard({
      claims: [makeClaim('c-1', expand('c[129-149]'), 'jdoe'), makeClaim('c-2', ['g014'], 'alice')],
    });
    const { rows } = stagesOf(stagesInput({ items: [rack, free, quiet, held, unread], board }));
    const who = (host: string) => {
      const r = rowOf(rows, host);
      return [r.stage, r.who];
    };
    expect(who('c129')).toEqual([
      'taken',
      {
        holders: [{ user: 'jdoe', count: 21, hosts: expand('c[129-149]'), mine: true }],
        total: 32,
        mine: true,
        startedBy: null,
        unknown: false,
      },
    ]);
    expect(who('c001')).toEqual([
      'detected',
      { holders: [], total: 1, mine: false, startedBy: null, unknown: false },
    ]);
    expect(who('g013')).toEqual([
      'maintenance',
      { holders: [], total: 1, mine: false, startedBy: 'mlefevre', unknown: false },
    ]);
    expect(who('g014')).toEqual([
      'maintenance',
      {
        holders: [{ user: 'alice', count: 1, hosts: ['g014'], mine: false }],
        total: 1,
        mine: false,
        startedBy: null,
        unknown: false,
      },
    ]);
    expect(who('g015')).toEqual([
      'maintenance',
      { holders: [], total: 1, mine: false, startedBy: null, unknown: false },
    ]);
  });

  it('holders read most nodes first, then by name', () => {
    const item = makeItem({ hosts: expand('c[001-006]') });
    const board = makeBoard({
      claims: [
        makeClaim('c-1', ['c001'], 'mlefevre'),
        makeClaim('c-2', ['c002', 'c003'], 'jdoe'),
        makeClaim('c-3', ['c004'], 'alice'),
        makeClaim('c-4', ['c005', 'c006'], 'akim'),
      ],
    });
    const [row] = stagesOf(stagesInput({ items: [item], board })).rows;
    expect(row.who.holders.map((h) => [h.user, h.count])).toEqual([
      ['akim', 2],
      ['jdoe', 2],
      ['alice', 1],
      ['mlefevre', 1],
    ]);
  });
});

describe('a whole rack and the nodes elsewhere, down for the same cause', () => {
  /** `sinceOf`: when a node fell, all at once by default. */
  const rowsWith = (claims: Claim[], sinceOf = (_: string) => NOW - 10 * MINUTE) => {
    const hosts = [
      ...makeHosts('c[129-160]', { rack: 'r05' }),
      ...makeHosts('c[161-163]', { rack: null }),
    ];
    const snapshot = makeSnapshot({
      hosts,
      alerts: hosts.map(({ name: host }) =>
        makeAlert({ name: 'NodeDown', severity: 'critical', host, since: sinceOf(host) })
      ),
    });
    const board = makeBoard({ claims });
    const { hostDown } = DEFAULT_CONFIG.alerts;
    const items = itemsOf(snapshot, board, new Map(), DEFAULT_OPERATIONS, hostDown);
    const { rows } = stagesOf(stagesInput({ items, board, snapshot }));
    return ['c129', 'c161'].map((name) => {
      const row = rowOf(rows, name);
      return [fold(row.hosts), row.stage, row.who.holders.map((h) => h.user), row.who.total];
    });
  };
  const elsewhere = makeClaim('c-1', expand('c[161-163]'), 'jdoe');

  it('one takes the nodes elsewhere: the rack stays Detected, with nobody on it', () => {
    expect(rowsWith([elsewhere])).toEqual([
      ['c[129-160]', 'detected', [], 32],
      ['c[161-163]', 'taken', ['jdoe'], 3],
    ]);
  });

  it('another takes the rack: two rows Assigned, one holder each', () => {
    expect(rowsWith([elsewhere, makeClaim('c-2', expand('c[129-160]'), 'alice')])).toEqual([
      ['c[129-160]', 'taken', ['alice'], 32],
      ['c[161-163]', 'taken', ['jdoe'], 3],
    ]);
  });

  it('taken as one row before the last nodes of the rack fell, both stay Assigned', () => {
    const taken = makeClaim('c-1', expand('c[129-152,161-163]'), 'jdoe');
    const sinceOf = (host: string) => NOW - (host >= 'c161' ? 10 : host >= 'c153' ? 4 : 6) * MINUTE;
    expect(rowsWith([taken], sinceOf)).toEqual([
      ['c[129-160]', 'taken', ['jdoe'], 32],
      ['c[161-163]', 'taken', ['jdoe'], 3],
    ]);
  });
});

describe('before the board of the store has answered', () => {
  const since = NOW - 2 * HOUR;
  const maintenance = { since, by: 'mlefevre', reason: 'disk swap' };
  const known = maintenanceNode('c220', maintenance, { probed: since + MINUTE });
  const base = makeSnapshot({ hosts: [known.host, makeHost('c001')] });
  const inputWith = (over: Partial<StagesInput> = {}) =>
    stagesInput({
      items: [
        makeItem(),
        makeItem({ hosts: ['c220'], kind: 'maintenance', maintenance, start: since }),
      ],
      snapshot: { ...base, reads: { ...base.reads, board: BOARD_UNREAD } },
      details: new Map<string, HostDetail>([['c220', known.detail]]),
      can: CAN_NOTHING,
      ...over,
    });

  it('nobody can say who is on a row, nor that nothing was written, and none is to take', () => {
    const { rows } = stagesOf(inputWith());
    const issue = rowOf(rows, 'c001');
    expect(issue.who).toMatchObject({ holders: [], unknown: true });
    expect(issue.lastUpdate).toEqual({ kind: 'unknown' });
    expect(issue.action).toBeNull();
    // Supervision says who started a maintenance.
    expect(rowOf(rows, 'c220').who).toMatchObject({ startedBy: 'mlefevre', unknown: true });
    // Nor is nothing written of one whose detail is not read.
    const unread = stagesOf(inputWith({ details: new Map() })).rows;
    expect(rowOf(unread, 'c220').lastUpdate).toEqual({ kind: 'unknown' });
    expect(filterRows(rows, { who: 'unclaimed', stage: null, q: '' }, true)).toEqual([]);
    expect(filterRows(rows, { who: 'all', stage: null, q: '' }, true)).toHaveLength(2);
  });

  it('keeps a drain that a person set as the last update', () => {
    const host = makeHost('c001', {
      slurm: 'drain',
      slurmReason: '[jdoe] flapping',
      slurmReasonAt: NOW - MINUTE,
    });
    const snapshot = makeSnapshot({ hosts: [host], reads: inputWith().snapshot.reads });
    const [row] = stagesOf(inputWith({ items: [makeItem()], snapshot })).rows;
    expect(row.lastUpdate).toMatchObject({ kind: 'entry', by: 'jdoe', label: 'Drain' });
  });

  it('leaves out a drain whose time Slurm wrote over when it lost the node', () => {
    const host = makeHost('c001', {
      slurm: 'drain',
      notResponding: true,
      slurmReason: '[jdoe] flapping',
    });
    const snapshot = makeSnapshot({ hosts: [host], reads: inputWith().snapshot.reads });
    const [row] = stagesOf(inputWith({ items: [makeItem()], snapshot })).rows;
    // The store may have a newer one: nothing says that there is none.
    expect(row.lastUpdate).toEqual({ kind: 'unknown' });
  });
});

describe('the counters', () => {
  it("the counters' lines", () => {
    // Out 1 h, 2 h 06 and 5 h: the median is the middle one.
    const back = [
      makeBack({ hosts: ['c088'], at: NOW - HOUR, outSince: NOW - 2 * HOUR }),
      makeBack({
        hosts: ['c089'],
        at: NOW - HOUR,
        outSince: NOW - 3 * HOUR - 6 * MINUTE,
      }),
      makeBack({ hosts: ['c090'], at: NOW - HOUR, outSince: NOW - 6 * HOUR }),
    ];
    expect(stagesOf(seeded({ back })).counters).toEqual({
      detected: {
        label: 'Detected',
        count: 5,
        line: '5 nodes, oldest 3 h (svc4)',
        overdue: false,
      },
      // The one line that warns: someone owes news.
      taken: { label: 'Assigned', count: 3, line: '1 without news for 2 h', overdue: true },
      maintenance: {
        label: 'In maintenance',
        count: 2,
        line: '3 nodes, 2 ready to finish',
        overdue: false,
      },
      // Short enough for one line at 1280 px.
      back: { label: 'Back today', count: 3, line: 'median time out 2 h 06', overdue: false },
    });
  });

  it('with nothing past its threshold, a counter counts nodes; a start not known yet is no oldest', () => {
    // Two nodes found by the UI just now, with no first-seen time yet.
    const found = [
      makeItem({ hosts: ['c001'], start: NOW, startIsFallback: true }),
      makeItem({
        hosts: ['c002', 'c003'],
        start: NOW,
        startIsFallback: true,
      }),
    ];
    const taken = makeItem({
      hosts: ['c010', 'c011'],
      start: NOW - 10 * MINUTE,
    });
    const maintenance = makeItem({
      hosts: ['c020'],
      kind: 'maintenance',
      maintenance: { by: 'jdoe', reason: 'DIMM B2 swap', since: NOW - HOUR },
    });
    const { counters } = stagesOf(
      stagesInput({
        items: [...found, taken, maintenance],
        board: makeBoard({ claims: [makeClaim('c-1', ['c010', 'c011'], 'alice')] }),
        back: [makeBack({ outSince: null })],
      })
    );
    const quiet = { overdue: false };
    expect(counters.detected).toEqual({ label: 'Detected', count: 2, line: '3 nodes', ...quiet });
    expect(counters.taken).toEqual({ label: 'Assigned', count: 1, line: '2 nodes', ...quiet });
    // Its detail is not read: nothing says it is ready.
    expect(counters.maintenance).toEqual({
      label: 'In maintenance',
      count: 1,
      line: '1 node',
      ...quiet,
    });
    expect(counters.back).toEqual({ label: 'Back today', count: 1, line: '1 node', ...quiet });
  });

  it('names the oldest issue by its nodes while they are short, else by how many they are', () => {
    const lineOf = (hosts: string[]) =>
      stagesOf(stagesInput({ items: [makeItem({ hosts, start: NOW - HOUR })] })).counters.detected
        .line;
    expect(lineOf(expand('c[001-064]'))).toBe('64 nodes, oldest 1 h (c[001-064])');
    // 22 characters, then 26.
    expect(lineOf(expand('c[001,003,005,007,009]'))).toBe(
      '5 nodes, oldest 1 h (c[001,003,005,007,009])'
    );
    expect(lineOf(expand('c[001,003,005,007,009,011]'))).toBe('6 nodes, oldest 1 h (6 nodes)');
    // One node has no count to say: its name, whatever its length.
    const long = 'compute-gpu-island2-rack014-node0031';
    expect(lineOf([long])).toBe(`1 node, oldest 1 h (${long})`);
  });

  it('with ?since=visit, a counter still counts the rows it filters to; Detected and Assigned say how many are new', () => {
    const visit = NOW - 2 * HOUR;
    const items = [
      makeItem({ hosts: ['c001'], start: visit + MINUTE }),
      makeItem({ hosts: ['c002'], start: visit - MINUTE }),
      // No time of its own yet: no news, as the news counts it.
      makeItem({ hosts: ['c003'], start: NOW, startIsFallback: true }),
      makeItem({ hosts: ['c010'], start: visit + 2 * MINUTE }),
      makeItem({ hosts: ['c011'], start: visit - HOUR }),
    ];
    const board = makeBoard({
      claims: [makeClaim('c-1', ['c010'], 'alice'), makeClaim('c-2', ['c011'], 'alice')],
      me: { user: 'jdoe', lastVisit: visit },
    });
    const visitView = stagesOf(
      stagesInput({ items, board, window: { kind: 'visit', from: visit } })
    );
    // Picking a counter never shows more rows than it says.
    expect(visitView.counters.detected).toEqual({
      label: 'Detected',
      count: 3,
      line: '1 new since your visit',
      overdue: false,
    });
    expect(visitView.counters.taken).toEqual({
      label: 'Assigned',
      count: 2,
      line: '1 new since your visit',
      overdue: false,
    });
    expect(visitView.rows.map((r) => [r.hosts[0], r.isNew])).toEqual([
      ['c002', false],
      ['c001', true],
      ['c003', false],
      ['c011', false],
      ['c010', true],
    ]);
    // The day says its own lines.
    const day = stagesOf(stagesInput({ items, board })).counters;
    expect([day.detected.count, day.taken.count]).toEqual([3, 2]);
    expect(day.detected.line).toMatch(/^3 nodes, oldest /);
  });

  it('Back today counts since midnight; with ?since=visit, "Returned since your visit" counts since the visit, "In the last 24 hours" with none', () => {
    const hosts = [makeHost('c088'), makeHost('c089'), makeHost('c090')];
    const back = [
      makeReturn({ id: 'j-3', hosts: ['c088'], at: NOW - 40 * MINUTE }),
      // 23:00 UTC yesterday: after the visit, before midnight.
      makeReturn({ id: 'j-2', hosts: ['c089'], at: NOW - 10 * HOUR }),
      makeReturn({ id: 'j-1', hosts: ['c090'], at: NOW - 20 * HOUR }),
    ];
    const visited = makeBoard({ me: { user: 'jdoe', lastVisit: NOW - 16 * HOUR }, back });
    // As the tab reads them: the returns of the window, then their stage.
    const stagesFrom = (window: StagesInput['window'], board = visited) => {
      const snapshot = makeSnapshot({ hosts, board });
      return stagesOf(
        stagesInput({
          board,
          snapshot,
          back: backRowsOf(board, snapshot, new Set(), window.from),
          window,
        })
      );
    };
    const today = stagesFrom({ kind: 'today', from: TODAY });
    expect(today.rows.map((r) => r.hosts)).toEqual([['c088']]);
    expect(today.counters.back).toMatchObject({ label: 'Back today', count: 1 });
    const since = stagesFrom({ kind: 'visit', from: NOW - 16 * HOUR });
    expect(since.rows.map((r) => r.hosts)).toEqual([['c089'], ['c088']]);
    expect(since.counters.back).toMatchObject({ label: 'Returned since your visit', count: 2 });
    // No visit: the window is the last 24 hours, as for the news, and the counter says so.
    const none = stagesFrom({ kind: 'visit', from: NOW - 24 * HOUR }, makeBoard({ back }));
    expect(none.counters.back).toMatchObject({ label: 'In the last 24 hours', count: 3 });
    // The two windows never share a word: no visit, no "since your visit".
    expect(none.counters.detected.line).toBe('0 new in the last 24 hours');
    expect(none.counters.taken.line).toBe('0 new in the last 24 hours');
  });
});

describe('ready to finish', () => {
  it('is not known of nodes whose record the store has not said', () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'mlefevre', reason: 'disk swap' };
    const done = { record: since + MINUTE, probed: since + 2 * MINUTE };
    const nodes = ['c220', 'c221'].map((name) => maintenanceNode(name, maintenance, done));
    const unread = nodes.map(({ host, detail }) => ({
      host,
      detail: {
        ...detail,
        store: { claim: null, notes: [], logbook: [] },
        reads: { ...detail.reads, store: { asOf: null, failure: null } },
      },
    }));
    const rowOn = (of: typeof nodes) =>
      stagesOf(
        stagesInput({
          items: [
            makeItem({ hosts: of.map((n) => n.host.name), kind: 'maintenance', maintenance }),
          ],
          snapshot: makeSnapshot({ hosts: of.map((n) => n.host) }),
          details: new Map<string, HostDetail>(of.map((n) => [n.host.name, n.detail])),
        })
      ).rows[0]!;
    expect(rowOn(nodes)).toMatchObject({
      ready: 2,
      lastUpdate: { kind: 'ready', ready: 2, total: 2 },
    });
    expect(rowOn(unread)).toMatchObject({ ready: 0, lastUpdate: { kind: 'unknown' } });
    // One node is not told to write what may well be written.
    expect(rowOn(unread.slice(0, 1))).toMatchObject({ ready: 0, lastUpdate: { kind: 'unknown' } });
  });

  it('counts a node whose record was read with no entry as not ready, which is known', () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'mlefevre', reason: 'disk swap' };
    const probed = since + 2 * MINUTE;
    const written = maintenanceNode('c220', maintenance, { record: since + MINUTE, probed });
    const [none, neither] = ['c221', 'c222'].map((n) =>
      maintenanceNode(n, maintenance, { probed })
    );
    const rowOn = (...of: (typeof written)[]) =>
      stagesOf(
        stagesInput({
          items: [
            makeItem({ hosts: of.map((n) => n.host.name), kind: 'maintenance', maintenance }),
          ],
          snapshot: makeSnapshot({ hosts: of.map((n) => n.host) }),
          details: new Map<string, HostDetail>(of.map((n) => [n.host.name, n.detail])),
          can: CAN_NOTHING,
        })
      ).rows[0]!;
    expect(rowOn(written, none!).lastUpdate).toEqual({ kind: 'ready', ready: 1, total: 2 });
    expect(rowOn(none!, neither!).lastUpdate).toEqual({ kind: 'ready', ready: 0, total: 2 });
  });

  it('is not in the counter while the record of one node is not read, whatever its row says', () => {
    const since = NOW - 2 * HOUR;
    const done = { record: since + MINUTE, probed: since + 2 * MINUTE };
    const by = (user: string) => ({ since, by: user, reason: 'BIOS' });
    const ready = maintenanceNode('c220', by('jdoe'), done);
    const { host: drained, detail } = maintenanceNode('c221', by('alice'), done);
    // Still taking jobs: its row says Drain, and nothing of the record.
    const host = { ...drained, slurm: 'idle' as const, slurmReason: '', slurmReasonAt: null };
    const unread = {
      store: { claim: null, notes: [], logbook: [] },
      reads: { ...detail.reads, store: { asOf: null, failure: null } },
    };
    const stagesWith = (over: Partial<HostDetail>) =>
      stagesOf(
        stagesInput({
          items: [
            makeItem({ hosts: ['c220'], kind: 'maintenance', maintenance: by('jdoe') }),
            makeItem({ hosts: ['c221'], kind: 'maintenance', maintenance: by('alice') }),
          ],
          snapshot: makeSnapshot({ hosts: [ready.host, host] }),
          details: new Map<string, HostDetail>([
            ['c220', ready.detail],
            ['c221', { ...detail, host, ...over }],
          ]),
          can: CAN_NOTHING,
        })
      );
    const { counters, rows } = stagesWith(unread);
    expect(counters.maintenance.line).toBe('2 nodes');
    expect(rowOf(rows, 'c220').lastUpdate).toMatchObject({ text: 'End maintenance' });
    expect(rowOf(rows, 'c221').lastUpdate).toMatchObject({ step: 1, text: 'Drain' });
    expect(stagesWith({}).counters.maintenance.line).toBe('2 nodes, 2 ready to finish');
  });

  it('is not known of nodes past the hundred that a live site reads, with no detail and no record', () => {
    // The board has answered, and says nothing of either.
    const past = ['c220', 'c221'].map((name) => {
      const { host, detail } = maintenanceNode(name, { since: NOW, by: '', reason: '' });
      const store = { asOf: null, failure: null };
      return { host, detail: { ...detail, supervision: null, reads: { ...detail.reads, store } } };
    });
    const rowOf = (hosts: string[]) =>
      stagesOf(
        stagesInput({
          items: [makeItem({ hosts, kind: 'maintenance', startIsFallback: true })],
          snapshot: makeSnapshot({ hosts: past.map((n) => n.host) }),
          details: new Map<string, HostDetail>(past.map((n) => [n.host.name, n.detail])),
          can: CAN_NOTHING,
        })
      ).rows[0]!;
    expect(rowOf(['c220'])).toMatchObject({ ready: 0, lastUpdate: { kind: 'unknown' } });
    expect(rowOf(['c220', 'c221'])).toMatchObject({ ready: 0, lastUpdate: { kind: 'unknown' } });
  });

  // The store has answered, its record written, and Supervision's detail of one node is not read.
  const stagesWithout = (unread: string, hosts: string[]) => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'mlefevre', reason: 'disk swap' };
    const done = { record: since + MINUTE, probed: since + 2 * MINUTE };
    const nodes = hosts.map((name) => maintenanceNode(name, maintenance, done));
    return stagesOf(
      stagesInput({
        items: [makeItem({ hosts, kind: 'maintenance', maintenance })],
        snapshot: makeSnapshot({ hosts: nodes.map((n) => n.host) }),
        details: new Map<string, HostDetail>(
          nodes.map(({ host, detail }) => [
            host.name,
            host.name === unread ? { ...detail, supervision: null } : detail,
          ])
        ),
        can: CAN_NOTHING,
      })
    );
  };

  it('does not know the steps of a node that Supervision gave no detail of', () => {
    const [row] = stagesWithout('c220', ['c220']).rows;
    expect(row).toMatchObject({ ready: 0, lastUpdate: { kind: 'unknown' } });
  });

  it('gives no number of ready nodes of a row with one such node', () => {
    const [row] = stagesWithout('c221', ['c220', 'c221']).rows;
    expect(row!.lastUpdate).toEqual({ kind: 'unknown' });
  });

  it('is not in the counter while the steps of one node are not known', () => {
    const { counters } = stagesWithout('c221', ['c220', 'c221']);
    expect(counters.maintenance.line).toBe('2 nodes');
  });

  it("reads the host's own events: a note counts from the error that began it all", () => {
    const { host, detail } = maintenanceNode(
      'c220',
      { since: NOW - HOUR, by: 'mlefevre', reason: 'disk' },
      { record: NOW - 2 * HOUR }
    );
    const latched = { ...host, latched: true };
    const recordWith = (events: ClusterEvent[]) =>
      stepsOfHosts(
        ['c220'],
        makeSnapshot({ hosts: [latched] }),
        new Map<string, HostDetail>([['c220', { ...detail, host: latched, events }]])
      )
        .get('c220')!
        .find((step) => step.id === 'record')!.state;
    const error = errorEvent('c220', NOW - 3 * HOUR, ['ssh_check_dmesg_errors']);
    expect([recordWith([error]), recordWith([])]).toEqual(['done', 'todo']);
  });

  const since = NOW - 2 * HOUR;
  const maintenance = { since, by: 'jdoe', reason: 'DIMM B2 swap' };
  const nodes = [
    // Steps 1 and 2 done: a note since it left, then a pass where every probe passes.
    maintenanceNode('c211', maintenance, { record: since + MINUTE, probed: since + 2 * MINUTE }),
    // The pass is older than the note: it proves nothing.
    maintenanceNode('c212', maintenance, { record: since + 2 * MINUTE, probed: since + MINUTE }),
    // Probed, nothing written.
    maintenanceNode('c213', maintenance, { probed: since + MINUTE }),
  ];
  const inputOf = (names: string[], canRead = true) => {
    const picked = nodes.filter((n) => names.includes(n.host.name));
    return stagesInput({
      items: [makeItem({ hosts: names, kind: 'maintenance', maintenance, start: since })],
      snapshot: makeSnapshot({ hosts: picked.map((n) => n.host) }),
      details: new Map<string, HostDetail>(picked.map((n) => [n.host.name, n.detail])),
      canRead,
    });
  };

  it('ready to finish, from the record and the probes', () => {
    const [three] = stagesOf(inputOf(['c211', 'c212', 'c213'])).rows;
    expect(three.ready).toBe(1);
    expect(three.lastUpdate).toEqual({ kind: 'ready', ready: 1, total: 3 });
  });

  it('a node still taking jobs is ready too: Drain does not count', () => {
    const taking = maintenanceNode('c214', maintenance, {
      record: since + MINUTE,
      probed: since + 2 * MINUTE,
    });
    taking.host = { ...taking.host, slurm: 'idle', slurmReason: '', slurmReasonAt: null };
    taking.detail = { ...taking.detail, host: taking.host };
    const input = stagesInput({
      items: [
        makeItem({ hosts: ['c211', 'c214'], kind: 'maintenance', maintenance, start: since }),
      ],
      snapshot: makeSnapshot({ hosts: [nodes[0].host, taking.host] }),
      details: new Map<string, HostDetail>([
        ['c211', nodes[0].detail],
        ['c214', taking.detail],
      ]),
    });
    const [row] = stagesOf(input).rows;
    expect(row.ready).toBe(2);
  });

  it('a Slurm node still taking jobs reads Drain first, step 1 of 6', () => {
    const taking = maintenanceNode('c214', maintenance, {});
    taking.host = { ...taking.host, slurm: 'idle', slurmReason: '', slurmReasonAt: null };
    taking.detail = { ...taking.detail, host: taking.host };
    const input = stagesInput({
      items: [makeItem({ hosts: ['c214'], kind: 'maintenance', maintenance, start: since })],
      snapshot: makeSnapshot({ hosts: [taking.host] }),
      details: new Map<string, HostDetail>([['c214', taking.detail]]),
    });
    const [row] = stagesOf(input).rows;
    expect(row.lastUpdate).toEqual({ kind: 'step', step: 1, total: 6, text: 'Drain' });
    const steps = stepsOfHosts(['c214'], input.snapshot, input.details).get('c214')!;
    expect(nextStep(steps)).toMatchObject({ index: 0, name: 'Drain' });
  });

  it('one node reads its first step not done, by its name', () => {
    const [ready] = stagesOf(inputOf(['c211'])).rows;
    expect(ready.ready).toBe(1);
    expect(ready.lastUpdate).toEqual({ kind: 'step', step: 5, total: 6, text: 'End maintenance' });
    const [unwritten] = stagesOf(inputOf(['c213'])).rows;
    expect(unwritten.ready).toBe(0);
    expect(unwritten.lastUpdate).toEqual({
      kind: 'step',
      step: 2,
      total: 6,
      text: 'Write down what was done',
    });
    const [early] = stagesOf(inputOf(['c212'])).rows;
    expect(early.lastUpdate).toMatchObject({ step: 3, text: 'Probe now' });
    // The step's name is fixed text: a viewer reads it too.
    expect(stagesOf(inputOf(['c211'], false)).rows[0].lastUpdate).toEqual({
      kind: 'step',
      step: 5,
      total: 6,
      text: 'End maintenance',
    });
  });

  it('a node whose detail is not read yet is not ready, and has no step to show', () => {
    const input = inputOf(['c211']);
    const [row] = stagesOf({ ...input, details: new Map() }).rows;
    expect(row.ready).toBe(0);
    expect(row.lastUpdate).toBeNull();
    expect(row.action).toBeNull();
  });
});

describe('last update', () => {
  const start = NOW - HOUR;
  const issue = (host: string) => makeItem({ hosts: [host], start });

  function lastUpdates(canRead: boolean) {
    const board = makeBoard({
      lastUpdates: {
        c001: makeEntry({ hosts: ['c001'], at: NOW - 30 * MINUTE, text: 'rebooting it' }),
        // Older than its drain.
        c002: makeEntry({ id: 'n-2', hosts: ['c002'], at: NOW - 50 * MINUTE, text: 'cable?' }),
        // Written before the issue started: about something else.
        c003: makeEntry({ id: 'n-3', hosts: ['c003'], at: start - MINUTE, text: 'old news' }),
        c004: makeEntry({
          id: 'j-4',
          kind: 'claim',
          action: 'take',
          hosts: ['c004'],
          by: 'alice',
          at: NOW - 10 * MINUTE,
          text: '',
        }),
        c005: makeEntry({
          id: 'j-5',
          kind: 'action',
          action: 'Power reset',
          hosts: ['c005'],
          at: NOW - 5 * MINUTE,
          text: 'Hung on an NFS mount',
        }),
      },
    });
    const snapshot = makeSnapshot({
      hosts: [
        makeHost('c001'),
        makeHost('c002', {
          slurm: 'drain',
          slurmReason: '[mlefevre] IB link flapping',
          slurmReasonAt: NOW - 20 * MINUTE,
        }),
        // on_fail drains as the pack: no person wrote it.
        makeHost('c003', {
          slurm: 'drain',
          slurmReason: 'supervision: ssh_check_dmesg_errors',
          slurmReasonAt: NOW - 10 * MINUTE,
        }),
        makeHost('c004'),
        makeHost('c005'),
      ],
    });
    const items = ['c001', 'c002', 'c003', 'c004', 'c005'].map(issue);
    const { rows } = stagesOf(stagesInput({ items, board, snapshot, canRead }));
    return (host: string) => rowOf(rows, host).lastUpdate;
  }

  it("Last update: a note after the start, a person's drain, nothing older than the start; a viewer gets no text", () => {
    const read = lastUpdates(true);
    expect(read('c001')).toEqual({
      kind: 'entry',
      at: NOW - 30 * MINUTE,
      by: 'jdoe',
      entryKind: 'note',
      label: null,
      isToAuthor: false,
      text: 'rebooting it',
    });
    expect(read('c002')).toEqual({
      kind: 'entry',
      at: NOW - 20 * MINUTE,
      by: 'mlefevre',
      entryKind: 'drain',
      label: 'Drain',
      isToAuthor: false,
      text: 'IB link flapping',
    });
    expect(read('c003')).toBeNull();
    // A claim is said by its event, never by a wire verb.
    expect(read('c004')).toEqual({
      kind: 'entry',
      at: NOW - 10 * MINUTE,
      by: 'alice',
      entryKind: 'claim',
      label: 'Assigned',
      isToAuthor: true,
      text: null,
    });
    expect(read('c005')).toMatchObject({ label: 'Power reset', text: 'Hung on an NFS mount' });

    // Who, when and the kind: the drain's reason comes from the snapshot, not the board.
    const viewer = lastUpdates(false);
    expect(viewer('c001')).toMatchObject({
      entryKind: 'note',
      by: 'jdoe',
      label: null,
      text: null,
    });
    expect(viewer('c002')).toMatchObject({ entryKind: 'drain', label: 'Drain', text: null });
    expect(viewer('c004')).toMatchObject({ entryKind: 'claim', label: 'Assigned', text: null });
    expect(viewer('c005')).toMatchObject({ label: 'Power reset', text: null });
  });

  it('an item with no start of its own takes its newest entry, whenever it was written', () => {
    // The UI found c001 just now: its start is the snapshot's, and alice took it before that.
    const item = makeItem({ hosts: ['c001'], start: NOW, startIsFallback: true });
    const board = makeBoard({
      claims: [makeClaim('c-1', ['c001'], 'alice', NOW - 10 * MINUTE)],
      lastUpdates: {
        c001: makeEntry({
          id: 'j-1',
          kind: 'claim',
          action: 'take',
          by: 'alice',
          at: NOW - 10 * MINUTE,
          text: null,
        }),
      },
    });
    const [row] = stagesOf(stagesInput({ items: [item], board, canRead: false })).rows;
    expect(row.stage).toBe('taken');
    expect(row.lastUpdate).toEqual({
      kind: 'entry',
      at: NOW - 10 * MINUTE,
      by: 'alice',
      entryKind: 'claim',
      label: 'Assigned',
      isToAuthor: true,
      text: null,
    });
  });

  it("a claim reads by its label, never by the store's text", () => {
    // The worker ended a claim on c001: its text is the store's, "Back in production", written
    // while the item is still open for an operator.
    const item = makeItem({ hosts: ['c001'], start: NOW, startIsFallback: true });
    const board = makeBoard({
      lastUpdates: {
        c001: makeEntry({
          id: 'j-1',
          kind: 'claim',
          action: 'ended',
          by: 'bbui',
          at: NOW - MINUTE,
          text: 'Back in production',
        }),
      },
    });
    const [row] = stagesOf(stagesInput({ items: [item], board, canRead: true })).rows;
    expect(row.lastUpdate).toEqual({
      kind: 'entry',
      at: NOW - MINUTE,
      by: 'bbui',
      entryKind: 'claim',
      label: 'Assignment ended',
      isToAuthor: false,
      text: null,
    });
  });

  it('"No update for 2 h 40" on Assigned only', () => {
    const { rows } = stagesOf(seeded());
    const quiet = rows.filter((r) => r.noUpdateFor !== null);
    expect(quiet.map((r) => [r.stage, r.hosts])).toEqual([['taken', ['c098']]]);
    expect(noUpdateText(quiet[0].noUpdateFor!)).toBe('No update for 2 h 40');
    // svc4 has had no update for 3 h, but nobody took it.
    expect(rowOf(rows, 'svc4')).toMatchObject({ stage: 'detected', noUpdateFor: null });
  });

  it('a Back today row reads its time out, unknown when its entry does not say', () => {
    const { rows } = stagesOf(
      stagesInput({
        back: [makeBack({ hosts: ['c088'] }), makeBack({ hosts: ['c122'], outSince: null })],
      })
    );
    expect(rowOf(rows, 'c088').lastUpdate).toEqual({ kind: 'out', ms: 3 * HOUR + 12 * MINUTE });
    expect(rowOf(rows, 'c122').lastUpdate).toEqual({ kind: 'out', ms: null });
  });
});

describe('actions and news', () => {
  it("each row's action", () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'alice', reason: 'PSU swap' };
    const ready = maintenanceNode('c301', maintenance, {
      record: since + MINUTE,
      probed: since + 2 * MINUTE,
    });
    const waiting = maintenanceNode('c302', maintenance);
    const items = [
      makeItem({ hosts: ['c001'] }),
      makeItem({ hosts: ['c010', 'c011'] }),
      makeItem({ hosts: ['c020'] }),
      makeItem({ hosts: ['c030', 'c031'] }),
      makeItem({ hosts: ['c301'], kind: 'maintenance', maintenance, start: since }),
      makeItem({ hosts: ['c302'], kind: 'maintenance', maintenance, start: since + 1 }),
      makeItem({
        hosts: ['c401', 'c402'],
        kind: 'maintenance',
        maintenance: { since, by: 'jdoe', reason: 'BIOS update' },
      }),
    ];
    const board = makeBoard({
      claims: [
        makeClaim('c-1', ['c010', 'c011'], 'alice'),
        makeClaim('c-2', ['c020'], 'jdoe'),
        // alice holds one node, the other is free.
        makeClaim('c-3', ['c030'], 'alice'),
        makeClaim('c-4', ['c301', 'c302'], 'alice'),
      ],
    });
    const { rows } = stagesOf(
      stagesInput({
        items,
        board,
        back: [makeBack()],
        snapshot: makeSnapshot({ hosts: [ready.host, waiting.host] }),
        details: new Map([
          ['c301', ready.detail],
          ['c302', waiting.detail],
        ]),
      })
    );
    expect(rows.map((r) => [r.hosts[0], r.stage, r.action])).toEqual([
      ['c001', 'detected', 'take'],
      ['c010', 'taken', 'takeOver'],
      ['c020', 'taken', null],
      ['c030', 'taken', null],
      ['c301', 'maintenance', 'finish'],
      ['c302', 'maintenance', 'takeOver'],
      ['c401', 'maintenance', null],
      ['c088', 'back', null],
    ]);
  });

  it('with ?since=visit, an issue is new when it started after the visit, as the news counts it', () => {
    const visit = NOW - 2 * HOUR;
    const items = [
      makeItem({ hosts: ['c001'], start: visit + 1 }),
      makeItem({ hosts: ['c002'], start: visit }),
      // Its time is the snapshot's until a first-seen time settles it.
      makeItem({ hosts: ['c003'], start: NOW, startIsFallback: true }),
      makeItem({
        hosts: ['c004'],
        kind: 'maintenance',
        maintenance: { since: visit + 1, by: 'jdoe', reason: 'BIOS update' },
        start: visit + 1,
      }),
    ];
    const news = (window: StagesInput['window']) =>
      stagesOf(stagesInput({ items, window }))
        .rows.filter((r) => r.isNew)
        .map((r) => r.hosts[0]);
    expect(news({ kind: 'visit', from: visit })).toEqual(['c001']);
    expect(news({ kind: 'today', from: TODAY })).toEqual([]);
  });
});

describe('group by', () => {
  // c[129-144] in r05, c[145-160] in r06.
  const rackHosts = expand('c[129-160]').map((name) =>
    makeHost(name, { rack: name <= 'c144' ? 'r05' : 'r06' })
  );

  it('splits a row by person and by rack, with the same cause and stage; the counters count the item once', () => {
    const item = makeItem({ hosts: expand('c[129-160]') });
    const input = (groupby: StagesInput['groupby']) =>
      stagesInput({
        items: [item],
        board: makeBoard({
          claims: [
            makeClaim('c-1', expand('c[129-149]'), 'jdoe'),
            makeClaim('c-2', expand('c[150-155]'), 'alice'),
          ],
        }),
        snapshot: makeSnapshot({ hosts: rackHosts }),
        groupby,
      });

    const people = stagesOf(input('person'));
    expect(people.rows.map((r) => [r.hosts.length, r.who.holders, r.who.mine, r.action])).toEqual([
      [21, [{ user: 'jdoe', count: 21, hosts: expand('c[129-149]'), mine: true }], true, null],
      [
        6,
        [{ user: 'alice', count: 6, hosts: expand('c[150-155]'), mine: false }],
        false,
        'takeOver',
      ],
      // Nobody holds the rest: Assign to me, on those nodes.
      [5, [], false, 'take'],
    ]);
    for (const r of people.rows) {
      expect(r).toMatchObject({ item, stage: 'taken', who: { total: r.hosts.length } });
    }
    expect(people.counters.taken.count).toBe(1);

    const racks = stagesOf(input('rack')).rows;
    expect(racks.map((r) => [r.hosts, r.who.holders.map((h) => [h.user, h.count])])).toEqual([
      [expand('c[129-144]'), [['jdoe', 16]]],
      [
        expand('c[145-160]'),
        [
          ['alice', 6],
          ['jdoe', 5],
        ],
      ],
    ]);
    expect(racks.every((r) => r.item === item)).toBe(true);

    expect(stagesOf(input('cause')).rows.map((r) => r.hosts)).toEqual([item.hosts]);
  });

  it('a part reads its own Last update; the free part of an Assigned item reads Unassigned, with no "No update"', () => {
    const item = makeItem({
      hosts: expand('c[129-160]'),
      start: NOW - 4 * HOUR,
    });
    const board = makeBoard({
      claims: [
        makeClaim('c-1', expand('c[129-149]'), 'jdoe', NOW - 3 * HOUR),
        makeClaim('c-2', expand('c[150-155]'), 'alice', NOW - 3 * HOUR),
      ],
      lastUpdates: {
        c129: makeEntry({
          id: 'j-1',
          kind: 'claim',
          action: 'take',
          hosts: expand('c[129-149]'),
          at: NOW - 3 * HOUR,
          text: '',
        }),
        c150: makeEntry({
          id: 'n-2',
          hosts: ['c150'],
          by: 'alice',
          at: NOW - 10 * MINUTE,
          text: 'reseating the PDU',
        }),
      },
    });
    const [whole] = stagesOf(stagesInput({ items: [item], board })).rows;
    expect(whole.lastUpdate).toMatchObject({ by: 'alice', text: 'reseating the PDU' });
    expect(whole.noUpdateFor).toBeNull();

    const parts = stagesOf(stagesInput({ items: [item], board, groupby: 'person' })).rows;
    const [mine, alices, free] = parts;
    expect(mine.lastUpdate).toMatchObject({ by: 'jdoe', label: 'Assigned' });
    expect(mine.noUpdateFor).toBe(3 * HOUR);
    expect(alices.lastUpdate).toMatchObject({ by: 'alice', text: 'reseating the PDU' });
    expect(alices.noUpdateFor).toBeNull();
    // Nobody is on it: nobody owes news on it.
    expect(free).toMatchObject({
      stage: 'taken',
      lastUpdate: null,
      noUpdateFor: null,
      action: 'take',
      who: { holders: [], total: 5, mine: false },
    });
    expect(filterRows(parts, { who: 'unclaimed', stage: null, q: '' }, true)).toEqual([free]);
  });

  it('a part of a maintenance counts its own nodes ready to finish; one node ready reads Finish', () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'jdoe', reason: 'DIMM B2 swap' };
    const done = { record: since + MINUTE, probed: since + 2 * MINUTE };
    const nodes = [
      maintenanceNode('c001', maintenance, done),
      maintenanceNode('c002', maintenance),
      maintenanceNode('c003', maintenance, done),
    ];
    const racks: Record<string, string> = { c001: 'r01', c002: 'r01', c003: 'r02' };
    const input = (groupby: StagesInput['groupby']) =>
      stagesInput({
        items: [
          makeItem({
            hosts: ['c001', 'c002', 'c003'],
            kind: 'maintenance',
            maintenance,
            start: since,
          }),
        ],
        snapshot: makeSnapshot({
          hosts: nodes.map((n) => ({ ...n.host, rack: racks[n.host.name] })),
        }),
        details: new Map(nodes.map((n) => [n.host.name, n.detail])),
        groupby,
      });

    const [whole] = stagesOf(input('cause')).rows;
    expect(whole).toMatchObject({
      ready: 2,
      lastUpdate: { kind: 'ready', ready: 2, total: 3 },
      action: null,
    });
    const split = stagesOf(input('rack'));
    const [r01, r02] = split.rows;
    expect(r01).toMatchObject({
      hosts: ['c001', 'c002'],
      ready: 1,
      lastUpdate: { kind: 'ready', ready: 1, total: 2 },
      action: null,
      who: { startedBy: 'jdoe' },
    });
    expect(r02).toMatchObject({
      hosts: ['c003'],
      ready: 1,
      lastUpdate: { kind: 'step', step: 5, total: 6, text: 'End maintenance' },
      action: 'finish',
    });
    expect(split.counters.maintenance).toEqual({
      label: 'In maintenance',
      count: 1,
      line: '3 nodes, 2 ready to finish',
      overdue: false,
    });
  });

  it('the free part of a split Assigned item offers Assign to me on its nodes, the whole item does not', () => {
    // c[129-144] in r05, nobody on them; c[145-160] in r06, alice on c[145-150].
    const item = makeItem({ hosts: expand('c[129-160]') });
    const input = (groupby: StagesInput['groupby']) =>
      stagesInput({
        items: [item],
        board: makeBoard({ claims: [makeClaim('c-1', expand('c[145-150]'), 'alice')] }),
        snapshot: makeSnapshot({ hosts: rackHosts }),
        groupby,
      });
    const actions = (groupby: StagesInput['groupby']) =>
      stagesOf(input(groupby)).rows.map((r) => [fold(r.hosts), r.stage, r.action]);

    // Whole, the item is someone's in part: nothing to take as one row.
    expect(actions('cause')).toEqual([['c[129-160]', 'taken', null]]);
    expect(actions('person')).toEqual([
      ['c[145-150]', 'taken', 'takeOver'],
      ['c[129-144,151-160]', 'taken', 'take'],
    ]);
    expect(actions('rack')).toEqual([
      ['c[129-144]', 'taken', 'take'],
      ['c[145-160]', 'taken', null],
    ]);
    // What Assign to me claims is the part's nodes: nobody holds any of them.
    const free = stagesOf(input('person')).rows[1];
    expect(freeHosts(free)).toEqual(free.hosts);
  });

  it('by rack, the nodes with no rack stay together in one last row', () => {
    const racks: Record<string, string | null> = { c001: null, c002: 'r02', c003: null };
    const input = (rackOf: (name: string) => string | null) =>
      stagesInput({
        // c004 left the inventory since.
        back: [makeBack({ hosts: ['c001', 'c002', 'c003', 'c004'] })],
        snapshot: makeSnapshot({
          hosts: Object.keys(racks).map((name) => makeHost(name, { rack: rackOf(name) })),
        }),
        groupby: 'rack',
      });
    expect(stagesOf(input((name) => racks[name])).rows.map((r) => r.hosts)).toEqual([
      ['c002'],
      ['c001', 'c003', 'c004'],
    ]);
    // No host has a rack: the row is whole, as by cause.
    const none = input(() => null);
    expect(stagesOf(none).rows).toEqual(stagesOf({ ...none, groupby: 'cause' }).rows);
  });

  it('a row with one person or one rack stays as it is', () => {
    const input = stagesInput({
      items: [makeItem({ hosts: ['c001', 'c002'] }), makeItem({ hosts: ['c003', 'c004'] })],
      board: makeBoard({ claims: [makeClaim('c-1', ['c003', 'c004'], 'alice')] }),
      back: [makeBack({ hosts: ['c088', 'c089'] })],
      snapshot: makeSnapshot({
        hosts: ['c001', 'c002', 'c003', 'c004'].map((name) => makeHost(name, { rack: 'r01' })),
      }),
    });
    const { rows } = stagesOf(input);
    expect(stagesOf({ ...input, groupby: 'person' }).rows).toEqual(rows);
    expect(stagesOf({ ...input, groupby: 'rack' }).rows).toEqual(rows);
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
    "the GPU scenario: g042 Detected on GPUXidError, jdoe's after step 5, In maintenance",
    () => {
      const play = playScenario('gpu');
      const g042 = () => {
        const { snapshot, board, details } = play.ops();
        const items = itemsOf(
          snapshot,
          board,
          details,
          DEFAULT_OPERATIONS,
          DEFAULT_CONFIG.alerts.hostDown
        );
        const { rows } = stagesOf(stagesInput({ items, board, snapshot, details }));
        return rows.find((r) => r.hosts.includes('g042'));
      };
      play.step(3);
      expect(g042()).toMatchObject({ stage: 'detected', action: 'take' });
      expect(g042()!.item!.title).toBe('GPUXidError');
      play.step(2);
      const row = g042()!;
      expect(row.stage).toBe('maintenance');
      expect(row.who).toMatchObject({ holders: [{ user: 'jdoe', count: 1 }], mine: true });
      play.unsubscribe();
    },
    SCENARIO_TIMEOUT
  );
});
