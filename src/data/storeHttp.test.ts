import { describe, expect, it } from 'vitest';
import { StoreError, Unconfirmed } from '../store/errors';
import type { JournalQuery } from './model';
import type { PlanInput } from './plans';
import { BadAnswer, createStoreHttp, type Send, type StoreHttp } from './storeHttp';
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

/** A store whose answer has this status, and is cut before its end. */
const cutWhileRead = (status: number, error: Error) =>
  createStoreHttp(async () => ({ status, etag: null, text: () => Promise.reject(error) }));

const bodyOf = (sent: Sent | undefined) => JSON.parse(sent?.body ?? 'null') as unknown;
const paramsOf = (sent: Sent | undefined) =>
  Object.fromEntries(new URLSearchParams(sent?.path.split('?')[1]));

const TODAY = Date.UTC(2026, 11, 24);
const TOMORROW = TODAY + 86_400_000;
const JSON_TYPE = { 'Content-Type': 'application/json' };

const board = (revision: number) => ({ revision }) as BbuiBoard;
const created = { status: 201, body: { id: 'n-1' } };
const PLAN: PlanInput = {
  kind: 'drain',
  hosts: ['c002', 'c001'],
  reason: 'PDU swap',
  drainAt: TODAY,
  startsAt: TODAY + 60_000,
  endsAt: TOMORROW,
  assignee: 'akim',
};
const SWAP = { text: 'GPU 2 swapped', part: null, serial: null, ticket: null };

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

  it('keeps its last board and its tag when a read is given up', async () => {
    const given = new AbortController();
    const headers: Record<string, string>[] = [];
    const store = createStoreHttp(async (_, init) => {
      headers.push(init.headers);
      init.signal?.throwIfAborted();
      const first = headers.length === 1;
      return {
        status: init.signal || first ? 200 : 304,
        etag: first ? '"1"' : '"2"',
        text: async () => {
          // Given up once its headers are there.
          if (init.signal) given.abort();
          init.signal?.throwIfAborted();
          return JSON.stringify(board(first ? 1 : 2));
        },
      };
    });
    const first = await store.board(TODAY);
    // The first while its answer is read, the second before it is sent.
    for (let read = 0; read < 2; read += 1) {
      expect(await failureOf(() => store.board(TODAY, given.signal))).toMatchObject({
        name: 'AbortError',
      });
    }
    expect(await store.board(TODAY)).toBe(first);
    expect(headers[3]).toEqual({ 'If-None-Match': '"1"' });
  });

  it('rejects a 304 it asked no tag for', async () => {
    const { store } = over({ status: 304 });
    await expect(store.board(TODAY)).rejects.toThrow('BBUI answered 304');
  });
});

/** What a call throws or rejects with, null when it succeeds. */
const failureOf = (call: () => unknown) =>
  Promise.resolve()
    .then(call)
    .then(
      () => null,
      (error: unknown) => error
    );

const READS: [string, (store: StoreHttp, signal?: AbortSignal) => unknown][] = [
  ['host', (store, signal) => store.host('c001', signal)],
  ['board', (store, signal) => store.board(TODAY, signal)],
  ['journal', (store, signal) => store.journal(query({}), signal)],
  ['thread', (store, signal) => store.thread(['c001'], TODAY, signal)],
  ['records', (store, signal) => store.records(['c001'], signal)],
];

const WRITES: [string, (store: StoreHttp) => unknown][] = [
  ['addNote', (store) => store.addNote(['c001'], 'Fan')],
  ['addLogbookEntry', (store) => store.addLogbookEntry('c001', SWAP)],
  ['recordAction', (store) => store.recordAction({ hosts: [], action: 'Drain', text: '' })],
  ['claim', (store) => store.claim(['c001'], false)],
  ['release', (store) => store.release(['c001'])],
  ['markRead', (store) => store.markRead()],
  ['reportFirstSeen', (store) => store.reportFirstSeen(TODAY, ['k'])],
  ['removeText', (store) => store.removeText('n-1', 'A password')],
  ['plan', (store) => store.plan(PLAN)],
  ['cancelPlan', (store) => store.cancelPlan('p-1', 'Postponed')],
  ['endPlan', (store) => store.endPlan('p-1', 'Done early')],
  ['startPlan', (store) => store.startPlan('p-1')],
];

const REFUSALS = [
  [400, 'invalid'],
  [403, 'forbidden'],
  [404, 'unknown'],
  [409, 'conflict'],
] as const;

describe.each(READS)('%s, a read that fails', (_, read) => {
  const failure = (answer: Answer) => failureOf(() => read(over(answer).store));

  it.each(REFUSALS)('%i is a refusal of the store: %s', async (status, kind) => {
    const error = await failure({ status, body: { error: 'No.' } });
    expect(error).toBeInstanceOf(StoreError);
    expect(error).toMatchObject({ kind, message: 'No.' });
  });

  it.each<[string, Answer, string]>([
    ['another status', { status: 503, body: { error: 'Later.' } }, 'Later.'],
    [
      'a fault of BBUI',
      { status: 500, body: { error: 'BBUI had an internal error' } },
      'BBUI had an internal error',
    ],
    ['a login page', { status: 401, text: 'Authentication required\n' }, 'BBUI answered 401'],
    ["a proxy's 404", { status: 404, text: '<html>' }, 'BBUI answered 404'],
    ['no sentence', { status: 403, body: null }, 'BBUI answered 403'],
    ['a success that is not JSON', { status: 200, text: '<html>' }, 'BBUI answered 200'],
  ])('%s is a plain error', async (_name, answer, message) => {
    const error = await failure(answer);
    expect(error).toBeInstanceOf(BadAnswer);
    const sentence = message.startsWith('BBUI answered') ? null : message;
    expect(error).toMatchObject({ name: 'Error', message, status: answer.status, sentence });
  });

  it('gives the cause when the request or its answer is cut', async () => {
    const cut = new Error('cut');
    const noAnswer = createStoreHttp(() => Promise.reject(cut));
    expect(await failureOf(() => read(noAnswer))).toBe(cut);
    for (const status of [200, 500]) {
      expect(await failureOf(() => read(cutWhileRead(status, cut)))).toBe(cut);
    }
  });

  it('hands over its signal, and no key without one', async () => {
    const { store, sent } = over({ status: 200, body: {} }, { status: 200, body: {} });
    const { signal } = new AbortController();
    await read(store, signal);
    await read(store);
    expect(sent[0]?.signal).toBe(signal);
    expect(sent[1]).not.toHaveProperty('signal');
  });
});

describe.each(WRITES)('%s, a write that fails', (_, write) => {
  const failure = (answer: Answer) => failureOf(() => write(over(answer).store));

  it.each(REFUSALS)('%i is a refusal of the store: %s', async (status, kind) => {
    const error = await failure({ status, body: { error: 'No.' } });
    expect(error).toBeInstanceOf(StoreError);
    expect(error).toMatchObject({ kind, message: 'No.' });
  });

  it.each([413, 415, 429, 503])('%i with a sentence is a plain error', async (status) => {
    const error = await failure({ status, body: { error: 'No.', unconfirmed: false } });
    expect(error).toMatchObject({ name: 'Error', message: 'No.' });
  });

  const page = '<html>';
  it.each<[string, Answer, string]>([
    ['a 503 that says so', { status: 503, body: { error: 'Hm.', unconfirmed: true } }, 'Hm.'],
    ['a 400 that says so', { status: 400, body: { error: 'Hm.', unconfirmed: true } }, 'Hm.'],
    [
      'a fault of BBUI',
      { status: 500, body: { error: 'BBUI had an internal error' } },
      'BBUI had an internal error',
    ],
    ['a 500 with a page', { status: 500, text: page }, 'BBUI answered 500'],
    ...[401, 405, 418, 502, 504].map((status): [string, Answer, string] => [
      `a ${status} in JSON`,
      { status, body: { error: 'No.' } },
      'No.',
    ]),
    ...[302, 400, 401, 403, 404, 409, 413, 415, 429, 502, 503, 504].map(
      (status): [string, Answer, string] => [
        `a page in ${status}`,
        { status, text: page },
        `BBUI answered ${status}`,
      ]
    ),
    ['an error that is no text', { status: 403, body: { error: 3 } }, 'BBUI answered 403'],
    ['no sentence', { status: 403, body: null }, 'BBUI answered 403'],
    ['a page in 200', { status: 200, text: page }, 'BBUI answered 200'],
    ['a page in 201', { status: 201, text: page }, 'BBUI answered 201'],
    ['a 202', { status: 202, body: { id: 'n-1', hosts: 'c001' } }, 'BBUI answered 202'],
  ])('%s is not confirmed, and the cause is kept', async (_name, answer, message) => {
    const error = await failure(answer);
    expect(error).toBeInstanceOf(Unconfirmed);
    expect(error).toMatchObject({
      name: 'Unconfirmed',
      message: 'BBUI got no clear answer. It may have been saved: check before you try again.',
      cause: { message },
    });
  });

  it.each([
    new TypeError('fetch failed'),
    new DOMException('Given up.', 'AbortError'),
    new DOMException('Too slow.', 'TimeoutError'),
  ])('no answer is not confirmed: %s', async (cause) => {
    const noAnswer = createStoreHttp(() => Promise.reject(cause));
    const error = await failureOf(() => write(noAnswer));
    expect(error).toBeInstanceOf(Unconfirmed);
    expect((error as Unconfirmed).cause).toBe(cause);
  });

  it('a refused login passes as it is', async () => {
    const refused = Object.assign(new Error('Log in again.'), { name: 'LoginRefused' });
    const loggedOut = createStoreHttp(() => Promise.reject(refused));
    expect(await failureOf(() => write(loggedOut))).toBe(refused);
    expect(await failureOf(() => write(cutWhileRead(403, refused)))).toBe(refused);
  });

  it('an answer cut while it is read is not confirmed, a refusal too', async () => {
    const cut = new Error('cut');
    const error = await failureOf(() => write(cutWhileRead(403, cut)));
    expect(error).toBeInstanceOf(Unconfirmed);
    expect((error as Unconfirmed).cause).toBe(cut);
  });
});

describe('a success that is not the one expected', () => {
  const id = { id: 'n-1' };
  const claim = { hosts: 'c001' };
  const visit = { last_visit: '2026-12-24T00:00:00.000Z' };
  const cases: Record<string, Answer[]> = {
    addNote: [{ status: 200, body: id }, { status: 204 }],
    claim: [
      { status: 201, body: claim },
      { status: 204 },
      ...[{}, [], 'c001', { hosts: null }, { hosts: '' }, { hosts: 'c[1' }].map((body) => ({
        status: 200,
        body,
      })),
    ],
    markRead: [
      { status: 201, body: visit },
      { status: 204 },
      ...[{}, null, { last_visit: null }, { last_visit: 'today' }].map((body) => ({
        status: 200,
        body,
      })),
    ],
    release: [
      { status: 200, text: '' },
      { status: 201, body: id },
    ],
  };
  for (const body of [{}, null, [], 'n-1', { id: 3 }]) cases.addNote!.push({ status: 201, body });
  cases.addLogbookEntry = cases.recordAction = cases.plan = cases.addNote!;
  cases.reportFirstSeen = cases.release!;
  cases.removeText = [
    { status: 201, body: id },
    { status: 204 },
    ...[{}, null, 'n-1', { id: 'n-2' }].map((body) => ({ status: 200, body })),
  ];
  cases.cancelPlan = cases.endPlan = cases.startPlan = cases.removeText;

  it.each(WRITES)('%s is not confirmed', async (name, write) => {
    for (const answer of cases[name]!) {
      const error = await failureOf(() => write(over({ ...answer }).store));
      expect(error, JSON.stringify(answer)).toBeInstanceOf(Unconfirmed);
    }
  });
});

it('a write that cannot be put in JSON was never sent: its own error', async () => {
  const { store, sent } = over(created);
  const loop: Record<string, unknown> = {};
  loop.text = loop;
  const error = await failureOf(() => store.addLogbookEntry('c001', loop as never));
  expect(error).toBeInstanceOf(TypeError);
  expect(sent).toEqual([]);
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

  it('removes a text with its reason in the body, the id in the path', async () => {
    const { store, sent } = over(
      { status: 200, body: { id: 'n-12' } },
      { status: 200, body: { id: 'a/b' } }
    );
    expect(await store.removeText('n-12', 'A password')).toBeUndefined();
    await store.removeText('a/b', '');
    expect(sent[0]).toMatchObject({
      path: 'entries/n-12/redact',
      method: 'POST',
      headers: JSON_TYPE,
    });
    expect(bodyOf(sent[0])).toEqual({ reason: 'A password' });
    expect(sent[1]?.path).toBe('entries/a%2Fb/redact');
  });

  it('plans a maintenance, its nodes folded and its times in ISO 8601', async () => {
    const { store, sent } = over({ status: 201, body: { id: 'p-1' } });
    expect(await store.plan(PLAN)).toBe('p-1');
    expect(sent[0]).toMatchObject({ path: 'plans', method: 'POST', headers: JSON_TYPE });
    expect(bodyOf(sent[0])).toEqual({
      kind: 'drain',
      hosts: 'c[001-002]',
      reason: 'PDU swap',
      drain_at: '2026-12-24T00:00:00.000Z',
      starts_at: '2026-12-24T00:01:00.000Z',
      ends_at: '2026-12-25T00:00:00.000Z',
      assignee: 'akim',
    });
  });

  it('changes a plan by its id in the path: a start has no body', async () => {
    const changed = { status: 200, body: { id: 'p-1' } };
    const { store, sent } = over(changed, changed, changed, { status: 200, body: { id: 'a/b' } });
    expect(await store.cancelPlan('p-1', 'Postponed')).toBeUndefined();
    await store.endPlan('p-1', 'Done early');
    await store.startPlan('p-1');
    await store.startPlan('a/b');
    const post = { method: 'POST', headers: JSON_TYPE };
    expect(sent).toEqual([
      { ...post, path: 'plans/p-1/cancel', body: '{"reason":"Postponed"}' },
      { ...post, path: 'plans/p-1/end', body: '{"reason":"Done early"}' },
      { ...post, path: 'plans/p-1/start' },
      { ...post, path: 'plans/a%2Fb/start' },
    ]);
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
    await store.reportFirstSeen(TODAY, ['k'], [{ key: 'over', at: TODAY }]);
    expect(bodyOf(sent[0])).toMatchObject({ hosts: '', out_since: '2026-12-24T00:00:00.000Z' });
    expect(bodyOf(sent[1])).toEqual({
      at: '2026-12-24T00:00:00.000Z',
      keys: ['k'],
      ended: [{ key: 'over', at: '2026-12-24T00:00:00.000Z' }],
      held_only: false,
    });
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

  // JSON writes them null, which the server reads as its defaults.
  it.each([NaN, Infinity])('sends a page of the journal that is %f as it is', async (n) => {
    const { store, sent } = over({ status: 200, body: {} });
    await store.journal(query({ offset: n, limit: n }));
    expect(bodyOf(sent[0])).toMatchObject({ offset: String(n), limit: String(n) });
  });

  // The server refuses the whole report for one of them.
  it('leaves out the keys the server does not take', async () => {
    const { store, sent } = over({ status: 204 });
    const long = ['x'.repeat(1001), 'é'.repeat(1000) + 'x', '€'.repeat(667)];
    const fit = ['x'.repeat(1000), 'é'.repeat(1000)];
    await store.reportFirstSeen(TODAY, [...long, ...fit]);
    expect(bodyOf(sent[0])).toMatchObject({ keys: fit });
  });

  const reportsOf = (sent: Sent[]) =>
    sent.map((s) => bodyOf(s) as { keys: string[]; ended: { key: string }[] });
  const bytesOf = (sent: Sent[]) => sent.map((s) => new TextEncoder().encode(s.body).length);
  const numbered = (length: number) => Array.from({ length }, (_, index) => `k${index}`);
  const NO_CONTENT = { status: 204 };

  it('sends the keys past 5000 in a second report', async () => {
    const { store, sent } = over(NO_CONTENT, NO_CONTENT);
    const many = numbered(5001);
    await store.reportFirstSeen(TODAY, many, [], true);
    expect(sent.map(bodyOf)).toEqual(
      [many.slice(0, 5000), many.slice(5000)].map((keys) => ({
        at: '2026-12-24T00:00:00.000Z',
        keys,
        ended: [],
        held_only: true,
      }))
    );
  });

  it('sends every key in bodies of less than 1 MiB', async () => {
    const { store, sent } = over(...Array.from({ length: 9 }, () => NO_CONTENT));
    // Two bytes a letter: the limit is in bytes, not in characters.
    const many = numbered(5000).map((key) => key.padEnd(900, 'é'));
    await store.reportFirstSeen(TODAY, many);
    expect(sent).toHaveLength(9);
    expect(reportsOf(sent).flatMap(({ keys }) => keys)).toEqual(many);
    expect(Math.max(...bytesOf(sent))).toBeLessThan(1_048_576);
  });

  it('sends the keys that ended in the room that the others leave, then in more reports', async () => {
    const { store, sent } = over(NO_CONTENT, NO_CONTENT);
    const many = numbered(5000).map((key) => key.padEnd(150, 'x'));
    const over5000 = numbered(5000).map((key) => key.padEnd(150, 'y'));
    const ended = [...over5000, 'x'.repeat(1001)].map((key) => ({ key, at: TODAY }));
    await store.reportFirstSeen(TODAY, many, ended);
    const [first, second] = reportsOf(sent);
    expect([first!.keys, second!.keys]).toEqual([many, []]);
    expect(first!.ended.length).toBeGreaterThan(0);
    expect([...first!.ended, ...second!.ended].map(({ key }) => key)).toEqual(over5000);
    expect(Math.max(...bytesOf(sent))).toBeLessThan(1_048_576);
  });

  // The store compares the two lists of one report, and the key may be in another.
  it('does not say that a key ended when it is shown', async () => {
    const { store, sent } = over(NO_CONTENT, NO_CONTENT);
    const many = numbered(5001);
    await store.reportFirstSeen(TODAY, many, [{ key: 'k0', at: TODAY }]);
    expect(reportsOf(sent).map(({ ended }) => ended)).toEqual([[], []]);
  });

  it('sends a report once the one before is answered, and no more after a failure', async () => {
    const { store, sent } = over(NO_CONTENT, { status: 503, body: { error: 'Database away' } });
    await expect(store.reportFirstSeen(TODAY, numbered(10_001))).rejects.toThrow('Database away');
    expect(sent).toHaveLength(2);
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
