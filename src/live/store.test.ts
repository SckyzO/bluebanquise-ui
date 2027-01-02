import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import type { JournalQuery } from '../data/model';
import type { BbuiBoard, BbuiRecords } from '../data/wire';
import { Unconfirmed } from '../store/errors';
import { browserClock } from './clock';
import { READ_TIMEOUT_MS, type Http } from './http';
import { BOARD_PERIOD_MS, createLiveStore, READ_ONLY, REREAD_MS, WRITE_TIMEOUT_MS } from './store';
import { createWrites } from './writes';

const START = Date.parse('2026-12-24T10:00:00Z');
const USER = 'jdoe';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};
const page = '<html>';

const board = (revision: number): BbuiBoard => ({
  revision,
  claims: [],
  plans: [],
  me: { user: USER, last_visit: null },
  last_updates: [],
  back: [],
  since_last_visit: { notes: 0, maintenances: 0 },
  first_seen: {},
});
const JOURNAL = { entries: [], total: 0, authors: [] };
const THREAD = { entries: [], more: false };
const HOST = { host: 'c001', notes: [], claim: null, logbook: [] };
const RECORDS: BbuiRecords = {
  records: [
    {
      id: 'n-1',
      kind: 'note',
      hosts: 'c001',
      text: 'Fan',
      redacted: null,
      author: USER,
      created_at: '2026-12-24T09:00:00Z',
    },
  ],
};
const QUERY: JournalQuery = {
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since: START,
  offset: 0,
  limit: 25,
};

type Init = Parameters<Http['send']>[1];
type Request = {
  path: string;
  init: Init;
  limitMs: number;
  answer(
    status: number,
    body?: unknown,
    etag?: string | null,
    ofBbui?: { said: string | null }
  ): Promise<void>;
  fail(error: Error): Promise<void>;
};

/**
 * A store over a `send` that answers when the test says so, and `log`, what happens in turn. As the
 * real one, a request rejects past its limit, and at once when it is given up, unless `deaf`: its
 * answer had come.
 */
function setup({ deaf = false } = {}) {
  const requests: Request[] = [];
  const log: string[] = [];
  const send = vi.fn((path: string, init: Init, limitMs: number) => {
    const answered = deferred<Awaited<ReturnType<Http['send']>>>();
    const late = new Error(`BBUI took more than ${limitMs / 1000} seconds.`);
    const cancel = browserClock.after(limitMs, () => answered.reject(late));
    const fail = (error: Error) => {
      cancel();
      answered.reject(error);
    };
    if (!deaf) init.signal?.addEventListener('abort', () => fail(init.signal!.reason as Error));
    log.push(path.split('?')[0]!);
    requests.push({
      path,
      init,
      limitMs,
      answer(status, body, etag = null, ofBbui) {
        const text = typeof body === 'string' ? body : JSON.stringify(body ?? null);
        cancel();
        answered.resolve({ status, etag, text: () => Promise.resolve(text), ofBbui });
        return pass(0);
      },
      fail(error) {
        fail(error);
        return pass(0);
      },
    });
    return answered.promise;
  });
  const dependents = vi.fn(() => Promise.resolve());
  const publish = vi.fn(() => void log.push('publish'));
  const changed = vi.fn();
  dependents.mockImplementation(() => {
    log.push('dependents');
    return Promise.resolve();
  });
  const writes = createWrites({ send, clock: browserClock });
  const store = createLiveStore({
    http: { send, writes },
    clock: browserClock,
    now: () => Date.now(),
    changed,
    dependents,
    publish,
  });
  store.setTimeZone('UTC');
  /** The requests to this path, in turn. */
  const to = (path: string) => requests.filter((r) => r.path.split('?')[0] === path);
  const last = (path: string) => to(path).at(-1)!;
  /** A write, whose end goes in the log too. */
  function write<T>(sent: Promise<T>) {
    const ended = vi.fn();
    sent.then(
      () => log.push('saved'),
      () => log.push('failed')
    );
    sent.then(ended, ended);
    return ended;
  }
  return { store, requests, log, to, last, write, dependents, publish, changed, writes };
}

/** The same, with a first board read. */
async function running(options?: { deaf?: boolean }) {
  const all = setup(options);
  all.store.board.start();
  await pass(0);
  await all.last('board').answer(200, board(1), '"1"');
  all.log.length = 0;
  return all;
}

const paramsOf = ({ path }: Request) => Object.fromEntries(new URLSearchParams(path.split('?')[1]));
const never = () => new AbortController().signal;
/** What a call rejects with, or gives. */
const outcome = (call: Promise<unknown>) => call.catch((error: unknown) => error);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the board', () => {
  it('is asked from midnight in the zone, and again with the tag of the last', async () => {
    const { store, to, last, changed } = setup();
    store.setTimeZone('Asia/Tokyo');
    store.board.start();
    await pass(0);
    expect(paramsOf(last('board'))).toEqual({ today: '2026-12-23T15:00:00.000Z' });
    expect(last('board').init.headers).toEqual({});
    expect(last('board').limitMs).toBe(READ_TIMEOUT_MS);
    await last('board').answer(200, board(1), '"1"');
    const { data, at } = store.board.part();
    expect(data).toMatchObject({ revision: 1, me: { user: USER } });
    expect(at).toBe(START);
    await pass(BOARD_PERIOD_MS);
    expect(to('board')).toHaveLength(2);
    expect(last('board').init.headers).toEqual({ 'If-None-Match': '"1"' });
    await last('board').answer(304);
    expect(store.board.part()).toMatchObject({ at: START + BOARD_PERIOD_MS, failure: null });
    expect(store.board.part().data).toBe(data);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('is asked at once for another zone, with no tag', async () => {
    const { store, to, last } = await running();
    store.setTimeZone('UTC');
    expect(to('board')).toHaveLength(1);
    store.setTimeZone('Asia/Tokyo');
    await pass(0);
    expect(to('board')).toHaveLength(2);
    expect(paramsOf(last('board'))).toEqual({ today: '2026-12-23T15:00:00.000Z' });
    expect(last('board').init.headers).toEqual({});
  });

  it('is asked for another day with no tag', async () => {
    vi.setSystemTime('2026-12-24T23:59:55Z');
    const { last } = await running();
    await pass(BOARD_PERIOD_MS);
    expect(paramsOf(last('board'))).toEqual({ today: '2026-12-25T00:00:00.000Z' });
    expect(last('board').init.headers).toEqual({});
  });
});

describe('a failure of the board', () => {
  async function failed(status: number, body: unknown, ofBbui?: { said: string | null }) {
    const { store, last } = setup();
    store.board.start();
    await pass(0);
    await last('board').answer(status, body, null, ofBbui);
    return store.board.part().failure;
  }

  it.each([400, 403, 404, 409, 422])(
    'is one of BBUI, with its sentence, when it refuses with a %i',
    async (status) => {
      expect(await failed(status, { error: 'No.' })).toMatchObject({
        kind: 'unreadable',
        message: 'No.',
      });
    }
  );

  it.each<[string, number, unknown, string, string]>([
    ["a page in place of BBUI's 404", 404, page, 'unreadable', "BBUI's store answered HTTP 404."],
    ["a proxy's 502", 502, page, 'down', "BBUI's store answered HTTP 502."],
    ['a 503 of BBUI', 503, { error: 'Later.' }, 'down', 'Later.'],
    [
      'a 500',
      500,
      { error: 'BBUI had an internal error' },
      'unreadable',
      'BBUI had an internal error',
    ],
    ['a page in 200', 200, page, 'unreadable', "BBUI's store answered something BBUI cannot read."],
  ])('says what %s is', async (_, status, body, kind, message) => {
    expect(await failed(status, body)).toMatchObject({ kind, message });
  });

  it('is of BBUI itself when it gives no good answer, and not when its store says why', async () => {
    const own = { toolSince: null };
    const proxy = await failed(503, page, { said: null });
    expect(proxy).toMatchObject({
      kind: 'down',
      message: "BBUI's store answered HTTP 503.",
      ...own,
    });
    expect(proxy).not.toHaveProperty('bbuiError');
    const portal = await failed(200, page, { said: null });
    expect(portal).toMatchObject({
      kind: 'unreadable',
      message: "BBUI's store answered something BBUI cannot read.",
      ...own,
    });
    const said = 'BBUI had an internal error';
    const fault = await failed(500, { error: said }, { said });
    expect(fault).toMatchObject({
      kind: 'unreadable',
      message: 'BBUI had an internal error',
      bbuiError: true,
      ...own,
    });
    const database = { error: "BBUI's database does not answer. Try again later." };
    expect(await failed(503, database)).not.toHaveProperty('toolSince');
  });

  // Its list of claims missing is told by the failure alone; a fault further in, by the console too.
  it.each<[unknown, number]>([
    [null, 0],
    [{}, 0],
    [[], 0],
    [3, 0],
    [{ ...board(1), claims: [null] }, 1],
    [{ ...board(1), me: undefined }, 1],
  ])(
    'is an answer that is not a board, %j: it stays unreadable on a 304, told %i times in the console',
    async (body, told) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { store, last } = setup();
      store.board.start();
      await pass(0);
      await last('board').answer(200, body, '"1"');
      await pass(BOARD_PERIOD_MS);
      await last('board').answer(304);
      expect(store.board.part()).toMatchObject({
        data: null,
        failure: {
          kind: 'unreadable',
          message: "BBUI's store answered something BBUI cannot read.",
          count: 2,
        },
      });
      expect(error).toHaveBeenCalledTimes(told);
      await pass(BOARD_PERIOD_MS);
      await last('board').answer(200, board(2));
      expect(store.board.part()).toMatchObject({ data: { revision: 2 }, failure: null });
    }
  );

  it('is a silence when no answer comes', async () => {
    const { store, last } = setup();
    store.board.start();
    await pass(0);
    await last('board').fail(new Error('BBUI does not answer.'));
    expect(store.board.part().failure).toMatchObject({
      kind: 'down',
      message: 'BBUI does not answer.',
      toolSince: null,
    });
  });

  it('ends its reads when the login is refused', async () => {
    const { store, to, last } = await running();
    await pass(BOARD_PERIOD_MS);
    await last('board').fail(new LoginRefused('no'));
    await pass(10 * BOARD_PERIOD_MS);
    expect(to('board')).toHaveLength(2);
    expect(store.board.part().failure).toBeNull();
  });
});

/** The writes that make nothing new to give the id of. */
const IN_200 = ['claim', 'markRead', 'removeText'];

describe('a write', () => {
  it('ends after the board that follows it, what depends on it, then the snapshot', async () => {
    const { store, log, last, write, dependents } = await running();
    const settled = deferred<void>();
    dependents.mockImplementation(() => {
      log.push('dependents');
      return settled.promise;
    });
    const added = store.actions.addNote(['c001'], 'Fan', USER);
    write(added);
    expect(last('notes').limitMs).toBe(WRITE_TIMEOUT_MS);
    // The server takes the author from the login.
    expect(JSON.parse(last('notes').init.body!)).toEqual({ hosts: 'c001', text: 'Fan' });
    await last('notes').answer(201, { id: 'n-1' });
    expect(log).toEqual(['notes', 'board']);
    expect(last('board').limitMs).toBe(READ_TIMEOUT_MS);
    await last('board').answer(200, board(2));
    expect(store.board.part().data).toMatchObject({ revision: 2 });
    expect(log).toEqual(['notes', 'board', 'dependents']);
    settled.resolve();
    await pass(0);
    expect(log).toEqual(['notes', 'board', 'dependents', 'publish', 'saved']);
    expect(await added).toBe('n-1');
    // No limit is left behind.
    expect(vi.getTimerCount()).toBe(1);
  });

  it.each<[string, (actions: Actions) => Promise<unknown>, string, unknown, unknown]>([
    [
      'recordAction',
      (a) => a.recordAction({ hosts: ['c001'], action: 'Drain', text: 'Fan' }, USER),
      'journal',
      { id: 'j-1' },
      'j-1',
    ],
    ['claim', (a) => a.claim(['c001'], USER, true), 'claims', { hosts: 'c001' }, ['c001']],
    ['release', (a) => a.release(['c001'], USER), 'claims/release', undefined, undefined],
    [
      'markRead',
      (a) => a.markRead(USER),
      'me/last-visit',
      { last_visit: '2026-12-24T10:00:00Z' },
      START,
    ],
    [
      'addLogbookEntry',
      (a) =>
        a.addLogbookEntry('c001', { text: 'Fan', part: null, serial: null, ticket: null }, USER),
      'hosts/c001/logbook',
      { id: 'l-1' },
      'l-1',
    ],
    [
      'removeText',
      (a) => a.removeText('n-1', 'It held a password', USER),
      'entries/n-1/redact',
      { id: 'n-1' },
      undefined,
    ],
  ])('%s is sent, and shown the same', async (name, call, path, body, given) => {
    const { store, log, last, write, writes } = await running();
    const sent = call(store.actions);
    write(sent);
    const status = name === 'release' ? 204 : IN_200.includes(name) ? 200 : 201;
    await last(path).answer(status, body);
    await last('board').answer(200, board(2));
    expect(log).toEqual([path, 'board', 'dependents', 'publish', 'saved']);
    expect(await sent).toEqual(given);
    if (name === 'claim') {
      expect(JSON.parse(last(path).init.body!)).toEqual({ hosts: 'c001', take_over: true });
    }
    // Log out waits for its answer.
    void call(store.actions);
    expect(writes.end()).not.toBeNull();
  });

  it('leaves its board and its tag to the next read', async () => {
    const { store, last, write } = await running();
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    expect(last('board').init.headers).toEqual({ 'If-None-Match': '"1"' });
    await last('board').answer(200, board(2), '"2"');
    const { data } = store.board.part();
    await pass(BOARD_PERIOD_MS);
    expect(last('board').init.headers).toEqual({ 'If-None-Match': '"2"' });
    await last('board').answer(304);
    expect(store.board.part().data).toBe(data);
  });

  it('is saved when the board after it fails', async () => {
    const { store, log, last, write } = await running();
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    await last('board').answer(500, { error: 'BBUI had an internal error' });
    expect(log.slice(-2)).toEqual(['publish', 'saved']);
    expect(store.board.part()).toMatchObject({
      data: { revision: 1 },
      failure: { kind: 'unreadable' },
    });
  });

  it.each([
    ['rejects', () => Promise.reject(new Error('x'))],
    [
      'throws',
      () => {
        throw new Error('x');
      },
    ],
  ])('is saved when what depends on the board %s, which the console has', async (_, fails) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, log, last, write, dependents } = await running();
    dependents.mockImplementation(fails);
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    await last('board').answer(200, board(2));
    expect(log.slice(-2)).toEqual(['publish', 'saved']);
    expect(error).toHaveBeenCalledWith(new Error('x'));
  });

  it.each<[number, object]>([
    [400, { name: 'StoreError', kind: 'invalid' }],
    [403, { name: 'StoreError', kind: 'forbidden' }],
    [404, { name: 'StoreError', kind: 'unknown' }],
    [429, { name: 'Error' }],
  ])('refused with a %i reads nothing, and says why', async (status, error) => {
    const { store, log, last, write } = await running();
    const sent = store.actions.claim(['c001'], USER, false);
    write(sent);
    await last('claims').answer(status, { error: 'No.' });
    expect(await outcome(sent)).toMatchObject({ ...error, message: 'No.' });
    expect(log).toEqual(['claims', 'failed']);
  });

  it('in conflict shows what is there, then says why: the screen was late', async () => {
    const { store, log, last, write } = await running();
    const sent = store.actions.release(['c001'], USER);
    write(sent);
    await last('claims/release').answer(409, { error: 'c001 is assigned to alice, not to jdoe.' });
    expect(log).toEqual(['claims/release', 'board']);
    await last('board').answer(200, board(2));
    expect(log).toEqual(['claims/release', 'board', 'dependents', 'publish', 'failed']);
    expect(await outcome(sent)).toMatchObject({
      name: 'StoreError',
      kind: 'conflict',
      message: 'c001 is assigned to alice, not to jdoe.',
    });
    expect(store.board.part().data).toMatchObject({ revision: 2 });
  });

  it('in conflict waits 5 s for the board, no more, and asks for it once', async () => {
    const { store, log, last, write } = await running();
    write(store.actions.release(['c001'], USER));
    await last('claims/release').answer(409, { error: 'c001 is assigned to alice, not to jdoe.' });
    await pass(REREAD_MS - 1);
    expect(log).toEqual(['claims/release', 'board']);
    await pass(1);
    expect(log).toEqual(['claims/release', 'board', 'publish', 'failed']);
  });

  it('whose login is refused reads nothing', async () => {
    const { store, log, last, write } = await running();
    const refused = new LoginRefused('no');
    const sent = store.actions.claim(['c001'], USER, false);
    write(sent);
    await last('claims').fail(refused);
    expect(await outcome(sent)).toBe(refused);
    expect(log).toEqual(['claims', 'failed']);
  });

  it.each<[string, string, (actions: Actions) => Promise<unknown>]>([
    ['a claim', 'claims', (a) => a.claim(['c001'], USER, false)],
    ['a note', 'notes', (a) => a.addNote(['c001'], 'Fan', USER)],
  ])('that is not confirmed, %s, shows what is there, then says so', async (_, path, call) => {
    const { store, log, last, write } = await running();
    const sent = call(store.actions);
    write(sent);
    await last(path).fail(new Error('BBUI took more than 20 seconds.'));
    expect(log).toEqual([path, 'board']);
    await last('board').answer(200, board(2));
    expect(log).toEqual([path, 'board', 'dependents', 'publish', 'failed']);
    expect(await outcome(sent)).toBeInstanceOf(Unconfirmed);
    expect(store.board.part().data).toMatchObject({ revision: 2 });
  });

  it('waits 5 s after its answer in all, not after the board', async () => {
    const { store, log, last, write, dependents } = await running();
    dependents.mockImplementation(() => new Promise(() => {}));
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    await pass(3_000);
    await last('board').answer(200, board(2));
    expect(dependents).toHaveBeenCalledTimes(1);
    await pass(REREAD_MS - 3_001);
    expect(log).toEqual(['notes', 'board']);
    await pass(1);
    expect(log).toEqual(['notes', 'board', 'publish', 'saved']);
  });

  it('waits no longer for a slow board, which is kept when it comes', async () => {
    const { store, log, to, last, write, changed } = await running();
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    await pass(REREAD_MS - 1);
    expect(log).toEqual(['notes', 'board']);
    await pass(1);
    expect(log).toEqual(['notes', 'board', 'publish', 'saved']);
    // `changed` tells of it.
    await pass(REREAD_MS);
    changed.mockClear();
    await last('board').answer(200, board(2));
    expect(log).toHaveLength(4);
    expect(store.board.part().data).toMatchObject({ revision: 2 });
    expect(store.board.part().failure).toBeNull();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(to('board')).toHaveLength(2);
  });

  it('ends in a hidden tab, whose reads are stopped', async () => {
    const { store, log, to, last, write } = await running();
    store.board.stop();
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    expect(log).toEqual(['notes', 'dependents', 'publish', 'saved']);
    expect(to('board')).toHaveLength(1);
    // The next read of the tab waits for its turn as before.
    void outcome(store.journal(QUERY, never()));
    store.board.start();
    await pass(0);
    expect(to('board')).toHaveLength(1);
  });

  it('ends when the tab is hidden while its board is read', async () => {
    const { store, log, last, write } = await running();
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    store.board.stop();
    await pass(0);
    expect(log.slice(-2)).toEqual(['publish', 'saved']);
  });

  it('ends though a listener of the snapshot throws', async () => {
    const { store, last, write, publish } = await running();
    const thrown = new Error('A page that crashes');
    publish.mockImplementation(() => {
      throw thrown;
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const ended = write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    await last('board').answer(200, board(2));
    expect(ended).toHaveBeenCalledWith('n-1');
    vi.useRealTimers();
    await vi.waitFor(() => expect(unhandled.mock.calls[0]?.[0]).toBe(thrown));
    process.off('unhandledRejection', unhandled);
  });

  it('goes past a journal that hangs, and so does its board', async () => {
    const { store, log, last, write } = await running();
    void outcome(store.journal(QUERY, never()));
    await pass(BOARD_PERIOD_MS);
    // The regular board waits behind the journal.
    expect(log).toEqual(['journal/search']);
    write(store.actions.claim(['c001'], USER, false));
    await last('claims').answer(200, { hosts: 'c001' });
    await last('board').answer(200, board(2));
    expect(log).toEqual(['journal/search', 'claims', 'board', 'dependents', 'publish', 'saved']);
    expect(store.board.part().data).toMatchObject({ revision: 2 });
  });

  it('has its board past a journal that hangs though the zone changes meanwhile', async () => {
    const { store, log, to, last, write } = await running();
    void outcome(store.journal(QUERY, never()));
    write(store.actions.addNote(['c001'], 'Fan', USER));
    await last('notes').answer(201, { id: 'n-1' });
    store.setTimeZone('Asia/Tokyo');
    await pass(0);
    expect(to('board')).toHaveLength(3);
    expect(paramsOf(last('board'))).toEqual({ today: '2026-12-23T15:00:00.000Z' });
    await last('board').answer(200, board(2));
    expect(log.slice(-3)).toEqual(['dependents', 'publish', 'saved']);
    expect(store.board.part().data).toMatchObject({ revision: 2 });
  });

  it('is not undone by a board that left before it and ends after it', async () => {
    const { store, to, last, write } = await running({ deaf: true });
    await pass(BOARD_PERIOD_MS);
    const old = last('board');
    const ended = write(store.actions.claim(['c001'], USER, false));
    await last('claims').answer(200, { hosts: 'c001' });
    expect(to('board')).toHaveLength(3);
    expect(old.init.signal!.aborted).toBe(true);
    await last('board').answer(200, board(2), '"2"');
    expect(ended).toHaveBeenCalledWith(['c001']);
    await old.answer(200, board(1), '"1"');
    expect(store.board.part().data).toMatchObject({ revision: 2 });
  });

  it('waits, of two at once, for a board that left after its own answer', async () => {
    const { store, to, last, write } = await running();
    const first = write(store.actions.addNote(['c001'], 'Fan', USER));
    const second = write(store.actions.claim(['c001'], USER, false));
    await last('notes').answer(201, { id: 'n-1' });
    expect(to('board')).toHaveLength(2);
    // The board of the first may not have the claim: it is dropped, and both wait for the next.
    await last('claims').answer(200, { hosts: 'c001' });
    expect(to('board')).toHaveLength(3);
    expect(to('board')[1]!.init.signal!.aborted).toBe(true);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    await last('board').answer(200, board(3));
    expect(first).toHaveBeenCalledWith('n-1');
    expect(second).toHaveBeenCalledWith(['c001']);
  });

  it('that ends after the board of another reads its own', async () => {
    const { store, to, last, write } = await running();
    const first = write(store.actions.addNote(['c001'], 'Fan', USER));
    const second = write(store.actions.claim(['c001'], USER, false));
    await last('notes').answer(201, { id: 'n-1' });
    await last('board').answer(200, board(2));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    await last('claims').answer(200, { hosts: 'c001' });
    expect(to('board')).toHaveLength(3);
    expect(second).not.toHaveBeenCalled();
    await last('board').answer(200, board(3));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['answered', 204],
    ['not confirmed', 502],
  ])('of the first-seen times reads no board after it, %s', async (_, status) => {
    const { store, log, last, write, writes } = await running();
    write(store.actions.reportFirstSeen(START, ['c001|k']));
    expect(last('first-seen').limitMs).toBe(WRITE_TIMEOUT_MS);
    // Log out does not wait for it.
    expect(writes.end()).toBeNull();
    await last('first-seen').answer(status);
    expect(log).toEqual(['first-seen', status === 204 ? 'saved' : 'failed']);
  });

  it('never throws in the call', async () => {
    const { store, requests } = setup();
    const { actions } = store;
    const loop: Record<string, unknown> = {};
    loop.text = loop;
    const wrong = [
      () => actions.addNote(null as never, 'Fan', USER),
      () => actions.addLogbookEntry('c001', loop as never, USER),
      () => actions.reportFirstSeen(START, null as never),
    ];
    for (const call of wrong) expect(await outcome(call())).toBeInstanceOf(TypeError);
    expect(requests).toEqual([]);
  });

  it('of the silence links is refused, with nothing sent', async () => {
    const { store, requests } = setup();
    await expect(store.actions.linkSilence('s-1', ['c001'])).rejects.toThrow(READ_ONLY);
    expect(requests).toEqual([]);
  });

  const PLAN = {
    kind: 'maintenance',
    hosts: ['c001'],
    reason: 'Fan',
    drainAt: START,
    startsAt: START,
    endsAt: START + 3_600_000,
    assignee: USER,
  } as const;
  it.each<[string, string, unknown, (actions: Actions) => Promise<unknown>, number, unknown]>([
    [
      'a plan',
      'plans',
      { kind: 'maintenance', hosts: 'c001', reason: 'Fan', assignee: USER },
      (a) => a.plan({ ...PLAN, hosts: ['c001'] }, USER),
      201,
      'p-1',
    ],
    [
      'a cancel',
      'plans/p-1/cancel',
      { reason: 'No' },
      (a) => a.cancelPlan('p-1', 'No', USER),
      200,
      undefined,
    ],
    [
      'an End now',
      'plans/p-1/end',
      { reason: 'No' },
      (a) => a.endPlan('p-1', 'No', USER),
      200,
      undefined,
    ],
    ['a Start now', 'plans/p-1/start', null, (a) => a.startPlan('p-1', USER), 200, undefined],
  ])('of %s ends once the board has it', async (_, path, sent, send, status, given) => {
    const { store, log, last, write } = await running();
    const ended = write(send(store.actions));
    expect(last(path).limitMs).toBe(WRITE_TIMEOUT_MS);
    const body = last(path).init.body;
    if (sent === null) expect(body).toBeUndefined();
    else expect(JSON.parse(body as string)).toMatchObject(sent as object);
    await last(path).answer(status, { id: 'p-1' });
    expect(ended).not.toHaveBeenCalled();
    await last('board').answer(200, board(2));
    expect(ended).toHaveBeenCalledWith(given);
    expect(log).toEqual([path, 'board', 'dependents', 'publish', 'saved']);
  });

  it('of a plan holds Log out until its answer', async () => {
    const { store, last, writes } = await running();
    void outcome(store.actions.startPlan('p-1', USER));
    const left = vi.fn();
    void writes.end()!.then(left);
    await pass(0);
    expect(left).not.toHaveBeenCalled();
    await last('plans/p-1/start').answer(200, { id: 'p-1' });
    expect(left).toHaveBeenCalled();
    expect(writes.allSaved()).toBe(true);
  });

  it("of a plan that BBUI refuses rejects with BBUI's words", async () => {
    const { store, last } = await running();
    const refused = outcome(store.actions.startPlan('p-1', USER));
    const error = 'Plan p-1 is running: only a waiting plan can be started.';
    await last('plans/p-1/start').answer(409, { error });
    // The screens first show what the plan has become.
    await last('board').answer(200, board(2));
    expect(await refused).toMatchObject({ message: error });
  });
});

describe('whether BBUI runs the plans', () => {
  it('is asked of its status, and what is no status is a failure', async () => {
    const { store, last } = setup();
    const asked = store.planRunner(never());
    await pass(0);
    const fault = { fault: 'why', fault_since: new Date(START).toISOString() };
    await last('status').answer(200, { version: '0', worker: { running: true, ...fault } });
    expect(await asked).toEqual({ running: true, fault: { why: 'why', since: START } });
    const wrong = outcome(store.planRunner(never()));
    await pass(0);
    await last('status').answer(200, {});
    expect(await wrong).toMatchObject({ kind: 'unreadable' });
  });
});

type Store = ReturnType<typeof createLiveStore>;
type Actions = Store['actions'];
type ReadCall = (store: Store, signal: AbortSignal, soon?: boolean) => Promise<unknown>;

const READS: [string, string, unknown, ReadCall][] = [
  ['journal', 'journal/search', JOURNAL, (store, signal) => store.journal(QUERY, signal)],
  ['thread', 'thread/search', THREAD, (store, signal) => store.thread(['c001'], START, signal)],
  ['host', 'hosts/c001', HOST, (store, signal, soon) => store.host('c001', signal, soon)],
  [
    'records',
    'records/search',
    RECORDS,
    (store, signal, soon) => store.records(['c001'], signal, soon),
  ],
];

describe('the other reads', () => {
  it.each(READS)('%s is given as it is answered', async (_, path, body, read) => {
    const { store, last } = setup();
    const given = read(store, never());
    await pass(0);
    expect(last(path).limitMs).toBe(READ_TIMEOUT_MS);
    await last(path).answer(200, body);
    expect(await given).toEqual(body);
  });

  it('leave one at a time, the board first among those that wait', async () => {
    const { store, log, last } = await running();
    for (const [, , , read] of READS) void read(store, never());
    await pass(BOARD_PERIOD_MS);
    expect(log).toEqual(['journal/search']);
    await last('journal/search').answer(200, JOURNAL);
    expect(log).toEqual(['journal/search', 'board']);
    await last('board').answer(304);
    await last('thread/search').answer(200, THREAD);
    await last('hosts/c001').answer(200, HOST);
    expect(log.slice(2)).toEqual(['thread/search', 'hosts/c001', 'records/search']);
  });

  it.each(READS.slice(2))(
    '%s after a write does not wait, and may be slow',
    async (_, path, body, read) => {
      const { store, last } = setup();
      void outcome(store.journal(QUERY, never()));
      const soon = read(store, never(), true);
      expect(last(path).limitMs).toBe(READ_TIMEOUT_MS);
      await pass(REREAD_MS + 1_000);
      await last(path).answer(200, body);
      expect(await soon).toEqual(body);
    }
  );

  it('fail together when one finds the store down, but for the board', async () => {
    const { store, to, last } = await running();
    const failed = READS.map(([, , , read]) => outcome(read(store, never())));
    await pass(BOARD_PERIOD_MS);
    await last('journal/search').fail(new Error('BBUI does not answer.'));
    for (const one of failed) {
      expect(await one).toMatchObject({ kind: 'down', message: 'BBUI does not answer.' });
    }
    expect(to('board')).toHaveLength(2);
  });

  it.each(READS)('%s can be given up, waiting or sent', async (_, path, __, read) => {
    const { store, to } = setup();
    const reason = new Error('The page is left');
    const [sent, waiting] = [new AbortController(), new AbortController()];
    const calls = [sent, waiting].map(({ signal }) => outcome(read(store, signal)));
    await pass(0);
    for (const one of [waiting, sent]) one.abort(reason);
    expect(await Promise.all(calls)).toEqual([reason, reason]);
    expect(to(path)).toHaveLength(1);
  });

  describe.each(READS)('%s, when it fails', (_, path, __, read) => {
    async function failed(end: (request: Request) => Promise<void>) {
      const { store, last } = setup();
      const given = outcome(read(store, never()));
      await pass(0);
      await end(last(path));
      return given;
    }

    it.each<[number, unknown, string, string]>([
      [400, { error: 'No.' }, 'rejected', 'No.'],
      [403, { error: 'No.' }, 'refused', 'No.'],
      [404, { error: 'No.' }, 'absent', 'No.'],
      [409, { error: 'No.' }, 'down', 'No.'],
      [422, { error: 'No.' }, 'rejected', 'No.'],
      [429, { error: 'Too many.' }, 'unreadable', 'Too many.'],
      [429, page, 'down', "BBUI's store answered HTTP 429."],
      [500, page, 'unreadable', "BBUI's store answered HTTP 500."],
      [502, page, 'down', "BBUI's store answered HTTP 502."],
      [503, { error: 'Later.' }, 'down', 'Later.'],
      [200, page, 'unreadable', "BBUI's store answered something BBUI cannot read."],
      [200, null, 'unreadable', "BBUI's store answered something BBUI cannot read."],
      [200, {}, 'unreadable', "BBUI's store answered something BBUI cannot read."],
      [204, page, 'unreadable', "BBUI's store answered something BBUI cannot read."],
    ])('%i with %j', async (status, body, kind, message) => {
      const error = await failed((request) => request.answer(status, body));
      expect(error).toMatchObject({ name: 'ReadError', kind, message });
    });

    it('with no answer, and with a login refused, which passes as it is', async () => {
      const silent = await failed((request) => request.fail(new Error('BBUI does not answer.')));
      expect(silent).toMatchObject({
        name: 'ReadError',
        kind: 'down',
        message: 'BBUI does not answer.',
      });
      const refused = new LoginRefused('no');
      expect(await failed((request) => request.fail(refused))).toBe(refused);
    });
  });

  it.each([
    ['journal', { ...JOURNAL, entries: [null] }],
    ['thread', { entries: [null], more: false }],
    ['host', { ...HOST, notes: [null] }],
    ['records', { records: [null] }],
  ])('%s with an entry that is none is unreadable', async (name, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, last } = setup();
    const [, path, , read] = READS.find(([one]) => one === name)!;
    const given = outcome(read(store, never()));
    await pass(0);
    await last(path).answer(200, body);
    expect(await given).toMatchObject({ name: 'ReadError', kind: 'unreadable' });
  });
});
