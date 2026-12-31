import { describe, expect, it } from 'vitest';
import type {
  BbuiBoard,
  BbuiBoardEntry,
  BbuiJournalEntry,
  BbuiHostRecord,
  BbuiPlan,
} from '../wire';
import {
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiStatus,
  fromBbuiThread,
} from './bbui';

const record = (notes: BbuiHostRecord['notes']): BbuiHostRecord => ({
  host: 'c017',
  notes,
  claim: null,
  logbook: [],
});

describe('fromBbuiHost', () => {
  it('turns a wire note into a model note, times in ms, its node set expanded', () => {
    const store = fromBbuiHost(
      record([
        {
          id: 'n-1',
          hosts: 'c[016-017]',
          text: 'Swapped the DIMM',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T09:00:00Z',
        },
      ])
    );
    expect(store.notes).toEqual([
      {
        id: 'n-1',
        hosts: ['c016', 'c017'],
        text: 'Swapped the DIMM',
        removed: null,
        by: 'jdoe',
        at: Date.UTC(2026, 11, 11, 9),
      },
    ]);
  });

  it('sorts newest first', () => {
    const store = fromBbuiHost(
      record([
        {
          id: 'n-1',
          hosts: 'c017',
          text: 'a',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T08:00:00Z',
        },
        {
          id: 'n-3',
          hosts: 'c017',
          text: 'c',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T10:00:00Z',
        },
        {
          id: 'n-2',
          hosts: 'c017',
          text: 'b',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T09:00:00Z',
        },
      ])
    );
    expect(store.notes.map((n) => n.id)).toEqual(['n-3', 'n-2', 'n-1']);
  });

  it('drops a note whose created_at does not parse, whose text is empty or whose node set does not expand', () => {
    const at = '2026-12-11T09:00:00Z';
    const store = fromBbuiHost(
      record([
        {
          id: 'n-1',
          hosts: 'c017',
          text: 'kept',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T08:00:00Z',
        },
        {
          id: 'n-2',
          hosts: 'c017',
          text: 'bad time',
          redacted: null,
          author: 'jdoe',
          created_at: 'yesterday',
        },
        { id: 'n-3', hosts: 'c017', text: '   ', redacted: null, author: 'jdoe', created_at: at },
        { id: 'n-4', hosts: 'c017', text: '', redacted: null, author: 'jdoe', created_at: at },
        {
          id: 'n-5',
          hosts: 'c[017-',
          text: 'bad set',
          redacted: null,
          author: 'jdoe',
          created_at: at,
        },
      ])
    );
    expect(store.notes.map((n) => n.id)).toEqual(['n-1']);
  });

  it('turns the claim and the logbook into the model, newest first, and drops a bad entry', () => {
    const store = fromBbuiHost({
      host: 'c017',
      notes: [],
      claim: { user: 'mlefevre', since: '2026-12-11T09:10:00Z' },
      logbook: [
        {
          id: 'l-1',
          text: 'Swapped the DIMM',
          part: 'DIMM A3',
          serial: null,
          ticket: 'INC-42',
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T08:00:00Z',
        },
        {
          id: 'l-3',
          text: 'Reseated the cable',
          part: null,
          serial: 'SN1',
          ticket: null,
          redacted: null,
          author: 'mlefevre',
          created_at: '2026-12-11T10:00:00Z',
        },
        {
          id: 'l-2',
          text: 'bad time',
          part: null,
          serial: null,
          ticket: null,
          redacted: null,
          author: 'jdoe',
          created_at: 'yesterday',
        },
        {
          id: 'l-4',
          text: '  ',
          part: null,
          serial: null,
          ticket: null,
          redacted: null,
          author: 'jdoe',
          created_at: '2026-12-11T09:00:00Z',
        },
      ],
    });
    expect(store.claim).toEqual({ by: 'mlefevre', since: Date.UTC(2026, 11, 11, 9, 10) });
    expect(store.logbook).toEqual([
      {
        id: 'l-3',
        text: 'Reseated the cable',
        part: null,
        serial: 'SN1',
        ticket: null,
        removed: null,
        by: 'mlefevre',
        at: Date.UTC(2026, 11, 11, 10),
      },
      {
        id: 'l-1',
        text: 'Swapped the DIMM',
        part: 'DIMM A3',
        serial: null,
        ticket: 'INC-42',
        removed: null,
        by: 'jdoe',
        at: Date.UTC(2026, 11, 11, 8),
      },
    ]);
  });

  it("keeps a viewer's entries, whose text is null, as empty ones", () => {
    const at = '2026-12-11T09:00:00Z';
    const none = { text: null, part: null, serial: null, ticket: null };
    const store = fromBbuiHost({
      ...record([
        { id: 'n-1', hosts: 'c017', text: null, redacted: null, author: 'jdoe', created_at: at },
      ]),
      logbook: [{ id: 'l-2', ...none, redacted: null, author: 'alice', created_at: at }],
    });
    const ms = Date.UTC(2026, 11, 11, 9);
    expect(store.notes).toEqual([
      { id: 'n-1', hosts: ['c017'], text: '', removed: null, by: 'jdoe', at: ms },
    ]);
    expect(store.logbook).toEqual([
      { ...none, id: 'l-2', text: '', removed: null, by: 'alice', at: ms },
    ]);
  });

  it('keeps an entry whose text was removed, and says who, when and why', () => {
    const at = '2026-12-11T09:00:00Z';
    const redacted = { by: 'jdoe', at: '2026-12-11T09:05:00Z', reason: 'it held a password' };
    const fields = { part: 'DIMM A3', serial: null, ticket: 'INC-42' };
    const note = { hosts: 'c017', text: null, author: 'alice', created_at: at };
    const store = fromBbuiHost({
      ...record([
        { ...note, id: 'n-1', redacted },
        { ...note, id: 'n-2', redacted: { ...redacted, at: 'soon', reason: null } },
      ]),
      logbook: [
        {
          ...fields,
          id: 'l-3',
          text: null,
          redacted,
          author: 'alice',
          created_at: at,
        },
      ],
    });
    const ms = Date.UTC(2026, 11, 11, 9);
    const removed = { by: 'jdoe', at: ms + 5 * 60_000, reason: 'it held a password' };
    const kept = { hosts: ['c017'], text: '', by: 'alice', at: ms };
    expect(store.notes).toEqual([
      { ...kept, id: 'n-1', removed },
      // A time that does not parse is that of the entry: the text has gone all the same.
      { ...kept, id: 'n-2', removed: { by: 'jdoe', at: ms, reason: null } },
    ]);
    expect(store.logbook).toEqual([
      { ...fields, id: 'l-3', text: '', removed, by: 'alice', at: ms },
    ]);
  });

  it('has no claim when the wire has none, or when its time does not parse', () => {
    expect(fromBbuiHost(record([])).claim).toBeNull();
    const bad = { ...record([]), claim: { user: 'jdoe', since: 'soon' } };
    expect(fromBbuiHost(bad).claim).toBeNull();
  });
});

// A wire entry: an action on c[001-002] unless a case changes it.
const entry = (change: Partial<BbuiJournalEntry>): BbuiJournalEntry => ({
  id: 'j-1',
  kind: 'action',
  hosts: 'c[001-002]',
  action: 'Drain',
  text: 'fan',
  part: null,
  serial: null,
  ticket: null,
  plan: null,
  redacted: null,
  author: 'jdoe',
  created_at: '2026-12-11T09:00:00Z',
  ...change,
});

describe('fromBbuiJournal', () => {
  it('reads a batch count only when it is a whole number above zero', () => {
    const bad = [0, -1, 2.5, '3'] as unknown as number[];
    const page = fromBbuiJournal({
      entries: bad.map((batches, i) => entry({ id: `j-${i}`, batches })),
      total: 4,
      authors: ['jdoe'],
    });
    expect(page.entries.map((e) => e.batches)).toEqual([null, null, null, null]);
  });

  it('reads the batches of an entry, and a missing value as null', () => {
    const page = fromBbuiJournal({
      entries: [entry({ id: 'j-1', batches: 3 }), entry({ id: 'j-2' })],
      total: 2,
      authors: ['jdoe'],
    });
    expect(page.entries.map((e) => [e.id, e.batches])).toEqual([
      ['j-1', 3],
      ['j-2', null],
    ]);
  });

  it('turns a journal page into the model, times in ms', () => {
    const page = fromBbuiJournal({
      entries: [
        entry({}),
        entry({
          id: 'l-2',
          kind: 'logbook',
          hosts: 'c145',
          action: null,
          text: 'NVMe swapped',
          part: 'NVMe 3.84 TB',
          serial: 'S6EUNX0T187',
          ticket: 'RMA 87120',
          author: 'mlefevre',
          created_at: '2026-12-11T10:00:00Z',
        }),
      ],
      total: 12,
      authors: ['jdoe', 'mlefevre'],
    });
    expect(page).toEqual({
      // Newest first.
      entries: [
        {
          id: 'l-2',
          kind: 'logbook',
          hosts: ['c145'],
          action: null,
          text: 'NVMe swapped',
          part: 'NVMe 3.84 TB',
          serial: 'S6EUNX0T187',
          ticket: 'RMA 87120',
          batches: null,
          removed: null,
          by: 'mlefevre',
          at: Date.UTC(2026, 11, 11, 10),
        },
        {
          id: 'j-1',
          kind: 'action',
          hosts: ['c001', 'c002'],
          action: 'Drain',
          text: 'fan',
          part: null,
          serial: null,
          ticket: null,
          batches: null,
          removed: null,
          by: 'jdoe',
          at: Date.UTC(2026, 11, 11, 9),
        },
      ],
      total: 12,
      authors: ['jdoe', 'mlefevre'],
    });
  });

  it('reads an entry whose text was removed, and a null text as an empty one', () => {
    const redacted = { by: 'alice', at: '2026-12-11T09:05:00Z', reason: 'it held a password' };
    const page = fromBbuiJournal({
      entries: [
        entry({ id: 'n-1', kind: 'note', action: null, text: null, redacted }),
        entry({ id: 'n-2', kind: 'note', action: null, text: null }),
      ],
      total: 2,
      authors: ['jdoe'],
    });
    expect(page.entries).toMatchObject([
      {
        id: 'n-1',
        text: '',
        removed: { by: 'alice', at: Date.UTC(2026, 11, 11, 9, 5), reason: 'it held a password' },
      },
      { id: 'n-2', text: '', removed: null },
    ]);
  });

  it('drops an entry whose time does not parse or whose node set does not expand, and keeps an empty set', () => {
    const page = fromBbuiJournal({
      entries: [
        entry({ id: 'j-1', created_at: 'yesterday' }),
        entry({ id: 'j-2', hosts: 'c[001-' }),
        entry({ id: 'j-3', hosts: '', action: 'Silence', text: '' }),
        entry({ id: 'j-4' }),
      ],
      total: 4,
      authors: ['jdoe'],
    });
    expect(page.entries.map((e) => [e.id, e.hosts])).toEqual([
      ['j-3', []],
      ['j-4', ['c001', 'c002']],
    ]);
    // The page's count is the store's: it pages the entries it holds.
    expect(page.total).toBe(4);
  });

  it('keeps an entry of a kind it does not know', () => {
    const page = fromBbuiJournal({
      entries: [entry({ id: 'w-1', kind: 'watch', action: 'added', text: 'flaky IB port' })],
      total: 1,
      authors: ['jdoe'],
    });
    expect(page.entries).toEqual([
      expect.objectContaining({ id: 'w-1', kind: 'watch', action: 'added', text: 'flaky IB port' }),
    ]);
  });
});

// A board entry: jdoe's Resume of c[001-002] at 09:00 unless a case changes it.
const boardEntry = (change: Partial<BbuiBoardEntry>): BbuiBoardEntry => ({
  id: 'j-1',
  kind: 'action',
  hosts: 'c[001-002]',
  action: 'Resume',
  author: 'jdoe',
  created_at: '2026-12-11T09:00:00Z',
  out_since: '2026-12-11T05:08:00Z',
  text: 'Fan replaced',
  ...change,
});

const board = (change: Partial<BbuiBoard>): BbuiBoard => ({
  revision: 42,
  claims: [],
  plans: [],
  me: { user: 'jdoe', last_visit: null },
  last_updates: [],
  back: [],
  since_last_visit: { notes: 0, maintenances: 0 },
  first_seen: {},
  ...change,
});

// A plan: mlefevre's maintenance of c[033-034], held on c034, since the 10th.
const wirePlan = (change: Partial<BbuiPlan>): BbuiPlan => ({
  id: 'p-7',
  kind: 'maintenance',
  hosts: 'c[033-034]',
  reason: 'rack r02 firmware',
  drain_at: '2026-12-10T04:00:00Z',
  starts_at: '2026-12-10T08:00:00Z',
  ends_at: '2026-12-10T12:00:00Z',
  assignee: 'jdoe',
  author: 'mlefevre',
  created_at: '2026-12-08T09:00:00Z',
  state: 'held',
  held: 'c034',
  drained: 'c[033-034]',
  maintained: 'c033',
  failed: 'c034',
  ...change,
});

describe('fromBbuiBoard', () => {
  it("turns the board's plans into the model", () => {
    const model = fromBbuiBoard(
      board({
        plans: [
          wirePlan({}),
          wirePlan({ id: 'p-8', held: null, drained: null, maintained: null, failed: null }),
          wirePlan({ id: 'p-9', drained: '' }),
        ],
      })
    );
    expect(model.plans).toEqual([
      {
        id: 'p-7',
        kind: 'maintenance',
        hosts: ['c033', 'c034'],
        reason: 'rack r02 firmware',
        drainAt: Date.UTC(2026, 11, 10, 4),
        startsAt: Date.UTC(2026, 11, 10, 8),
        endsAt: Date.UTC(2026, 11, 10, 12),
        assignee: 'jdoe',
        by: 'mlefevre',
        at: Date.UTC(2026, 11, 8, 9),
        state: 'held',
        held: ['c034'],
        drained: ['c033', 'c034'],
        maintained: ['c033'],
        failed: ['c034'],
      },
      // Its drain has not run, and the one of the next found no node.
      expect.objectContaining({ id: 'p-8', held: [], drained: null, maintained: [], failed: [] }),
      expect.objectContaining({ id: 'p-9', drained: [] }),
    ]);
  });

  it("a viewer's plan has no reason, and a plan whose time or node set does not read is dropped", () => {
    const model = fromBbuiBoard(
      board({
        plans: [
          wirePlan({ reason: null }),
          wirePlan({ id: 'p-9', starts_at: 'soon' }),
          wirePlan({ id: 'p-10', hosts: 'c[033-' }),
          wirePlan({ id: 'p-11', held: 'c[03-' }),
          wirePlan({ id: 'p-12', drained: 'c[03-' }),
          wirePlan({ id: 'p-13', maintained: 'c[03-' }),
          wirePlan({ id: 'p-14', failed: 'c[03-' }),
        ],
      })
    );
    expect(model.plans.map((p) => [p.id, p.reason])).toEqual([['p-7', null]]);
  });

  it('turns the board into the model, claims indexed by host', () => {
    const c211 = { id: 'c-16', hosts: 'c[211-212]', user: 'jdoe', since: '2026-12-11T07:10:00Z' };
    const c017 = { id: 'c-24', hosts: 'c017', user: 'mlefevre', since: '2026-12-11T08:40:00Z' };
    const note = boardEntry({
      id: 'n-23',
      kind: 'note',
      hosts: 'io11',
      action: null,
      out_since: null,
      text: 'Purging old scratch',
    });
    const take = boardEntry({ id: 'j-17', kind: 'claim', hosts: 'c[211-212]', action: 'take' });
    const model = fromBbuiBoard(
      board({
        claims: [c211, c017],
        me: { user: 'jdoe', last_visit: '2026-12-10T17:00:00Z' },
        last_updates: [note, take],
        back: [
          { ...boardEntry({ id: 'j-12', created_at: '2026-12-11T05:45:00Z' }), title: 'DIMM' },
          { ...boardEntry({ id: 'j-20', out_since: null }), title: null },
        ],
        since_last_visit: { notes: 3, maintenances: 1 },
        first_seen: { 'c018|slurm:drain:bad fan': '2026-12-11T08:58:00Z' },
      })
    );
    const claim211 = {
      id: 'c-16',
      hosts: ['c211', 'c212'],
      by: 'jdoe',
      since: Date.UTC(2026, 11, 11, 7, 10),
    };
    expect(model.revision).toBe(42);
    expect(model.claims).toEqual([
      claim211,
      { id: 'c-24', hosts: ['c017'], by: 'mlefevre', since: Date.UTC(2026, 11, 11, 8, 40) },
    ]);
    expect(model.claimByHost.get('c212')).toBe(model.claims[0]);
    expect(model.claimByHost.get('c017')?.by).toBe('mlefevre');
    expect(model.claimByHost.has('c018')).toBe(false);
    expect(model.me).toEqual({ user: 'jdoe', lastVisit: Date.UTC(2026, 11, 10, 17) });
    // One entry, the last update of both its hosts.
    expect(model.lastUpdates.get('c211')).toMatchObject({
      hosts: ['c211', 'c212'],
      action: 'take',
    });
    expect(model.lastUpdates.get('c212')).toBe(model.lastUpdates.get('c211'));
    expect([...model.lastUpdates.keys()]).toEqual(['io11', 'c211', 'c212']);
    expect(model.lastUpdates.get('io11')).toEqual({
      id: 'n-23',
      kind: 'note',
      hosts: ['io11'],
      action: null,
      by: 'jdoe',
      at: Date.UTC(2026, 11, 11, 9),
      // Unknown, never 0.
      outSince: null,
      text: 'Purging old scratch',
    });
    // Newest first; a viewer's title is null.
    expect(model.back.map((e) => [e.id, e.hosts, e.at, e.outSince, e.title])).toEqual([
      ['j-20', ['c001', 'c002'], Date.UTC(2026, 11, 11, 9), null, null],
      [
        'j-12',
        ['c001', 'c002'],
        Date.UTC(2026, 11, 11, 5, 45),
        Date.UTC(2026, 11, 11, 5, 8),
        'DIMM',
      ],
    ]);
    expect(model.sinceLastVisit).toEqual({ notes: 3, maintenances: 1 });
    expect(model.firstSeen).toEqual(
      new Map([['c018|slurm:drain:bad fan', Date.UTC(2026, 11, 11, 8, 58)]])
    );
  });

  it("gives each node the entry that lists it, and leaves out one whose nodes don't read", () => {
    const model = fromBbuiBoard(
      board({
        last_updates: [
          boardEntry({ id: 'n-2', hosts: 'b' }),
          boardEntry({ id: 'n-3', hosts: 'c[001-' }),
          boardEntry({ id: 'n-1', hosts: 'a,c' }),
        ],
      })
    );
    expect([...model.lastUpdates].map(([name, e]) => [name, e.id])).toEqual([
      ['b', 'n-2'],
      ['a', 'n-1'],
      ['c', 'n-1'],
    ]);
  });

  it('drops a bad entry', () => {
    const model = fromBbuiBoard(
      board({
        claims: [
          { id: 'c-1', hosts: 'c[001-', user: 'jdoe', since: '2026-12-11T09:00:00Z' },
          { id: 'c-2', hosts: 'c002', user: 'jdoe', since: 'soon' },
          { id: 'c-3', hosts: 'c003', user: 'jdoe', since: '2026-12-11T09:00:00Z' },
        ],
        me: { user: 'jdoe', last_visit: 'yesterday' },
        last_updates: [
          boardEntry({ id: 'j-1', hosts: 'c001', created_at: 'yesterday' }),
          boardEntry({ id: 'j-2', hosts: 'c[001-' }),
          boardEntry({ id: 'j-3', hosts: 'c003' }),
        ],
        back: [
          { ...boardEntry({ id: 'j-1', created_at: 'soon' }), title: 'a' },
          // A time out that does not parse is unknown: the return itself stands.
          { ...boardEntry({ id: 'j-2', out_since: 'soon' }), title: 'b' },
        ],
        first_seen: { 'c001|check:ssh': 'soon', 'c002|check:ssh': '2026-12-11T08:58:00Z' },
      })
    );
    expect(model.claims.map((c) => c.id)).toEqual(['c-3']);
    expect([...model.claimByHost.keys()]).toEqual(['c003']);
    expect(model.me.lastVisit).toBeNull();
    expect([...model.lastUpdates.keys()]).toEqual(['c003']);
    expect(model.back.map((e) => [e.id, e.outSince])).toEqual([['j-2', null]]);
    expect([...model.firstSeen.keys()]).toEqual(['c002|check:ssh']);
  });

  it('keeps an entry of a kind it does not know', () => {
    // v1 only grows: a newer server may send a kind that this page does not know.
    const watch = boardEntry({ id: 'w-1', kind: 'watch', hosts: 'c018', action: 'added' });
    const model = fromBbuiBoard(board({ last_updates: [watch] }));
    expect(model.lastUpdates.get('c018')).toMatchObject({
      id: 'w-1',
      kind: 'watch',
      hosts: ['c018'],
      action: 'added',
    });
  });
});

describe('fromBbuiThread', () => {
  it('keeps the thread oldest first, and more', () => {
    const thread = fromBbuiThread({
      entries: [
        entry({ id: 'j-2', created_at: '2026-12-11T10:00:00Z' }),
        entry({ id: 'j-1', created_at: '2026-12-11T09:00:00Z' }),
        entry({ id: 'j-3', created_at: 'soon' }),
      ],
      more: true,
    });
    expect(thread.entries.map((e) => e.id)).toEqual(['j-1', 'j-2']);
    expect(thread.entries[0].hosts).toEqual(['c001', 'c002']);
    expect(thread.more).toBe(true);
  });

  it('keeps the order the store gave two entries written at the same time', () => {
    // The store breaks the tie: j-9 was written first. As text, "j-10" would sort before it.
    const at = '2026-12-11T09:00:00Z';
    const thread = fromBbuiThread({
      entries: [
        entry({ id: 'j-8', created_at: '2026-12-11T09:30:00Z' }),
        entry({ id: 'j-9', created_at: at }),
        entry({ id: 'j-10', created_at: at }),
      ],
      more: false,
    });
    expect(thread.entries.map((e) => e.id)).toEqual(['j-9', 'j-10', 'j-8']);
  });
});

describe('fromBbuiStatus', () => {
  const NOW = Date.UTC(2026, 11, 11, 9);
  const since = '2026-12-11T08:52:00Z';
  it.each([
    ['a site that runs no plan', null, { running: null, fault: null }],
    [
      'a worker that does well',
      { running: true, fault: null, fault_since: null },
      { running: true, fault: null },
    ],
    [
      'an account that fails',
      { running: true, fault: 'why', fault_since: since },
      { running: true, fault: { why: 'why', since: Date.parse(since) } },
    ],
    [
      'a time that does not read',
      { running: null, fault: 'why', fault_since: 'soon' },
      { running: null, fault: { why: 'why', since: NOW } },
    ],
  ])('%s', (_, worker, runner) => {
    expect(fromBbuiStatus({ worker }, NOW)).toEqual(runner);
  });
});
