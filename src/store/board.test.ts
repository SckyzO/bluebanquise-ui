import { describe, expect, it } from 'vitest';
import { expand, fold } from '../data/nodeset';
import type { BbuiBoard } from '../data/wire';
import { boardFrom, buildBoard, oldestTimeOut, planToWire, type BoardStore } from './board';
import type { StoreEntry } from './entries';
import type { StorePlan } from './plans';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// 11 December 2026, 09:00 UTC; today is its midnight, in UTC.
const NOW = Date.UTC(2026, 11, 11, 9);
const TODAY = Date.UTC(2026, 11, 11);
const JDOE = { user: 'jdoe', role: 'operator' } as const;
const AKIM = { user: 'akim', role: 'viewer' } as const;

const at = (ms: number) => new Date(ms).toISOString();

// An entry by hand: a note by alice on c1, unless told otherwise.
const entry = (id: string, change: Partial<StoreEntry>): StoreEntry => ({
  id,
  kind: 'note',
  hosts: ['c1'],
  action: null,
  text: '',
  part: null,
  serial: null,
  ticket: null,
  by: 'alice',
  at: NOW,
  ...change,
});

// An action by alice on one node, written `ago` before now.
const did = (
  id: string,
  name: string,
  action: string,
  text: string,
  ago: number,
  outSince: number | null = null
): StoreEntry =>
  entry(id, { kind: 'action', hosts: [name], action, text, at: NOW - ago, outSince });

// A plan by alice on c1 to c4, made 9 days ago, that ran from 7 days ago and ended 6 days ago,
// unless told otherwise.
const plan = (id: string, change: Partial<StorePlan>): StorePlan => ({
  id,
  kind: 'maintenance',
  hosts: ['c1', 'c2', 'c3', 'c4'],
  reason: 'PDU swap',
  drainAt: NOW - 8 * DAY,
  startsAt: NOW - 7 * DAY,
  endsAt: NOW - 6 * DAY,
  assignee: 'jdoe',
  by: 'alice',
  createdAt: NOW - 9 * DAY,
  state: 'ended',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: true,
  drained: [],
  maintained: [],
  failed: [],
  ...change,
});

// A plan still to come: it drains tomorrow.
const SCHEDULED: Partial<StorePlan> = {
  state: 'scheduled',
  drainAt: NOW + DAY,
  startsAt: NOW + 2 * DAY,
  endsAt: NOW + 3 * DAY,
  drainRan: false,
};

// A store by hand, empty unless told otherwise. Its entries are given newest first.
const store = (change: Partial<BoardStore>): BoardStore => ({
  entries: [],
  claims: [],
  plans: [],
  lastVisit: new Map(),
  firstSeen: new Map(),
  revision: 0,
  ...change,
});

// The last update of a node on a board: the entry whose nodes hold it.
const updateOf = (board: BbuiBoard, name: string) =>
  board.last_updates.find((e) => expand(e.hosts).includes(name));

describe('the board', () => {
  it("a viewer's board has no text, no title, no plan reason and no first-seen time", () => {
    const s = store({
      entries: [
        entry('n-3', { hosts: ['c1', 'c2'], text: 'fan noisy', at: NOW - HOUR }),
        did('j-2', 'c1', 'End maintenance', 'done', 2 * HOUR, NOW - 4 * HOUR),
        entry('l-1', { kind: 'logbook', text: 'PSU swapped', at: NOW - 3 * HOUR }),
      ],
      claims: [{ id: 'c-1', hosts: ['c1'], by: 'alice', since: NOW - 5 * HOUR }],
      plans: [plan('p-1', SCHEDULED)],
      firstSeen: new Map([['c1|Not responding', { at: NOW - 5 * MIN }]]),
      revision: 7,
    });
    const op = buildBoard(s, JDOE, TODAY, NOW);
    const viewer = buildBoard(s, AKIM, TODAY, NOW);

    // jdoe reads them all.
    expect(updateOf(op, 'c1')?.text).toBe('fan noisy');
    expect(op.back.map((e) => [e.text, e.title])).toEqual([['done', 'PSU swapped']]);
    expect(op.plans.map((p) => p.reason)).toEqual(['PDU swap']);
    expect(op.first_seen).toEqual({ 'c1|Not responding': '2026-12-11T08:55:00.000Z' });

    // akim reads none of them.
    expect(viewer.last_updates.map((e) => e.text)).toEqual([null]);
    expect(viewer.back.map((e) => [e.text, e.title])).toEqual([[null, null]]);
    expect(viewer.plans.map((p) => p.reason)).toEqual([null]);
    expect(viewer.first_seen).toEqual({});

    // The rest is jdoe's: ids, kinds, authors, times and node sets.
    expect(viewer.last_updates).toEqual(op.last_updates.map((e) => ({ ...e, text: null })));
    expect(viewer.back).toEqual(op.back.map((e) => ({ ...e, text: null, title: null })));
    expect(viewer.plans).toEqual(op.plans.map((p) => ({ ...p, reason: null })));
    expect(viewer.claims).toEqual(op.claims);
    expect(viewer.revision).toBe(7);
  });

  it("a viewer's board names BBUI's own actions only: any other name is free text", () => {
    const entries = [
      did('j-6', 'c1', 'IB cable swapped, vendor on site', '', HOUR),
      did('j-5', 'c2', 'Power reset', 'hung', 2 * HOUR),
      did('j-4', 'c3', 'Power reset not sent', '', 3 * HOUR),
      did('j-3', 'c4', 'Resume', '', 4 * HOUR),
      // The store writes these itself, under its own words.
      entry('j-2', { kind: 'claim', hosts: ['c5'], action: 'take over', at: NOW - 5 * HOUR }),
      entry('j-1', { kind: 'plan', hosts: ['c6'], action: 'end now', at: NOW - 6 * HOUR }),
    ];
    const names = (who: typeof JDOE | typeof AKIM) =>
      buildBoard(store({ entries }), who, TODAY, NOW).last_updates.map((e) => e.action);
    const others = ['Power reset', 'Power reset not sent', 'Resume', 'take over', 'end now'];
    expect(names(JDOE)).toEqual(['IB cable swapped, vendor on site', ...others]);
    expect(names(AKIM)).toEqual([null, ...others]);
    // Who, when, node and kind stay.
    const c1 = updateOf(buildBoard(store({ entries }), AKIM, TODAY, NOW), 'c1');
    expect(c1).toMatchObject({ kind: 'action', hosts: 'c1', author: 'alice', text: null });
  });

  it("a node's last update is its newest entry of the last 7 days, one entry for all its nodes", () => {
    const s = store({
      entries: [
        entry('n-3', { hosts: ['c1', 'c2'], text: 'fan noisy', at: NOW - HOUR }),
        entry('n-2', { text: 'older', at: NOW - 3 * HOUR }),
        entry('n-1', { hosts: ['c3'], text: 'too old', at: NOW - 8 * DAY }),
      ],
    });
    // n-2 is the newest on no node, and n-1 is too old: neither is listed.
    expect(buildBoard(s, JDOE, TODAY, NOW).last_updates).toEqual([
      {
        id: 'n-3',
        kind: 'note',
        hosts: 'c[1-2]',
        action: null,
        author: 'alice',
        created_at: '2026-12-11T08:00:00.000Z',
        out_since: null,
        text: 'fan noisy',
      },
    ]);
  });

  it('a plan that did not start is no update of its nodes, then or at its end, and its cancel by a person is', () => {
    const ofPlan = (id: string, action: string, hosts: string[], by: string, at: number) =>
      entry(id, { kind: 'plan', hosts, action, by, at });
    const entries = [
      ofPlan('j-5', 'cancelled', ['c1', 'c2'], 'bbui', NOW - 1),
      ofPlan('j-4', 'not started', ['c1', 'c2'], 'bbui', NOW - 2),
      entry('n-3', { hosts: ['c1'], text: 'rebooting it', at: NOW - HOUR }),
      ofPlan('j-2', 'cancelled', ['c3'], 'alice', NOW - 2 * HOUR),
      ofPlan('j-1', 'created', ['c3'], 'alice', NOW - 3 * HOUR),
    ];
    const board = buildBoard(store({ entries }), JDOE, TODAY, NOW);
    expect(updateOf(board, 'c1')).toMatchObject({ kind: 'note', text: 'rebooting it' });
    expect(updateOf(board, 'c2')).toBeUndefined();
    expect(updateOf(board, 'c3')).toMatchObject({ kind: 'plan', action: 'cancelled' });
  });

  it('the last updates give each node once, however many entries cover it', () => {
    // 1000 nodes whose numbers do not fold into a range, one note on all of them, then one on each
    // of ten nested halves.
    const hosts = Array.from({ length: 1000 }, (_, i) => `c${String(2 * i + 1).padStart(4, '0')}`);
    const entries = [entry('n-1', { hosts, at: NOW - HOUR })];
    let half = hosts;
    for (let i = 2; i <= 11; i++) {
      half = half.slice(0, Math.ceil(half.length / 2));
      entries.unshift(entry(`n-${i}`, { hosts: half, at: NOW - HOUR + i }));
    }
    const { last_updates } = buildBoard(store({ entries }), JDOE, TODAY, NOW);

    expect(JSON.stringify(last_updates).length).toBeLessThan(20_000);
    expect(fold(last_updates.flatMap((e) => expand(e.hosts)))).toBe(fold(hosts));
    expect(last_updates.reduce((n, e) => n + expand(e.hosts).length, 0)).toBe(hosts.length);
  });

  it('back lists the returns since the earlier of today and the last visit, 7 days at most, titled by what was written while the nodes were out', () => {
    const out = NOW - 6 * HOUR;
    const entries = [
      // c3: a note after its return, none while it was out: its own text.
      entry('n-11', { hosts: ['c3'], text: 'after', at: NOW - 30 * MIN }),
      did('j-10', 'c3', 'Resume', 'probes green', HOUR, out),
      // c2: a note while it was out; its logbook entry is older than its time out.
      did('j-9', 'c2', 'Resume', 'back', 2 * HOUR, out),
      // c1: a logbook entry while it was out beats a newer note.
      did('j-8', 'c1', 'End maintenance', 'done', 3 * HOUR, out),
      entry('n-7', { text: 'cable reseated', at: NOW - 4 * HOUR }),
      entry('n-6', { hosts: ['c2'], text: 'fan noisy', at: NOW - 4 * HOUR - 30 * MIN }),
      entry('l-5', { kind: 'logbook', text: 'PSU swapped', at: NOW - 5 * HOUR }),
      entry('l-4', { kind: 'logbook', hosts: ['c2'], text: 'old repair', at: NOW - 7 * HOUR }),
      // c5 an hour before today, c4 three hours before, c6 8 days ago: no time out known.
      did('j-3', 'c5', 'Resume', 'late', NOW - TODAY + HOUR),
      did('j-2', 'c4', 'Resume', 'evening', NOW - TODAY + 3 * HOUR),
      did('j-1', 'c6', 'Resume', 'last week', 8 * DAY),
    ];
    const backAfter = (visit: number) =>
      buildBoard(
        store({ entries, lastVisit: new Map([['jdoe', visit]]) }),
        JDOE,
        TODAY,
        NOW
      ).back.map((e) => [e.hosts, e.title]);
    const today = [
      ['c3', 'probes green'],
      ['c2', 'fan noisy'],
      ['c1', 'PSU swapped'],
    ];
    // A visit 2 hours before today: from the visit. c4 is older than both.
    expect(backAfter(TODAY - 2 * HOUR)).toEqual([...today, ['c5', 'late']]);
    // A visit an hour after today began: from today.
    expect(backAfter(TODAY + HOUR)).toEqual(today);
    // A visit 10 days ago: from 7 days ago.
    expect(backAfter(NOW - 10 * DAY)).toEqual([...today, ['c5', 'late'], ['c4', 'evening']]);
  });

  describe('after a removal', () => {
    const removed = { by: 'bob', at: NOW, reason: 'it held a password' };
    const removal = (hosts: string[]) =>
      entry('j-9', {
        kind: 'removal',
        hosts,
        action: 'Removed the text of a note by alice',
        text: 'it held a password',
        by: 'bob',
      });

    it('the last update is the entry, with no text, and never the removal', () => {
      const s = store({
        entries: [
          removal(['c1', 'c2']),
          did('j-3', 'c2', 'Drain', 'fan', HOUR),
          entry('n-1', { hosts: ['c1', 'c2'], removed, at: NOW - 2 * HOUR }),
        ],
      });
      for (const who of [JDOE, AKIM]) {
        const board = buildBoard(s, who, TODAY, NOW);
        expect(board.last_updates.map((e) => [e.id, e.hosts])).toEqual([
          ['j-3', 'c2'],
          ['n-1', 'c1'],
        ]);
        expect(updateOf(board, 'c1')).toMatchObject({ kind: 'note', author: 'alice', text: null });
      }
    });

    it('a return is titled by the next record that has a text, else by its own reason', () => {
      const back = did('j-4', 'c1', 'Resume', 'probes green', HOUR, NOW - 6 * HOUR);
      const titles = (...entries: StoreEntry[]) =>
        buildBoard(store({ entries: [back, ...entries] }), JDOE, TODAY, NOW).back.map(
          (e) => e.title
        );
      const cleaned = entry('l-3', { kind: 'logbook', removed, at: NOW - 2 * HOUR });
      const older = entry('l-2', { kind: 'logbook', text: 'PSU swapped', at: NOW - 3 * HOUR });
      const note = entry('n-1', { text: 'fan noisy', at: NOW - 3 * HOUR });
      expect(titles(cleaned, older, note)).toEqual(['PSU swapped']);
      expect(titles(cleaned, note)).toEqual(['fan noisy']);
      expect(titles(cleaned)).toEqual(['probes green']);
      // Written in the same millisecond as the return.
      expect(
        titles(entry('l-1', { kind: 'logbook', text: 'fan changed', at: NOW - HOUR }))
      ).toEqual(['fan changed']);
    });

    it('nothing is new since the last visit but what was', () => {
      const note = entry('n-1', { by: 'alice', removed, at: NOW - HOUR });
      const news = (...entries: StoreEntry[]) =>
        buildBoard(store({ entries }), JDOE, TODAY, NOW).since_last_visit;
      expect(news(removal(['c1']), note)).toEqual(news(note));
      expect(news(note)).toEqual({ notes: 1, maintenances: 0 });
    });
  });

  it('reads the entries from 7 days ago, or from an older last visit', () => {
    expect(boardFrom(null, NOW)).toBe(NOW - 7 * DAY);
    expect(boardFrom(NOW - HOUR, NOW)).toBe(NOW - 7 * DAY);
    expect(boardFrom(NOW - 10 * DAY, NOW)).toBe(NOW - 10 * DAY);
  });

  it('reads what was written before the nodes went out no more often for many returns than for one', () => {
    let reads = 0;
    // A long-past visit: the board is given both. The search for a title may end on the first one, an
    // action, which titles nothing.
    const first = did('j-2', 'c1', 'Power reset', 'weeks ago', 30 * DAY);
    const old = new Proxy(entry('n-1', { text: 'months ago', at: NOW - 90 * DAY }), {
      get(target, key, receiver) {
        reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const readsWith = (returns: number) => {
      reads = 0;
      const entries = Array.from({ length: returns }, (_, i) =>
        did(`j-${returns + 2 - i}`, 'c1', 'Resume', 'back', (i + 1) * MIN, NOW - 6 * HOUR)
      );
      const lastVisit = new Map([['jdoe', NOW - 100 * DAY]]);
      const s = store({ entries: [...entries, first, old], lastVisit });
      const { back } = buildBoard(s, JDOE, TODAY, NOW);
      expect(back.map((e) => e.title)).toEqual(entries.map(() => 'back'));
      return reads;
    };
    expect(readsWith(50)).toBe(readsWith(1));
  });

  it('needs the entries written since the oldest time out of its returns, for their titles', () => {
    const visit = NOW - 2 * DAY;
    const oldest = (entries: StoreEntry[], last: number | null = visit) =>
      oldestTimeOut(entries, last, TODAY, NOW);
    const returned = did('j-3', 'c1', 'End maintenance', 'done', HOUR, NOW - 60 * DAY);
    const entries = [
      // Another action than a return, and a return with no time out known.
      did('j-5', 'c1', 'Power reset', 'hung', HOUR, NOW - 90 * DAY),
      did('j-4', 'c2', 'Resume', 'back', HOUR),
      returned,
      did('j-2', 'c3', 'Resume', 'back', 2 * HOUR, NOW - 30 * DAY),
      // Before the visit and today: not in back.
      did('j-1', 'c4', 'Resume', 'back', 3 * DAY, NOW - 80 * DAY),
    ];
    expect(oldest(entries)).toBe(NOW - 60 * DAY);
    expect(oldest(entries, NOW - 4 * DAY)).toBe(NOW - 80 * DAY);
    expect(oldest(entries.filter((e) => e !== returned))).toBe(NOW - 30 * DAY);
    expect(oldest(entries.slice(0, 2))).toBeNull();
  });

  it('is the same from the entries that boardFrom and oldestTimeOut name as from all of them', () => {
    const visit = NOW - 10 * DAY;
    const out = NOW - 60 * DAY;
    const returned = did('j-9', 'c1', 'End maintenance', 'done', HOUR, out);
    // On each boundary, and a millisecond before it.
    const around = (id: number, time: number, change: Partial<StoreEntry>) => [
      entry(`n-${id + 1}`, { ...change, text: 'on it', at: time }),
      entry(`n-${id}`, { ...change, text: 'before it', at: time - 1 }),
    ];
    const week = around(7, NOW - 7 * DAY, { hosts: ['c2'] });
    const visited = around(5, visit, { hosts: ['c3'] });
    const wentOut = around(3, out, { kind: 'logbook' });
    const older = entry('l-2', { kind: 'logbook', text: 'older', at: NOW - 90 * DAY });
    const check = (entries: StoreEntry[], last: number | null) => {
      const lastVisit = new Map(last === null ? [] : [['jdoe', last]]);
      const from = boardFrom(last, NOW);
      const recent = entries.filter((e) => e.at >= from);
      const since = Math.min(from, oldestTimeOut(recent, last, TODAY, NOW) ?? from);
      const read = entries.filter((e) => e.at >= since);
      const board = (some: StoreEntry[]) =>
        buildBoard(store({ entries: some, lastVisit }), JDOE, TODAY, NOW);
      expect(board(read)).toEqual(board(entries));
      return { read: read.length, board: board(read) };
    };

    const all = [returned, ...week, ...visited, ...wentOut, older];
    for (const last of [visit, null]) {
      const { read, board } = check(all, last);
      // Up to the entry written as the node went out, whose text titles its return.
      expect(read).toBe(6);
      expect(board.back.map((e) => e.title)).toEqual(['on it']);
      expect(board.last_updates.map((e) => e.hosts)).toEqual(['c1', 'c2']);
    }
    // With no return, the visit says how far, or the 7 days without one.
    const quiet = [...week, ...visited, ...wentOut, older];
    expect(check(quiet, visit).read).toBe(3);
    expect(check(quiet, null).read).toBe(1);
  });

  it('news is what others wrote strictly after the last visit', () => {
    const visit = NOW - 2 * HOUR;
    const s = store({
      entries: [
        entry('n-5', { by: 'jdoe', text: 'mine', at: NOW - HOUR }),
        entry('j-4', {
          kind: 'action',
          hosts: ['c2'],
          action: 'Start maintenance',
          text: 'PSU',
          at: visit + 30 * MIN,
        }),
        entry('n-3', { by: 'bob', text: 'just after', at: visit + 1 }),
        entry('n-2', { text: 'read at the visit', at: visit }),
        entry('n-1', { text: 'before', at: visit - HOUR }),
      ],
      lastVisit: new Map([['jdoe', visit]]),
    });
    const board = buildBoard(s, JDOE, TODAY, NOW);
    expect(board.since_last_visit).toEqual({ notes: 1, maintenances: 1 });
    expect(board.me).toEqual({ user: 'jdoe', last_visit: '2026-12-11T07:00:00.000Z' });
  });

  it('the plans: scheduled, waiting and running ones, and those ended or cancelled in the last 7 days', () => {
    const s = store({
      plans: [
        plan('p-1', { ...SCHEDULED, drainRan: false, drained: [] }),
        // Running whatever its end: its return can wait for jobs.
        plan('p-2', { state: 'running', endsAt: NOW - 8 * DAY, returning: true }),
        plan('p-3', { state: 'ended' }),
        plan('p-4', { state: 'ended', endsAt: NOW - 8 * DAY }),
        // Cancelled 8 days ago: gone, though its planned end is later.
        plan('p-5', { ...SCHEDULED, state: 'cancelled', cancelledAt: NOW - 8 * DAY }),
        plan('p-6', { ...SCHEDULED, state: 'cancelled', cancelledAt: NOW - DAY }),
        plan('p-7', {
          state: 'held',
          held: ['c3', 'c4'],
          drainRan: true,
          drained: ['c1', 'c2', 'c3'],
          maintained: ['c1', 'c2'],
          // Its start failed on it, then its return.
          failed: ['c4', 'c3', 'c4'],
        }),
        // Waiting whatever its end: it holds its nodes until the worker gives it up.
        plan('p-8', { state: 'waiting', endsAt: NOW - 8 * DAY }),
        // Cancelled 8 days ago, and its nodes are not back yet.
        plan('p-9', { state: 'cancelled', cancelledAt: NOW - 8 * DAY, returning: true }),
        // Nobody ended it at its time: its nodes came back this week.
        { ...plan('p-10', { state: 'held', endsAt: NOW - 8 * DAY }), returningAt: NOW - 7 * DAY },
        { ...plan('p-11', { endsAt: NOW - 8 * DAY }), returningAt: NOW - 7 * DAY - 1 },
        {
          ...plan('p-12', { state: 'cancelled', cancelledAt: NOW - 8 * DAY }),
          returningAt: NOW - DAY,
        },
      ],
    });
    const { plans } = buildBoard(s, JDOE, TODAY, NOW);
    expect(plans.map((p) => p.id)).toEqual([
      'p-1',
      'p-2',
      'p-3',
      'p-6',
      'p-7',
      'p-8',
      'p-9',
      'p-10',
      'p-12',
    ]);
    expect(plans.find((p) => p.id === 'p-7')).toEqual({
      id: 'p-7',
      kind: 'maintenance',
      hosts: 'c[1-4]',
      reason: 'PDU swap',
      drain_at: at(NOW - 8 * DAY),
      starts_at: at(NOW - 7 * DAY),
      ends_at: '2026-12-05T09:00:00.000Z',
      assignee: 'jdoe',
      author: 'alice',
      created_at: at(NOW - 9 * DAY),
      state: 'held',
      held: 'c[3-4]',
      drained: 'c[1-3]',
      maintained: 'c[1-2]',
      failed: 'c[3-4]',
    });
    // Its drain has not run, and says so: one that found no node to drain gives an empty set.
    const sets = { held: null, drained: null, maintained: null, failed: null };
    expect(plans[0]).toMatchObject(sets);
    const none = plan('p-1', { drainRan: true, drained: [], maintained: [], failed: [], held: [] });
    expect(planToWire(none, true)).toMatchObject({ ...sets, drained: '' });
  });
});
