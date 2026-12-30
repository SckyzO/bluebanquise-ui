import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fold } from '../../src/data/nodeset';
import type { BbuiBoard } from '../../src/data/wire';
import type { StoreEntry } from '../../src/store/entries';
import { StoreError } from '../../src/store/errors';
import type { StorePlan } from '../../src/store/plans';
import { auditLine } from '../auth/audit';
import { CommitUnknown, Outage } from '../db/database';
import { NoInventory, type Inventory } from '../store/inventory';
import { NoWorker, type Caller, type ServerStore } from '../store/store';
import { createApi, type ApiAnswer } from './api';
import { BadBody } from './body';

const NOW = Date.UTC(2026, 11, 24, 9, 30, 12, 345);
const MINUTE = Math.floor(NOW / 60_000);
const AT = '2026-12-24T09:30:12.345Z';
const TODAY = '2026-12-24T00:00:00.000Z';
const JDOE: Caller = { user: 'jdoe', role: 'operator', authorization: 'Basic jdoe' };

const entry = (over: Partial<StoreEntry> = {}): StoreEntry => ({
  id: 'n-412',
  kind: 'note',
  hosts: ['c001', 'c002'],
  action: null,
  text: 'Fan noisy',
  part: null,
  serial: null,
  ticket: null,
  by: 'jdoe',
  at: NOW,
  outSince: null,
  ...over,
});
const board = (revision: number) => ({ revision }) as BbuiBoard;
const HOUR = 3_600_000;
const plan = (over: Partial<StorePlan> = {}): StorePlan => ({
  id: 'p-3',
  kind: 'update',
  hosts: ['c002', 'c001'],
  reason: 'PDU swap',
  drainAt: NOW + HOUR,
  startsAt: NOW + 2 * HOUR,
  endsAt: NOW + 3 * HOUR,
  assignee: 'akim',
  by: 'jdoe',
  createdAt: NOW,
  state: 'scheduled',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: false,
  drained: [],
  maintained: [],
  failed: [],
  ...over,
});

const makeStore = () => ({
  revision: vi.fn<ServerStore['revision']>(async () => 7),
  host: vi.fn<ServerStore['host']>(async (_who, host) => ({
    host,
    notes: [],
    claim: null,
    logbook: [],
  })),
  board: vi.fn<ServerStore['board']>(async () => board(7)),
  journal: vi.fn<ServerStore['journal']>(async () => ({ entries: [], total: 0, authors: [] })),
  thread: vi.fn<ServerStore['thread']>(async () => ({ entries: [], more: false })),
  records: vi.fn<ServerStore['records']>(async () => ({ records: [] })),
  addNote: vi.fn<ServerStore['addNote']>(async () => entry()),
  addLogbookEntry: vi.fn<ServerStore['addLogbookEntry']>(async () =>
    entry({ id: 'l-3', kind: 'logbook', hosts: ['c001'], text: 'PSU swapped', part: 'PSU' })
  ),
  recordAction: vi.fn<ServerStore['recordAction']>(async () =>
    entry({ id: 'j-9', kind: 'action', action: 'Power reset', text: 'Hung', batches: 2 })
  ),
  removeText: vi.fn<ServerStore['removeText']>(async () =>
    entry({ text: '', removed: { by: 'alice', at: NOW, reason: 'It held a key' } })
  ),
  forgetRemoved: vi.fn<ServerStore['forgetRemoved']>(async () => {}),
  claim: vi.fn<ServerStore['claim']>(async () => ({
    id: 'c-5',
    hosts: ['c001', 'c002'],
    by: 'jdoe',
    since: NOW,
  })),
  release: vi.fn<ServerStore['release']>(async () => ['c002', 'c001']),
  markRead: vi.fn<ServerStore['markRead']>(async () => NOW),
  reportFirstSeen: vi.fn<ServerStore['reportFirstSeen']>(async () => {}),
  plan: vi.fn<ServerStore['plan']>(async () => plan()),
  cancelPlan: vi.fn<ServerStore['cancelPlan']>(async () => plan({ state: 'cancelled' })),
  endPlan: vi.fn<ServerStore['endPlan']>(async () => plan({ state: 'running', returning: true })),
  startPlan: vi.fn<ServerStore['startPlan']>(async () => plan({ drainAt: NOW, startsAt: NOW })),
});

let store: ReturnType<typeof makeStore>;
let lastVisit: ReturnType<typeof vi.fn<(user: string) => Promise<number | null>>>;
let clock: number;
/** The inventory: `c001` to `c003`. */
let knows: ReturnType<typeof vi.fn<Inventory['knows']>>;
let worker: Parameters<typeof createApi>[0]['worker'];

beforeEach(() => {
  store = makeStore();
  lastVisit = vi.fn(async () => null);
  clock = NOW;
  worker = null;
  knows = vi.fn(async () => (host) => ['c001', 'c002', 'c003'].includes(host));
});

type Asked = { query?: string; body?: unknown; ifNoneMatch?: string; who?: Caller };

const match = (method: string, path: string) =>
  createApi({
    store,
    inventory: { knows },
    lastVisit,
    status: { version: '0.5.0', schema: 2, engine: 'sqlite' },
    worker,
    gapsSince: async () => [],
    workerRow: async () => ({ holder: null, heartbeatAt: null }),
    now: () => clock,
  }).match(method, `/api/v1${path}`);

/** `call('POST /notes', { body })`: what the route answers. `body` may be the BadBody to meet. */
async function call(route: string, asked: Asked = {}): Promise<ApiAnswer> {
  const [method = '', path = ''] = route.split(' ');
  const found = match(method, path);
  if (found === null || 'allow' in found) throw new Error(`${route} is no route`);
  return found.run({
    who: asked.who ?? JDOE,
    query: asked.query ?? '',
    ifNoneMatch: asked.ifNoneMatch,
    body: async () => {
      if (asked.body instanceof Error) throw asked.body;
      return asked.body;
    },
  });
}

const NOTE = { hosts: 'c[001-002]', text: 'Fan noisy' };
const LOGBOOK = { text: 'PSU swapped', part: 'PSU', serial: null, ticket: null };
const ACTION = { hosts: 'c[001-002]', action: 'Power reset', text: 'Hung' };
const TAKE = { hosts: 'c[001-002]', take_over: false };
const THREAD = { hosts: 'c[001-002]', since: AT };
const FIRST_SEEN = { at: AT, keys: ['c001|down'] };

const REMOVAL = { reason: ' It held a key ' };
const PLAN = {
  kind: 'update',
  hosts: 'c[001-002]',
  reason: ' PDU swap ',
  drain_at: '2026-12-24T10:30:12.345Z',
  starts_at: '2026-12-24T11:30:12.345Z',
  ends_at: '2026-12-24T12:30:12.345Z',
  assignee: 'akim',
};

const invalid = (error: string) => ({ status: 400, body: { error } });

describe('the routes', () => {
  it.each([
    ['GET /me', null],
    ['GET /status', null],
    ['GET /board', null],
    ['HEAD /board', null],
    ['GET /hosts/c001', null],
    ['GET /journal', 'operator'],
    ['HEAD /journal', 'operator'],
    ['POST /journal/search', 'operator'],
    ['POST /thread/search', 'operator'],
    ['POST /records/search', 'operator'],
    ['POST /notes', 'operator'],
    ['POST /hosts/c001/logbook', 'operator'],
    ['POST /journal', 'operator'],
    ['PUT /claims', 'operator'],
    ['POST /claims/release', 'operator'],
    ['PUT /me/last-visit', null],
    ['PUT /first-seen', 'operator'],
    ['POST /entries/n-412/redact', 'admin'],
    ['POST /plans', 'operator'],
    ['POST /plans/p-3/cancel', 'operator'],
    ['POST /plans/p-3/end', 'operator'],
    ['POST /plans/p-3/start', 'operator'],
  ])('%s asks for the level %s', (route, level) => {
    const [method = '', path = ''] = route.split(' ');
    expect(match(method, path)).toMatchObject({ level });
  });

  it('says of the searches alone that they read, for a POST is a write', () => {
    expect(match('POST', '/journal/search')).toMatchObject({ reads: true });
    expect(match('POST', '/thread/search')).toMatchObject({ reads: true });
    expect(match('POST', '/records/search')).toMatchObject({ reads: true });
    const writes = ['/journal', '/notes', '/claims/release', '/hosts/c001/logbook', '/plans'];
    for (const path of [...writes, '/plans/p-3/start']) {
      expect(match('POST', path)).not.toMatchObject({ reads: true });
    }
  });

  it.each([
    ['POST /me', 'GET, HEAD'],
    ['DELETE /board', 'GET, HEAD'],
    ['PUT /hosts/c001', 'GET, HEAD'],
    ['PUT /journal', 'GET, HEAD, POST'],
    ['GET /journal/search', 'POST'],
    ['GET /thread/search', 'POST'],
    ['GET /records/search', 'POST'],
    ['GET /notes', 'POST'],
    ['HEAD /claims', 'PUT'],
    ['GET /hosts/c001/logbook', 'POST'],
    ['GET /entries/n-412/redact', 'POST'],
    // The board has the plans.
    ['GET /plans', 'POST'],
    ['GET /plans/p-3/cancel', 'POST'],
  ])('%s is allowed as %s only', (route, allow) => {
    const [method = '', path = ''] = route.split(' ');
    expect(match(method, path)).toEqual({ allow });
  });

  it.each([
    '',
    '/',
    '/nope',
    '/me/',
    '/hosts',
    '/hosts/',
    '/hosts/c001/',
    // Decision 10: the calls on a node set do the same.
    '/hosts/c001/notes',
    '/hosts/c001/claim',
    '/hosts/c001/logbook/1',
    '/entries',
    '/entries/n-412',
    '/entries/n-412/',
    '/entries/n-412/logbook',
    '/entries/a%2Fb/redact',
    '/hosts/c001/redact',
    // The pages ask for a thread by POST, and no script did.
    '/thread',
    '/plans/',
    '/plans/p-3',
    '/plans/p-3/',
    '/plans/p-3/redact',
    '/plans/p-3/start/now',
    '/plans/a%2Fb/start',
    '/hosts/c001/start',
    '/silence-links',
    '/hosts/a%2Fb',
    '/hosts/%2F/logbook',
    '/hosts/c%00',
    '/hosts/%',
    '/hosts/%ff',
    '/hosts/<host>/x',
  ])('there is none at "%s"', (path) => {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) expect(match(method, path)).toBeNull();
  });
});

describe('the reads', () => {
  it('/me says who is logged in, and their last visit', async () => {
    expect(await call('GET /me')).toEqual({
      status: 200,
      body: { user: 'jdoe', role: 'operator', last_visit: null },
    });
    lastVisit.mockResolvedValue(NOW);
    expect((await call('GET /me')).body).toMatchObject({ last_visit: AT });
    lastVisit.mockRejectedValue(new Outage('gone'));
    expect(await call('GET /me')).toEqual({
      status: 200,
      body: { user: 'jdoe', role: 'operator' },
    });
  });

  it('/status says what runs', async () => {
    const body = { version: '0.5.0', schema: 2, engine: 'sqlite', worker: null };
    expect(await call('GET /status')).toEqual({ status: 200, body });
  });

  it('/hosts/<host> gives the record of the name, decoded once', async () => {
    expect(await call('GET /hosts/c%2525')).toMatchObject({ status: 200, body: { host: 'c%25' } });
    expect(store.host.mock.calls).toEqual([[JDOE, 'c%25']]);
    store.host.mockRejectedValue(new StoreError('unknown', 'c9 is not in the inventory'));
    expect(await call('GET /hosts/c9')).toEqual({
      status: 404,
      body: { error: 'c9 is not in the inventory' },
    });
  });

  const NOTHING = { q: '', chip: '', hosts: '', by: '', plan: '', since: '' };
  it.each<[string, Asked]>([
    ['GET /journal', {}],
    ['GET /journal', { query: 'q=&chip=&hosts=&by=&plan=&since=&offset=&limit=' }],
    ['POST /journal/search', { body: {} }],
    ['POST /journal/search', { body: NOTHING }],
    [
      'POST /journal/search',
      {
        body: {
          q: null,
          chip: null,
          hosts: null,
          by: null,
          plan: null,
          since: null,
          offset: null,
          limit: null,
        },
      },
    ],
  ])('%s %j filters nothing', async (route, asked) => {
    const body = { entries: [], total: 0, authors: [] };
    expect(await call(route, asked)).toEqual({ status: 200, body });
    const all = {
      text: '',
      chip: null,
      hosts: [],
      by: null,
      plan: null,
      since: 0,
      offset: 0,
      limit: 50,
    };
    expect(store.journal.mock.calls).toEqual([[JDOE, all]]);
  });

  it.each<[string, Asked]>([
    [
      'GET /journal',
      {
        query:
          'q=fan+noisy%26&chip=notes&hosts=c[001-002]&by=akim&plan=p-3' +
          `&since=${AT}&offset=25&limit=200&other=1`,
      },
    ],
    [
      'POST /journal/search',
      {
        body: {
          q: 'fan noisy&',
          chip: 'notes',
          hosts: 'c[001-002]',
          by: 'akim',
          plan: 'p-3',
          since: AT,
          offset: 25,
          limit: 200,
          other: 1,
        },
      },
    ],
  ])('%s reads each filter', async (route, asked) => {
    await call(route, asked);
    expect(store.journal.mock.calls[0]![1]).toEqual({
      text: 'fan noisy&',
      chip: 'notes',
      hosts: ['c001', 'c002'],
      by: 'akim',
      plan: 'p-3',
      since: NOW,
      offset: 25,
      limit: 200,
    });
  });

  it.each([
    ['chip=nope', 'The chip is one of notes, maintenances, logbook, actions.'],
    ['limit=0', '"limit" is a whole number from 1 to 200.'],
    ['limit=201', '"limit" is a whole number from 1 to 200.'],
    ['limit=1.5', '"limit" is a whole number from 1 to 200.'],
    ['limit=ten', '"limit" is a whole number from 1 to 200.'],
    ['offset=-1', '"offset" is a whole number, 0 or more.'],
    ['offset=99999999999999999999', '"offset" is a whole number, 0 or more.'],
    ['hosts=c[1', '"[" not closed in "c[1"'],
  ])('/journal refuses %s', async (query, error) => {
    expect(await call('GET /journal', { query })).toEqual(invalid(error));
    expect(store.journal).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, string]>([
    ['chip', 'nope', 'The chip is one of notes, maintenances, logbook, actions.'],
    ['limit', 0, '"limit" is a whole number from 1 to 200.'],
    ['limit', 201, '"limit" is a whole number from 1 to 200.'],
    ['limit', 1.5, '"limit" is a whole number from 1 to 200.'],
    ['offset', -1, '"offset" is a whole number, 0 or more.'],
    ['offset', 1e20, '"offset" is a whole number, 0 or more.'],
    ['hosts', 'c[1', '"[" not closed in "c[1"'],
    ['q', 3, '"q" must be a string or null.'],
    ['chip', ['notes'], '"chip" must be a string or null.'],
    ['hosts', ['c001'], '"hosts" must be a string or null.'],
    ['by', false, '"by" must be a string or null.'],
    ['plan', {}, '"plan" must be a string or null.'],
    ['since', NOW, '"since" must be a string or null.'],
    ['offset', '25', '"offset" must be a number or null.'],
    ['limit', '', '"limit" must be a number or null.'],
  ])('/journal/search refuses "%s" as %j', async (field, value, error) => {
    expect(await call('POST /journal/search', { body: { [field]: value } })).toEqual(
      invalid(error)
    );
    expect(store.journal).not.toHaveBeenCalled();
  });

  it('/thread/search gives the thread of its nodes since its start', async () => {
    const answer = await call('POST /thread/search', { body: { ...THREAD, other: 1 } });
    expect(answer).toEqual({ status: 200, body: { entries: [], more: false } });
    expect(store.thread.mock.calls).toEqual([[JDOE, ['c001', 'c002'], NOW]]);
  });

  it('/thread/search takes an empty set, which is no node', async () => {
    for (const hosts of ['', ' ']) {
      const { status } = await call('POST /thread/search', { body: { ...THREAD, hosts } });
      expect(status).toBe(200);
    }
    expect(store.thread.mock.calls.map(([, hosts]) => hosts)).toEqual([[], []]);
  });

  // PostgreSQL takes no null character: the read would be a 500.
  it('/thread/search refuses a node with a null character', async () => {
    expect(await call('POST /thread/search', { body: { ...THREAD, hosts: 'c\0' } })).toEqual(
      invalid('A node name cannot hold a control character.')
    );
  });
});

describe('the records search', () => {
  it('/records/search gives the newest record of its nodes', async () => {
    const answer = await call('POST /records/search', { body: { hosts: 'c[001-002]', other: 1 } });
    expect(answer).toEqual({ status: 200, body: { records: [] } });
    expect(store.records.mock.calls).toEqual([[JDOE, ['c001', 'c002']]]);
  });

  it('/records/search takes an empty set, which is no node', async () => {
    for (const hosts of ['', ' ']) {
      expect((await call('POST /records/search', { body: { hosts } })).status).toBe(200);
    }
    expect(store.records.mock.calls.map(([, hosts]) => hosts)).toEqual([[], []]);
  });

  it('/records/search refuses a node with a null character', async () => {
    expect(await call('POST /records/search', { body: { hosts: 'c\0' } })).toEqual(
      invalid('A node name cannot hold a control character.')
    );
  });
});

describe('a time', () => {
  it.each([
    '',
    '1766000000000',
    '2026-12-24',
    '2026-12-24T09:30:12',
    '2026-13-24T09:30:12Z',
    'yesterday',
    '2026-12-24T09:30:12 01:00',
    // Days that do not exist, which Date.parse reads as days of the next month.
    '2026-02-30T00:00:00Z',
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00+01:00',
    '2026-04-31T09:30:12.345Z',
    '2026-01-00T00:00:00Z',
  ])('is refused as %s', async (since) => {
    const refused = (name: string) =>
      invalid(`"${name}" is not a time in ISO 8601, as 2026-12-24T09:30:00Z.`);
    expect(await call('POST /thread/search', { body: { ...THREAD, since } })).toEqual(
      refused('since')
    );
    // The filters of the journal may be empty.
    if (since !== '') {
      const query = `since=${encodeURIComponent(since)}`;
      expect(await call('GET /journal', { query })).toEqual(refused('since'));
      expect(await call('POST /journal/search', { body: { since } })).toEqual(refused('since'));
    }
    expect(await call('GET /board', { query: `today=${encodeURIComponent(since)}` })).toEqual(
      refused('today')
    );
    expect(await call('PUT /first-seen', { body: { ...FIRST_SEEN, at: since } })).toEqual(
      refused('at')
    );
    expect(await call('POST /journal', { body: { ...ACTION, out_since: since } })).toEqual(
      refused('out_since')
    );
  });

  it('is never a number', async () => {
    expect(await call('PUT /first-seen', { body: { ...FIRST_SEEN, at: NOW + 0.5 } })).toEqual(
      invalid('"at" must be a string.')
    );
    expect(await call('POST /journal', { body: { ...ACTION, out_since: NOW + 0.5 } })).toEqual(
      invalid('"out_since" must be a string or null.')
    );
  });

  it.each([
    '2028-02-29T00:00:00Z',
    '2000-02-29T23:30:00-01:00',
    '2026-01-01T00:30:00+01:00',
    '2026-12-31T23:59:59.999Z',
  ])('is taken as %s, on a day that exists', async (since) => {
    await call('POST /thread/search', { body: { ...THREAD, since } });
    expect(store.thread.mock.calls[0]![2]).toBe(Date.parse(since));
  });

  it('may have a zone, and digits beyond the millisecond', async () => {
    const since = '2026-12-24T10:30:12.345678+01:00';
    await call('POST /thread/search', { body: { ...THREAD, since } });
    expect(store.thread.mock.calls[0]![2]).toBe(NOW);
  });
});

describe('the writes', () => {
  it('POST /notes', async () => {
    const answer = await call('POST /notes', { body: { ...NOTE, author: 'root', other: 1 } });
    expect(answer).toEqual({
      status: 201,
      body: {
        id: 'n-412',
        hosts: 'c[001-002]',
        text: 'Fan noisy',
        redacted: null,
        author: 'jdoe',
        created_at: AT,
      },
      audit: {
        action: 'note.add',
        hosts: 'c[001-002]',
        result: 'ok',
        message: 'n-412, 9 characters',
      },
    });
    expect(store.addNote.mock.calls).toEqual([[JDOE, ['c001', 'c002'], 'Fan noisy']]);
  });

  it('counts the characters as the checks do, and says one', async () => {
    store.addNote.mockResolvedValue(entry({ text: '🔥' }));
    expect((await call('POST /notes', { body: NOTE })).audit?.message).toBe('n-412, 1 character');
  });

  it('POST /hosts/<host>/logbook', async () => {
    const answer = await call('POST /hosts/c%30%301/logbook', { body: { ...LOGBOOK, id: 'l-1' } });
    expect(answer).toEqual({
      status: 201,
      body: {
        id: 'l-3',
        text: 'PSU swapped',
        redacted: null,
        part: 'PSU',
        serial: null,
        ticket: null,
        author: 'jdoe',
        created_at: AT,
      },
      audit: {
        action: 'logbook.add',
        hosts: 'c001',
        result: 'ok',
        message: 'l-3, 11 characters',
      },
    });
    expect(store.addLogbookEntry.mock.calls).toEqual([[JDOE, 'c001', LOGBOOK]]);
    await call('POST /hosts/c001/logbook', { body: { text: 'PSU swapped' } });
    expect(store.addLogbookEntry.mock.calls[1]![2]).toEqual({ ...LOGBOOK, part: null });
  });

  it('POST /journal', async () => {
    const answer = await call('POST /journal', { body: { ...ACTION, batches: 2 } });
    expect(answer).toEqual({
      status: 201,
      body: {
        id: 'j-9',
        kind: 'action',
        hosts: 'c[001-002]',
        action: 'Power reset',
        text: 'Hung',
        redacted: null,
        part: null,
        serial: null,
        ticket: null,
        plan: null,
        batches: 2,
        author: 'jdoe',
        created_at: AT,
      },
      audit: {
        action: 'journal.add',
        hosts: 'c[001-002]',
        result: 'ok',
        message: 'j-9, 4 characters',
      },
    });
  });

  it('POST /journal hands over the fields of an action, and no other', async () => {
    const more = { kind: 'note', plan: 'p-1', part: 'DIMM', by: 'root', at: 1, id: 'j-1' };
    await call('POST /journal', { body: { ...ACTION, ...more } });
    await call('POST /journal', { body: { ...ACTION, out_since: AT, batches: 2, ...more } });
    await call('POST /journal', { body: { ...ACTION, out_since: null, batches: null } });
    const record = { hosts: ['c001', 'c002'], action: 'Power reset', text: 'Hung' };
    expect(store.recordAction.mock.calls.map(([, sent]) => sent)).toStrictEqual([
      record,
      { ...record, outSince: NOW, batches: 2 },
      { ...record, outSince: null },
    ]);
  });

  it('an empty set is no node: the store says whether it needs one', async () => {
    store.recordAction.mockResolvedValue(entry({ id: 'j-9', kind: 'action', hosts: [] }));
    const none = async (route: string, body: object, hosts = '') =>
      call(route, { body: { ...body, hosts } });
    const recorded = await none('POST /journal', ACTION);
    expect(recorded).toMatchObject({ status: 201, body: { hosts: '' }, audit: { hosts: '' } });
    expect(store.recordAction.mock.calls[0]![1].hosts).toEqual([]);

    store.addNote.mockRejectedValue(new StoreError('invalid', 'A note needs a node.'));
    expect(await none('POST /notes', NOTE, ' ')).toEqual(invalid('A note needs a node.'));
    expect(store.addNote.mock.calls[0]![1]).toEqual([]);
    store.release.mockRejectedValue(new StoreError('invalid', 'A release needs a node.'));
    expect(await none('POST /claims/release', {})).toEqual(invalid('A release needs a node.'));
    expect(store.release.mock.calls[0]![1]).toEqual([]);
    store.claim.mockResolvedValue(null);
    expect(await none('PUT /claims', TAKE)).toEqual({ status: 200, body: null });
    expect(store.claim.mock.calls[0]![1]).toEqual([]);
  });

  it('POST /entries/<id>/redact', async () => {
    const answer = await call('POST /entries/n-412/redact', { body: { ...REMOVAL, by: 'root' } });
    const redacted = { by: 'alice', at: AT, reason: 'It held a key' };
    const audit = {
      action: 'entry.redact',
      hosts: 'c[001-002]',
      result: 'ok',
      message: 'n-412, 13 characters',
    };
    expect(answer).toEqual({
      status: 200,
      body: {
        id: 'n-412',
        hosts: 'c[001-002]',
        text: null,
        redacted,
        author: 'jdoe',
        created_at: AT,
      },
      audit,
      after: expect.any(Function),
    });
    expect(store.removeText.mock.calls).toEqual([[JDOE, 'n-412', REMOVAL.reason]]);

    const removed = { by: 'alice', at: NOW, reason: 'It held a key' };
    store.removeText.mockResolvedValue(
      entry({ id: 'l-3', kind: 'logbook', hosts: ['c001'], text: '', part: 'BMC', removed })
    );
    expect(await call('POST /entries/l-3/redact', { body: REMOVAL })).toEqual({
      status: 200,
      body: {
        id: 'l-3',
        text: null,
        redacted,
        part: 'BMC',
        serial: null,
        ticket: null,
        author: 'jdoe',
        created_at: AT,
      },
      audit: { ...audit, hosts: 'c001', message: 'l-3, 13 characters' },
      after: expect.any(Function),
    });
    // Its bytes are for whoever prints the line.
    expect(store.forgetRemoved).not.toHaveBeenCalled();
  });

  it('PUT /claims', async () => {
    const answer = await call('PUT /claims', { body: TAKE });
    expect(answer).toEqual({
      status: 200,
      body: { id: 'c-5', hosts: 'c[001-002]', user: 'jdoe', since: AT },
      audit: { action: 'claim.take', hosts: 'c[001-002]', result: 'ok', message: 'c-5' },
    });
    const over = await call('PUT /claims', { body: { ...TAKE, take_over: true } });
    expect(over.audit?.action).toBe('claim.take-over');
    expect(store.claim.mock.calls.map(([, , takeOver]) => takeOver)).toEqual([false, true]);
  });

  it('PUT /claims with nothing left to take answers null, and writes no line', async () => {
    store.claim.mockResolvedValue(null);
    expect(await call('PUT /claims', { body: TAKE })).toEqual({ status: 200, body: null });
  });

  it('POST /claims/release', async () => {
    expect(await call('POST /claims/release', { body: { hosts: 'c[001-009]' } })).toEqual({
      status: 204,
      // What was let go of, not what was asked.
      audit: { action: 'claim.release', hosts: 'c[001-002]', result: 'ok', message: '' },
    });
  });

  it('PUT /me/last-visit reads no body', async () => {
    const body = new Error('the body was read');
    expect(await call('PUT /me/last-visit', { body })).toEqual({
      status: 200,
      body: { last_visit: AT },
      audit: { action: 'visit.mark', hosts: '', result: 'ok', message: '' },
    });
    expect(store.markRead.mock.calls).toEqual([[JDOE]]);
  });

  it('PUT /first-seen, with no line', async () => {
    const body = { ...FIRST_SEEN, ended: [{ key: 'c002|down', at: AT }], held_only: true };
    expect(await call('PUT /first-seen', { body })).toEqual({ status: 204 });
    // A page opened before an upgrade sends neither.
    expect(await call('PUT /first-seen', { body: FIRST_SEEN })).toEqual({ status: 204 });
    expect(store.reportFirstSeen.mock.calls).toEqual([
      [JDOE, NOW, ['c001|down'], [{ key: 'c002|down', at: NOW }], true],
      [JDOE, NOW, ['c001|down'], [], false],
    ]);
    const wrong = await call('PUT /first-seen', { body: { ...body, held_only: 'yes' } });
    expect(wrong).toEqual(invalid('"held_only" must be true or false.'));
  });
});

describe('the plans', () => {
  const WIRE = {
    id: 'p-3',
    kind: 'update',
    hosts: 'c[001-002]',
    reason: 'PDU swap',
    drain_at: PLAN.drain_at,
    starts_at: PLAN.starts_at,
    ends_at: PLAN.ends_at,
    assignee: 'akim',
    author: 'jdoe',
    created_at: AT,
    state: 'scheduled',
    held: null,
    drained: null,
    maintained: null,
    failed: null,
  };
  const line = { hosts: 'c[001-002]', result: 'ok' };

  it('POST /plans', async () => {
    expect(await call('POST /plans', { body: { ...PLAN, by: 'root', id: 'p-1' } })).toEqual({
      status: 201,
      body: WIRE,
      audit: { ...line, action: 'plan.add', message: 'p-3, 8 characters' },
    });
    const input = {
      kind: 'update',
      hosts: ['c001', 'c002'],
      reason: ' PDU swap ',
      drainAt: NOW + HOUR,
      startsAt: NOW + 2 * HOUR,
      endsAt: NOW + 3 * HOUR,
      assignee: 'akim',
    };
    expect(store.plan.mock.calls).toStrictEqual([[JDOE, input]]);
  });

  it('refuses a time that is none', async () => {
    for (const name of ['drain_at', 'starts_at', 'ends_at']) {
      expect(await call('POST /plans', { body: { ...PLAN, [name]: 'NaN' } })).toEqual(
        invalid(`"${name}" is not a time in ISO 8601, as 2026-12-24T09:30:00Z.`)
      );
    }
    expect(store.plan).not.toHaveBeenCalled();
  });

  it('POST /plans/<id>/cancel and /end, whose line counts the reason as it is kept', async () => {
    const body = { reason: ' Postponed ' };
    expect(await call('POST /plans/p-3/cancel', { body })).toEqual({
      status: 200,
      body: { ...WIRE, state: 'cancelled' },
      audit: { ...line, action: 'plan.cancel', message: 'p-3, 9 characters' },
    });
    expect(store.cancelPlan.mock.calls).toEqual([[JDOE, 'p-3', ' Postponed ']]);
    expect(await call('POST /plans/p-3/end', { body })).toEqual({
      status: 200,
      body: { ...WIRE, state: 'running' },
      audit: { ...line, action: 'plan.end', message: 'p-3, 9 characters' },
    });
    expect(store.endPlan.mock.calls).toEqual([[JDOE, 'p-3', ' Postponed ']]);
  });

  it('POST /plans/<id>/start reads no body', async () => {
    expect(await call('POST /plans/p-3/start', { body: new Error('the body was read') })).toEqual({
      status: 200,
      body: { ...WIRE, drain_at: AT, starts_at: AT },
      audit: { ...line, action: 'plan.start', message: 'p-3' },
    });
    expect(store.startPlan.mock.calls).toEqual([[JDOE, 'p-3']]);
  });

  describe('wake the worker', () => {
    let wake: ReturnType<typeof vi.fn<() => void>>;
    beforeEach(() => {
      wake = vi.fn();
      worker = { state: () => ({ leader: true, lastTick: null, fault: null }), wake };
    });
    const reason = { reason: 'Postponed' };

    it.each<[string, keyof ServerStore, StorePlan, unknown]>([
      ['POST /plans', 'plan', plan({ drainAt: NOW }), PLAN],
      [
        'POST /plans/p-3/cancel',
        'cancelPlan',
        plan({ state: 'cancelled', returning: true }),
        reason,
      ],
      ['POST /plans/p-3/end', 'endPlan', plan({ state: 'running', returning: true }), reason],
      ['POST /plans/p-3/start', 'startPlan', plan({ drainRan: true, startsAt: NOW }), undefined],
    ])(
      '%s, once its line is printed, when a step is due',
      async (route, operation, given, body) => {
        store[operation].mockResolvedValue(given as never);
        const { after } = await call(route, { body });
        expect(wake).not.toHaveBeenCalled();
        await after?.();
        expect(wake).toHaveBeenCalledTimes(1);
      }
    );

    it('not when nothing is due yet', async () => {
      expect(await call('POST /plans', { body: PLAN })).not.toHaveProperty('after');
      // Its drain never ran: nothing is to be brought back.
      const cancelled = await call('POST /plans/p-3/cancel', { body: reason });
      expect(cancelled).not.toHaveProperty('after');
    });
  });
});

describe('a body', () => {
  it.each([null, [], [NOTE], 'x', 3, true])('is no object: %j', async (body) => {
    expect(await call('POST /notes', { body })).toEqual(invalid('The body must be a JSON object.'));
  });

  it('that cannot be read is told as it is, and closes the connection when it is too long', async () => {
    expect(await call('POST /notes', { body: new BadBody(400, 'no') })).toEqual(invalid('no'));
    expect(await call('POST /notes', { body: new BadBody(413, 'long') })).toEqual({
      status: 413,
      body: { error: 'long' },
      headers: { Connection: 'close' },
    });
  });

  it.each<[string, object, string, unknown, string]>([
    ['POST /notes', NOTE, 'hosts', 3, 'a string'],
    ['POST /notes', NOTE, 'text', null, 'a string'],
    ['POST /hosts/c001/logbook', LOGBOOK, 'text', ['x'], 'a string'],
    ['POST /journal', ACTION, 'hosts', ['c001'], 'a string'],
    ['POST /journal', ACTION, 'action', {}, 'a string'],
    ['POST /journal', ACTION, 'text', false, 'a string'],
    ['PUT /claims', TAKE, 'hosts', null, 'a string'],
    ['PUT /claims', TAKE, 'take_over', 'yes', 'true or false'],
    ['POST /claims/release', { hosts: 'c001' }, 'hosts', 1, 'a string'],
    ['POST /thread/search', THREAD, 'hosts', null, 'a string'],
    ['POST /thread/search', THREAD, 'since', NOW, 'a string'],
    ['POST /records/search', { hosts: 'c001' }, 'hosts', ['c001'], 'a string'],
    ['POST /entries/n-412/redact', REMOVAL, 'reason', null, 'a string'],
    ['POST /plans', PLAN, 'kind', 'reboot', 'maintenance, drain or update'],
    ['POST /plans', PLAN, 'hosts', ['c001'], 'a string'],
    ['POST /plans', PLAN, 'reason', null, 'a string'],
    ['POST /plans', PLAN, 'drain_at', NOW, 'a string'],
    ['POST /plans', PLAN, 'starts_at', null, 'a string'],
    ['POST /plans', PLAN, 'ends_at', null, 'a string'],
    ['POST /plans', PLAN, 'assignee', 3, 'a string'],
    ['POST /plans/p-3/cancel', { reason: 'Postponed' }, 'reason', null, 'a string'],
    ['POST /plans/p-3/end', { reason: 'Done early' }, 'reason', 3, 'a string'],
    ['PUT /first-seen', FIRST_SEEN, 'at', null, 'a string'],
    ['PUT /first-seen', FIRST_SEEN, 'keys', 'c001', 'a list of strings'],
  ])('%s %j names %s when it is missing or %j', async (route, whole, field, wrong, kind) => {
    const rest = Object.fromEntries(Object.entries(whole).filter(([name]) => name !== field));
    expect(await call(route, { body: rest })).toEqual(invalid(`"${field}" is missing.`));
    expect(await call(route, { body: { ...rest, [field]: wrong } })).toEqual(
      invalid(`"${field}" must be ${kind}.`)
    );
  });

  it.each<[string, object, string, string]>([
    ['POST /hosts/c001/logbook', LOGBOOK, 'part', 'a string or null'],
    ['POST /hosts/c001/logbook', LOGBOOK, 'serial', 'a string or null'],
    ['POST /hosts/c001/logbook', LOGBOOK, 'ticket', 'a string or null'],
    ['POST /journal', ACTION, 'batches', 'a number or null'],
  ])('%s %j names %s when it is mistyped', async (route, whole, field, kind) => {
    expect(await call(route, { body: { ...whole, [field]: {} } })).toEqual(
      invalid(`"${field}" must be ${kind}.`)
    );
  });

  it.each<[string, object]>([
    ['POST /notes', NOTE],
    ['POST /journal', ACTION],
    ['PUT /claims', TAKE],
    ['POST /claims/release', {}],
    ['POST /journal/search', {}],
    ['POST /thread/search', THREAD],
    ['POST /records/search', {}],
    ['POST /plans', PLAN],
  ])('%s takes a node set that can be read, and no more', async (route, whole) => {
    const refused = async (hosts: string) => call(route, { body: { ...whole, hosts } });
    expect(await refused('c[1-9999999]')).toEqual(
      invalid('The range 1-9999999 has more than 30000 hosts')
    );
    expect(await refused('c[1')).toEqual(invalid('"[" not closed in "c[1"'));
    // As long as a body may be: told in a sentence, not in a page.
    const long = 1_048_000;
    const tooLong = invalid('The node set has names that are too long');
    expect(await refused('c'.repeat(long))).toEqual(tooLong);
    const tooMany = invalid('An element of a node set has at most 16 brackets');
    expect(await refused(`c${'[1]'.repeat(long / 3)}`)).toEqual(tooMany);
    expect(await refused('['.repeat(long))).toEqual(tooMany);
    // Within every limit of `expand`, which needs seconds and 900 MB for it.
    const heavy = Array<string>(132)
      .fill(`c[1-75]${'[1]'.repeat(2640)}`)
      .join(',');
    expect(await refused(heavy)).toEqual(tooMany);
    expect(await refused('c,'.repeat(long / 2))).toEqual(
      invalid('The node set has more than 30000 hosts')
    );
    for (const hosts of [','.repeat(long), `c[1-${'9'.repeat(long)}]`]) {
      const { status, body } = await refused(hosts);
      expect(status).toBe(400);
      expect((body as { error: string }).error).toMatch(/^[^]{4096}…$/);
    }
  });

  // Every other node of a cluster: nothing folds, and the set is longer than an address may hold.
  it('takes a node set of more than 2048 characters, a query does not', async () => {
    const nodes = Array.from({ length: 1000 }, (_, index) => `c${1000 + 2 * index}`);
    const hosts = fold(nodes);
    expect(hosts.length).toBeGreaterThan(2048);
    await call('POST /journal', { body: { ...ACTION, hosts } });
    expect(store.recordAction.mock.calls[0]![1].hosts).toEqual(nodes);
    expect((await call('POST /journal/search', { body: { hosts } })).status).toBe(200);
    expect(store.journal.mock.calls[0]![1].hosts).toEqual(nodes);
    expect((await call('POST /thread/search', { body: { ...THREAD, hosts } })).status).toBe(200);
    expect(store.thread.mock.calls[0]![1]).toEqual(nodes);
    expect((await call('POST /records/search', { body: { hosts } })).status).toBe(200);
    expect(store.records.mock.calls[0]![1]).toEqual(nodes);

    const inAddress = (length: number) =>
      call('GET /journal', { query: `hosts=${'c001'.padEnd(length)}` });
    expect((await inAddress(2048)).status).toBe(200);
    expect(await inAddress(2049)).toEqual(invalid('A node set is at most 2048 characters'));
  });

  it('counts the brackets of each element of a body', async () => {
    const sent = (hosts: string) => call('POST /journal', { body: { ...ACTION, hosts } });
    // A comma inside brackets ends no element.
    const full = `c[1,3]${'[1]'.repeat(15)}`;
    expect((await sent(`${full},${full},d[1-2]`)).status).toBe(201);
    expect(store.recordAction.mock.calls[0]![1].hosts).toHaveLength(6);
    expect(await sent(`d1,${full}[1]`)).toEqual(
      invalid('An element of a node set has at most 16 brackets')
    );
  });

  // Each element is within the limits of `expand`, and the names of all of them are 40 MB.
  it('bounds the names of a body in all', async () => {
    const sent = (hosts: string) => call('POST /journal', { body: { ...ACTION, hosts } });
    const names = (count: number) =>
      Array.from({ length: count }, (_, at) => `${at}a[1-43]${'y'.repeat(4000)}`).join(',');
    expect((await sent(names(5))).status).toBe(201);
    expect(await sent(names(220))).toEqual(
      invalid('The names of a node set are at most 1000000 characters in all')
    );
  });

  it('has 5000 first-seen keys at most, of 1000 characters and 2000 bytes', async () => {
    const report = (keys: unknown[]) => call('PUT /first-seen', { body: { at: AT, keys } });
    const keys = Array.from({ length: 5000 }, (_, index) => `c${index}|down`);
    expect((await report(keys)).status).toBe(204);
    expect(await report([...keys, 'c|down'])).toEqual(
      invalid('A report has at most 5000 keys: this one has 5001.')
    );
    const tooLong = invalid('A key is at most 1000 characters and 2000 bytes in UTF-8.');
    expect((await report(['x'.repeat(1000), 'é'.repeat(1000)])).status).toBe(204);
    expect(await report(['x'.repeat(1001)])).toEqual(tooLong);
    expect(await report(['ok', '漢'.repeat(1000)])).toEqual(tooLong);
    expect(await report(['ok', 3])).toEqual(invalid('"keys" must be a list of strings.'));
    expect(store.reportFirstSeen).toHaveBeenCalledTimes(2);
  });

  it('has as many keys that ended at most, each with its time', async () => {
    const report = (ended: unknown) =>
      call('PUT /first-seen', { body: { at: AT, keys: [], ended } });
    const keys = Array.from({ length: 5001 }, (_, index) => ({ key: `c${index}|down`, at: AT }));
    expect((await report(keys.slice(1))).status).toBe(204);
    expect(await report(keys)).toEqual(
      invalid('A report has at most 5000 keys: this one has 5001.')
    );
    expect(await report([{ key: 'x'.repeat(1001), at: AT }])).toEqual(
      invalid('A key is at most 1000 characters and 2000 bytes in UTF-8.')
    );
    for (const wrong of [
      'c001|down',
      ['c001|down'],
      [null],
      [{ key: 'k' }],
      [{ key: 3, at: AT }],
    ]) {
      expect(await report(wrong)).toEqual(
        invalid('"ended" must be a list of {"key", "at"}, two strings.')
      );
    }
    expect(await report([{ key: 'k', at: 'yesterday' }])).toMatchObject({ status: 400 });
    expect(store.reportFirstSeen).toHaveBeenCalledTimes(1);
  });
});

describe('a refusal of the store', () => {
  const WRITES: [string, keyof ServerStore, unknown, string, string][] = [
    ['POST /notes', 'addNote', NOTE, 'note.add', 'c[001-002]'],
    ['POST /hosts/c001/logbook', 'addLogbookEntry', LOGBOOK, 'logbook.add', 'c001'],
    ['POST /journal', 'recordAction', ACTION, 'journal.add', 'c[001-002]'],
    ['PUT /claims', 'claim', { ...TAKE, take_over: true }, 'claim.take-over', 'c[001-002]'],
    ['POST /claims/release', 'release', { hosts: 'c002,c001' }, 'claim.release', 'c[001-002]'],
    ['PUT /me/last-visit', 'markRead', undefined, 'visit.mark', ''],
    ['POST /plans', 'plan', PLAN, 'plan.add', 'c[001-002]'],
  ];
  const DOWN = "BBUI's database does not answer. Try again later.";
  const UNSURE = 'The database did not confirm the write. Check before you try again.';

  it.each(WRITES)('%s has a status, and no line', async (route, operation, body) => {
    for (const [kind, status] of [
      ['invalid', 400],
      ['forbidden', 403],
      ['unknown', 404],
      ['conflict', 409],
    ] as const) {
      store[operation].mockRejectedValue(new StoreError(kind, 'no'));
      expect(await call(route, { body })).toEqual({ status, body: { error: 'no' } });
    }
    store[operation].mockRejectedValue(new NoInventory());
    expect(await call(route, { body })).toEqual({
      status: 503,
      body: { error: "BBUI cannot read the cluster's host list. Try again later." },
    });
  });

  it.each(WRITES)(
    '%s that the database lost has a line',
    async (route, op, body, action, hosts) => {
      store[op].mockRejectedValue(new Outage('connect ECONNREFUSED 10.0.0.1'));
      expect(await call(route, { body })).toEqual({
        status: 503,
        body: { error: DOWN },
        audit: { action, hosts, result: 'failed', message: 'the database does not answer' },
      });
      store[op].mockRejectedValue(new CommitUnknown('timeout'));
      expect(await call(route, { body })).toEqual({
        status: 503,
        body: { error: UNSURE, unconfirmed: true },
        audit: {
          action,
          hosts,
          result: 'failed',
          message: 'not confirmed, it may have been saved',
        },
      });
    }
  );

  describe('lost by the database, the line names the hosts of the inventory alone', () => {
    const lost: [string, () => Error, string][] = [
      ['an outage', () => new Outage('gone'), 'the database does not answer'],
      ['a doubt', () => new CommitUnknown('gone'), 'not confirmed, it may have been saved'],
    ];

    it.each(lost)('%s: not what was typed in place of them', async (_name, error, reason) => {
      store.addNote.mockRejectedValue(error());
      const hosts = 'my secret remark, password=hunter2';
      expect((await call('POST /notes', { body: { ...NOTE, hosts } })).audit).toEqual({
        action: 'note.add',
        hosts: '',
        result: 'failed',
        message: `${reason}, 2 names not in the inventory`,
      });
      expect(knows.mock.calls).toEqual([
        [['mysecretremark', 'password=hunter2'], JDOE.authorization],
      ]);
    });

    it.each(lost)('%s: the known ones, and how many others', async (_name, error, reason) => {
      store.claim.mockRejectedValue(error());
      const body = { ...TAKE, hosts: 'c002,hunter2,c001,hunter2' };
      expect((await call('PUT /claims', { body })).audit).toMatchObject({
        hosts: 'c[001-002]',
        message: `${reason}, 1 name not in the inventory`,
      });
    });

    it.each(lost)("%s: the logbook's host too", async (_name, error, reason) => {
      store.addLogbookEntry.mockRejectedValue(error());
      const { audit } = await call('POST /hosts/hunter2/logbook', { body: LOGBOOK });
      expect(audit).toMatchObject({
        hosts: '',
        message: `${reason}, 1 name not in the inventory`,
      });
    });

    it('none without a list', async () => {
      store.addNote.mockRejectedValue(new Outage('gone'));
      knows.mockRejectedValue(new NoInventory());
      expect(await call('POST /notes', { body: NOTE })).toMatchObject({
        status: 503,
        body: { error: DOWN },
        audit: { hosts: '', message: 'the database does not answer, 2 names not checked' },
      });
    });

    it('long names do not push the result out of the line', async () => {
      store.addNote.mockRejectedValue(new Outage('gone'));
      const hosts = `c001,x[1-90]${'y'.repeat(1000)}`;
      const { audit } = await call('POST /notes', { body: { ...NOTE, hosts } });
      expect(auditLine({ ...audit!, user: 'jdoe', pack: 'bbui', job: 'a1' })).toBe(
        'AUDIT user="jdoe" pack="bbui" action="note.add" hosts="c001" result="failed" job="a1" message="the database does not answer, 90 names not in the inventory"'
      );
    });

    it('a visit asks for no host', async () => {
      store.markRead.mockRejectedValue(new Outage('gone'));
      await call('PUT /me/last-visit');
      expect(knows).not.toHaveBeenCalled();
    });
  });

  describe('a removal', () => {
    const PATH = 'POST /entries/n-412/redact';

    it('has a status, and no line', async () => {
      for (const [kind, status] of [
        ['invalid', 400],
        ['forbidden', 403],
        ['unknown', 404],
        ['conflict', 409],
      ] as const) {
        store.removeText.mockRejectedValue(new StoreError(kind, 'no'));
        expect(await call(PATH, { body: REMOVAL })).toEqual({ status, body: { error: 'no' } });
      }
    });

    it.each([
      [new Outage('gone'), 'the database does not answer'],
      [new CommitUnknown('gone'), 'not confirmed, it may have been saved'],
    ])(
      'lost by the database, the line has the id, no node and no reason: %s',
      async (error, reason) => {
        store.removeText.mockRejectedValue(error);
        expect(await call(PATH, { body: REMOVAL })).toMatchObject({
          status: 503,
          audit: {
            action: 'entry.redact',
            hosts: '',
            result: 'failed',
            message: `n-412, ${reason}`,
          },
        });
        // What is no id is not written there.
        const typed = await call('POST /entries/hunter2/redact', { body: REMOVAL });
        expect(typed.audit?.message).toBe(reason);
        expect(knows).not.toHaveBeenCalled();
      }
    );
  });

  describe.each([
    ['cancel', 'cancelPlan', 'plan.cancel'],
    ['end', 'endPlan', 'plan.end'],
    ['start', 'startPlan', 'plan.start'],
  ] as const)('the %s of a plan', (verb, operation, action) => {
    const body = { reason: 'hunter2' };

    it('has a status, and no line', async () => {
      for (const [error, status] of [
        [new StoreError('unknown', 'no'), 404],
        [new StoreError('conflict', 'no'), 409],
      ] as const) {
        store[operation].mockRejectedValue(error);
        const answer = await call(`POST /plans/p-3/${verb}`, { body });
        expect(answer).toEqual({ status, body: { error: 'no' } });
      }
    });

    it('lost by the database, has a line with the id, no node and no reason', async () => {
      store[operation].mockRejectedValue(new Outage('gone'));
      const lost = async (id: string) => (await call(`POST /plans/${id}/${verb}`, { body })).audit;
      const line = { action, hosts: '', result: 'failed' };
      const message = 'the database does not answer';
      expect(await lost('p-3')).toEqual({ ...line, message: `p-3, ${message}` });
      // What is no id is not written there.
      expect(await lost('hunter2')).toEqual({ ...line, message });
      expect(knows).not.toHaveBeenCalled();
    });
  });

  it('a site that runs no plan says so', async () => {
    store.plan.mockRejectedValue(new NoWorker());
    store.startPlan.mockRejectedValue(new NoWorker());
    const error = 'BBUI runs no plan here: its service account is not set.';
    for (const route of ['POST /plans', 'POST /plans/p-3/start']) {
      expect(await call(route, { body: PLAN })).toEqual({ status: 503, body: { error } });
    }
  });

  it('a first-seen report that the database lost has none', async () => {
    store.reportFirstSeen.mockRejectedValue(new Outage('gone'));
    expect(await call('PUT /first-seen', { body: FIRST_SEEN })).toEqual({
      status: 503,
      body: { error: DOWN },
    });
    store.reportFirstSeen.mockRejectedValue(new CommitUnknown('timeout'));
    expect((await call('PUT /first-seen', { body: FIRST_SEEN })).body).toEqual({
      error: UNSURE,
      unconfirmed: true,
    });
  });

  it.each<[string, keyof ServerStore, Asked]>([
    ['GET /board', 'board', { query: `today=${TODAY}` }],
    ['GET /hosts/c001', 'host', {}],
    ['GET /journal', 'journal', {}],
    ['POST /journal/search', 'journal', { body: {} }],
    ['POST /thread/search', 'thread', { body: THREAD }],
    ['POST /records/search', 'records', { body: { hosts: 'c001' } }],
  ])('%s is a 503 without the database, and has no line', async (route, operation, asked) => {
    store[operation].mockRejectedValue(new Outage('gone'));
    expect(await call(route, asked)).toEqual({ status: 503, body: { error: DOWN } });
  });

  it('any other error is a bug: it goes through', async () => {
    const bug = new TypeError('no');
    store.addNote.mockRejectedValue(bug);
    await expect(call('POST /notes', { body: NOTE })).rejects.toBe(bug);
  });
});

describe('GET /board', () => {
  const query = `today=${TODAY}`;
  const TAG = `"7-${TODAY}-jdoe-operator-${MINUTE}"`;
  const ask = (ifNoneMatch?: string, more: Asked = {}) =>
    call('GET /board', { query, ifNoneMatch, ...more });

  it('needs midnight in the zone of the user', async () => {
    expect(await call('GET /board')).toEqual(invalid('"today" is missing.'));
  });

  it('gives the board and its tag', async () => {
    expect(await ask()).toEqual({ status: 200, body: { revision: 7 }, headers: { ETag: TAG } });
    expect(store.board.mock.calls).toEqual([[JDOE, Date.parse(TODAY)]]);
  });

  it('encodes the user in the tag', async () => {
    const who = { ...JDOE, user: 'é",x' };
    const tag = `"7-${TODAY}-%C3%A9%22%2Cx-operator-${MINUTE}"`;
    expect((await ask(undefined, { who })).headers).toEqual({ ETag: tag });
    expect((await ask(tag, { who })).status).toBe(304);
  });

  it.each([
    ['the same tag', TAG],
    ['its weak form', `W/${TAG}`],
    ['a list', `"other", ${TAG}`],
    ['the form Apache gives once it compressed the board', TAG.replace(/"$/, '-gzip"')],
    ['all at once', `"other" ,W/${TAG.replace(/"$/, '-gzip"')}`],
  ])('is a 304 for %s, and reads the revision only', async (_name, ifNoneMatch) => {
    expect(await ask(ifNoneMatch)).toEqual({ status: 304, headers: { ETag: TAG } });
    expect(store.revision).toHaveBeenCalledTimes(1);
    expect(store.board).not.toHaveBeenCalled();
  });

  it('is a 200 for another user, role, day, minute or revision', async () => {
    expect((await ask(TAG, { who: { ...JDOE, user: 'alice' } })).status).toBe(200);
    expect((await ask(TAG, { who: { ...JDOE, role: 'admin' } })).status).toBe(200);
    expect((await ask(TAG, { query: 'today=2026-12-23T00:00:00Z' })).status).toBe(200);
    clock += 60_000;
    expect((await ask(TAG)).status).toBe(200);
    clock = NOW;
    store.revision.mockResolvedValue(8);
    expect((await ask(TAG)).status).toBe(200);
  });

  it('names what the board holds: its own revision, the minute it was asked at', async () => {
    store.board.mockImplementation(async () => {
      clock += 60_000;
      return board(9);
    });
    expect((await ask('"old"')).headers).toEqual({
      ETag: `"9-${TODAY}-jdoe-operator-${MINUTE}"`,
    });
  });
});
