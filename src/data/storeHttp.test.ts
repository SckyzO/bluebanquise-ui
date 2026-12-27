import { describe, expect, it } from 'vitest';
import { StoreError } from '../store/errors';
import type { JournalQuery } from './model';
import { createStoreHttp, type Send } from './storeHttp';
import type { BbuiBoard } from './wire';

type Answer = { status: number; etag?: string; body?: unknown; text?: string };
type Sent = Parameters<Send>[1] & { path: string };

/** A store over a server that gives these answers in turn, and what it was asked. */
function over(...answers: Answer[]) {
  const sent: Sent[] = [];
  const store = createStoreHttp(async (path, init) => {
    sent.push({ path, ...init });
    const answer = answers.shift();
    if (!answer) throw new Error('No answer left.');
    const { status, etag = null, body } = answer;
    const text = answer.text ?? (body === undefined ? '' : JSON.stringify(body));
    return { status, etag, text: async () => text };
  });
  return { store, sent };
}

const bodyOf = (sent: Sent | undefined) => JSON.parse(sent?.body ?? 'null') as unknown;
const paramsOf = (sent: Sent | undefined) =>
  Object.fromEntries(new URLSearchParams(sent?.path.split('?')[1]));

const TODAY = Date.UTC(2026, 11, 24);
const TOMORROW = TODAY + 86_400_000;
const JSON_TYPE = { 'Content-Type': 'application/json' };

const board = (revision: number) => ({ revision }) as BbuiBoard;
const created = { status: 201, body: { id: 'n-1' } };

describe('the board', () => {
  it('sends back the tag it got, and gives its last board on a 304', async () => {
    const { store, sent } = over(
      { status: 200, etag: '"1"', body: board(1) },
      { status: 304, etag: '"1"' }
    );
    const first = await store.board(TODAY);
    expect(await store.board(TODAY)).toBe(first);
    expect(first).toEqual(board(1));
    expect(sent.map((s) => s.headers)).toEqual([{}, { 'If-None-Match': '"1"' }]);
    expect([sent[0]?.method, paramsOf(sent[0])]).toEqual([
      'GET',
      { today: '2026-12-24T00:00:00.000Z' },
    ]);
  });

  it('keeps the newest board and its tag', async () => {
    const { store, sent } = over(
      { status: 200, etag: '"1"', body: board(1) },
      { status: 200, etag: '"2"', body: board(2) },
      { status: 304 }
    );
    await store.board(TODAY);
    await store.board(TODAY);
    expect(await store.board(TODAY)).toEqual(board(2));
    expect(sent[2]?.headers).toEqual({ 'If-None-Match': '"2"' });
  });

  it('sends no tag for another day', async () => {
    const { store, sent } = over(
      { status: 200, etag: '"1"', body: board(1) },
      { status: 200, etag: '"2"', body: board(2) }
    );
    await store.board(TODAY);
    expect(await store.board(TOMORROW)).toEqual(board(2));
    expect(sent[1]?.headers).toEqual({});
  });

  it('keeps no board that came with no tag', async () => {
    const { store, sent } = over(
      { status: 200, etag: '"1"', body: board(1) },
      { status: 200, body: board(2) },
      { status: 200, body: board(3) }
    );
    for (let read = 0; read < 3; read += 1) await store.board(TODAY);
    expect(sent[2]?.headers).toEqual({});
  });

  it('rejects a 304 it asked no tag for', async () => {
    const { store } = over({ status: 304 });
    await expect(store.board(TODAY)).rejects.toThrow('BBUI answered 304');
  });
});

describe('an answer that is no success', () => {
  const failure = (answer: Answer) =>
    Promise.resolve(over(answer).store.addNote(['c001'], 'Fan')).then(
      () => null,
      (error: unknown) => error
    );

  it.each([
    [400, 'invalid'],
    [403, 'forbidden'],
    [404, 'unknown'],
    [409, 'conflict'],
  ])('%i is a refusal of the store: %s', async (status, kind) => {
    const error = await failure({ status, body: { error: 'No.' } });
    expect(error).toBeInstanceOf(StoreError);
    expect(error).toMatchObject({ kind, message: 'No.' });
  });

  it.each<[string, Answer, string]>([
    ['another status', { status: 503, body: { error: 'Later.' } }, 'Later.'],
    ['a body over the limit', { status: 413, body: { error: 'Too long.' } }, 'Too long.'],
    ['a login page', { status: 401, text: 'Authentication required\n' }, 'BBUI answered 401'],
    ["a proxy's 404", { status: 404, text: '<html>' }, 'BBUI answered 404'],
    ['no sentence', { status: 403, body: null }, 'BBUI answered 403'],
    ['a success that is not JSON', { status: 201, text: '<html>' }, 'BBUI answered 201'],
  ])('%s is a plain error', async (_, answer, message) => {
    const error = await failure(answer);
    expect(error).not.toBeInstanceOf(StoreError);
    expect(error).toMatchObject({ message });
  });

  it('gives the cause when the connection is cut while the error is read', async () => {
    const cut = new Error('cut');
    const store = createStoreHttp(async () => ({
      status: 500,
      etag: null,
      text: () => Promise.reject(cut),
    }));
    await expect(store.addNote(['c001'], 'Fan')).rejects.toBe(cut);
  });

  it.each([{}, null, { last_visit: null }, { last_visit: 'today' }])(
    'a visit answered %j is an error',
    async (body) => {
      const { store } = over({ status: 200, body });
      await expect(store.markRead()).rejects.toThrow('BBUI answered 200');
    }
  );

  it('a 200 where nothing was to be answered is an error', async () => {
    const { store } = over({ status: 200, text: '<html>' });
    await expect(store.release(['c001'])).rejects.toThrow('BBUI answered 200');
  });
});

describe('a claim', () => {
  it('on no node takes nothing', async () => {
    const { store, sent } = over({ status: 200, body: null });
    expect(await store.claim([], false)).toEqual([]);
    expect(bodyOf(sent[0])).toEqual({ hosts: '', take_over: false });
  });

  it('answered null took no node', async () => {
    const { store } = over({ status: 200, body: null });
    expect(await store.claim(['c001'], false)).toEqual([]);
  });

  it('gives the nodes taken one by one', async () => {
    const { store, sent } = over({ status: 200, body: { hosts: 'c[001-002]' } });
    expect(await store.claim(['c002', 'c001', 'c003'], true)).toEqual(['c001', 'c002']);
    expect([sent[0]?.method, sent[0]?.path, sent[0]?.headers]).toEqual([
      'PUT',
      'claims',
      JSON_TYPE,
    ]);
    expect(bodyOf(sent[0])).toEqual({ hosts: 'c[001-003]', take_over: true });
  });
});

describe('what is sent', () => {
  const HOSTS = ['c002', 'c001'];
  const SET = 'c[001-002]';

  it('folds the node sets', async () => {
    const { store, sent } = over(
      created,
      created,
      { status: 204 },
      { status: 200, body: {} },
      { status: 200, body: {} }
    );
    await store.addNote(HOSTS, 'Fan');
    await store.recordAction({ hosts: HOSTS, action: 'Resume', text: '' });
    await store.release(HOSTS);
    await store.thread(HOSTS, TODAY);
    await store.journal(query({ hosts: HOSTS }));
    expect(sent.map((s) => (bodyOf(s) as { hosts: string }).hosts)).toEqual(Array(5).fill(SET));
  });

  it('sends a JSON type with every write, a visit too', async () => {
    const { store, sent } = over({ status: 200, body: { last_visit: '2026-12-24T00:00:00.000Z' } });
    expect(await store.markRead()).toBe(TODAY);
    expect(sent[0]).toEqual({ path: 'me/last-visit', method: 'PUT', headers: JSON_TYPE });
  });

  it('writes a host name into a path', async () => {
    const { store, sent } = over({ status: 200, body: {} });
    await store.host('a b?');
    expect(sent[0]?.path).toBe('hosts/a%20b%3F');
  });

  it('searches the journal with the filters that are set, all in the body', async () => {
    const { store, sent } = over({ status: 200, body: {} }, { status: 200, body: {} });
    await store.journal(query({}));
    await store.journal(
      query({ text: 'a&b', chip: 'notes', hosts: HOSTS, by: 'jdoe', plan: 'p-1', offset: 25 })
    );
    expect(sent.map(({ path, method, headers }) => ({ path, method, headers }))).toEqual(
      Array(2).fill({ path: 'journal/search', method: 'POST', headers: JSON_TYPE })
    );
    const all = { since: '2026-12-24T00:00:00.000Z', offset: 0, limit: 25 };
    expect(bodyOf(sent[0])).toEqual(all);
    expect(bodyOf(sent[1])).toEqual({
      ...all,
      q: 'a&b',
      chip: 'notes',
      hosts: SET,
      by: 'jdoe',
      plan: 'p-1',
      offset: 25,
    });
  });

  it('asks for a thread with its nodes and its start in the body', async () => {
    const { store, sent } = over({ status: 200, body: {} }, { status: 200, body: {} });
    await store.thread(HOSTS, TODAY);
    await store.thread([], TODAY);
    const since = '2026-12-24T00:00:00.000Z';
    expect(sent[0]).toMatchObject({ path: 'thread/search', method: 'POST', headers: JSON_TYPE });
    expect(sent.map(bodyOf)).toEqual([
      { hosts: SET, since },
      { hosts: '', since },
    ]);
  });

  it('asks for the records with its nodes in the body', async () => {
    const { store, sent } = over({ status: 200, body: {} }, { status: 200, body: {} });
    await store.records(HOSTS);
    await store.records([]);
    expect(sent[0]).toMatchObject({ path: 'records/search', method: 'POST', headers: JSON_TYPE });
    expect(sent.map(bodyOf)).toEqual([{ hosts: SET }, { hosts: '' }]);
  });

  it('writes the times in ISO 8601', async () => {
    const { store, sent } = over(created, { status: 204 });
    await store.recordAction({ hosts: [], action: 'Silence', text: '', outSince: TODAY });
    await store.reportFirstSeen(TODAY, ['k']);
    expect(bodyOf(sent[0])).toMatchObject({ hosts: '', out_since: '2026-12-24T00:00:00.000Z' });
    expect(bodyOf(sent[1])).toEqual({ at: '2026-12-24T00:00:00.000Z', keys: ['k'] });
  });

  // The server refuses them, after the level: a RangeError here would say neither.
  it.each([NaN, 9e15, Infinity])('sends the time %f as it is', async (at) => {
    const { store, sent } = over(created, { status: 204 });
    await store.recordAction({ hosts: [], action: 'Silence', text: '', outSince: at });
    await store.reportFirstSeen(at, ['k']);
    expect(bodyOf(sent[0])).toMatchObject({ out_since: String(at) });
    expect(bodyOf(sent[1])).toMatchObject({ at: String(at) });
  });

  // JSON writes it null, which says there are no batches.
  it('sends a number of batches that is no number as it is', async () => {
    const { store, sent } = over(created);
    await store.recordAction({ hosts: ['c001'], action: 'Resume', text: '', batches: NaN });
    expect(bodyOf(sent[0])).toMatchObject({ batches: 'NaN' });
  });

  // The server refuses the whole report for one of them.
  it('leaves out the keys the server does not take', async () => {
    const { store, sent } = over({ status: 204 });
    const long = ['x'.repeat(1001), 'é'.repeat(1000) + 'x', '€'.repeat(667)];
    const fit = ['x'.repeat(1000), 'é'.repeat(1000)];
    await store.reportFirstSeen(TODAY, [...long, ...fit]);
    expect(bodyOf(sent[0])).toMatchObject({ keys: fit });
  });

  it('reports 5000 keys at most, in less than 1 MiB', async () => {
    const { store, sent } = over({ status: 204 }, { status: 204 });
    const many = Array.from({ length: 5001 }, (_, index) => `k${index}`);
    await store.reportFirstSeen(TODAY, many);
    await store.reportFirstSeen(
      TODAY,
      many.map((key) => key.padEnd(900, 'x'))
    );
    const keysOf = (at: number) => (bodyOf(sent[at]) as { keys: string[] }).keys;
    expect(keysOf(0)).toEqual(many.slice(0, 5000));
    expect(keysOf(1).length).toBeGreaterThan(1000);
    expect(new TextEncoder().encode(sent[1]?.body).length).toBeLessThan(1_048_576);
  });
});

function query(more: Partial<JournalQuery>): JournalQuery {
  return {
    text: '',
    chip: null,
    hosts: [],
    by: null,
    plan: null,
    since: TODAY,
    offset: 0,
    limit: 25,
    ...more,
  };
}
