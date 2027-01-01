import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SECURITY_HEADERS } from '../../server/http/headers';
import { failed, NO_ANSWER, REFUSED, TOO_SLOW } from '../../server/relay/relay';
import { LoginRefused } from '../app/session';
import { createStoreHttp, type Send } from '../data/storeHttp';
import { browserClock } from './clock';
import {
  createHttp,
  HUNG_WAIT_MS,
  LOGIN_FRESH_MS,
  LOGIN_UNKNOWN_MS,
  READ_TIMEOUT_MS,
  REFUSED_WAIT_MS,
  type Http,
  type LoginState,
} from './http';

const ALERTS = '/webui/bbui/relay/prometheus/api/v1/alerts';
const HOSTS = '/webui/cluster/api/hosts';
const DATE = 'Wed, 23 Dec 2026 10:00:00 GMT';
const SEND_LIMIT_MS = 10_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { Date: DATE } });
const isList = (body: unknown): body is string[] => Array.isArray(body);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** An answer that comes after `ms`; like the browser's, it fails as soon as its signal aborts. */
const slow = (ms: number, response: () => Response) => (signal: AbortSignal) =>
  new Promise<Response>((resolve, reject) => {
    const timer = setTimeout(() => resolve(response()), ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    });
  });

/** No answer at all, as while the browser's login window is open. */
const hang = slow(24 * 3_600_000, () => json([]));

/** Headers at once, and a body that never ends. */
const endless = (signal: AbortSignal) =>
  new Response(
    new ReadableStream({
      start(out) {
        signal.addEventListener('abort', () => out.error(signal.reason));
      },
    })
  );

type Answer = (signal: AbortSignal) => Response | Promise<Response>;

function setup(answer: Answer, login: LoginState = 'accepted', basePath = '/webui/bbui/') {
  const signals: AbortSignal[] = [];
  const fetch = vi.fn((_url: string, init: RequestInit) => {
    signals.push(init.signal!);
    return Promise.resolve(answer(init.signal!));
  });
  const heard = vi.fn();
  // As the session: a refusal is its last word.
  let over = false;
  const refuse = vi.fn(() => void (over = true));
  const check = vi.fn(() => {
    if (login === 'refused') over = true;
    return Promise.resolve(login);
  });
  let blocked = false;
  const block = vi.fn(() => void (blocked = true));
  const returns = new Set<() => void>();
  const bbui = {
    answered: vi.fn(),
    failed: vi.fn(),
    onReturn: (listener: () => void) => void returns.add(listener),
    /** BBUI answers again, after an outage. */
    comeBack: () => returns.forEach((listener) => listener()),
  };
  const http = createHttp({
    fetch: fetch as typeof fetch & typeof globalThis.fetch,
    clock: browserClock,
    basePath,
    heard,
    bbui,
    login: { refused: () => over, refuse, blocked: () => (blocked ? {} : null), block, check },
  });
  const read = (
    url: string,
    signal = new AbortController().signal,
    options?: Parameters<Http['json']>[4]
  ) => http.json('Prometheus', url, isList, signal, options);
  const unblock = () => void (blocked = false);
  const send = (path: string, init: Partial<Parameters<Send>[1]> = {}) =>
    http.send(path, { method: 'GET', headers: {}, ...init }, SEND_LIMIT_MS);
  return { http, read, send, fetch, signals, heard, bbui, refuse, check, block, unblock };
}

/** What a read rejects with, or what it gives. */
const outcome = (read: Promise<unknown>) => read.catch((error: unknown) => error);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('an answer', () => {
  it('is its body, once it has passed its check', async () => {
    const { read, fetch } = setup(() => json(['a']));
    await expect(read(ALERTS)).resolves.toEqual(['a']);
    expect(fetch.mock.calls[0]![0]).toBe(ALERTS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [403, 'refused'],
    [404, 'absent'],
    [400, 'rejected'],
    [422, 'rejected'],
    [429, 'down'],
    [500, 'unreadable'],
    [502, 'down'],
    [503, 'down'],
    [504, 'down'],
  ])('of status %i is a failure of kind %s, with the message of its body', async (status, kind) => {
    const { read } = setup(() => json({ error: 'Prometheus does not answer' }, status));
    await expect(read(ALERTS)).rejects.toMatchObject({
      name: 'ReadError',
      kind,
      message: 'Prometheus does not answer',
      waitMs: undefined,
    });
  });

  it.each<[number, object, boolean]>([
    [400, { error: 'parse error' }, true],
    [414, {}, true],
    [422, { status: 'error', errorType: 'execution', error: 'many-to-many matching' }, true],
    [503, { status: 'error', errorType: 'timeout', error: 'query timed out' }, true],
    [503, { error: 'Prometheus is starting' }, false],
    [502, { error: 'Prometheus does not answer' }, false],
    // Of the site, not of the question: a wrong address, a storage that fails, a tool that stops.
    [403, {}, false],
    [404, {}, false],
    [429, {}, false],
    [500, { status: 'error', errorType: 'internal', error: 'opening storage failed' }, false],
    [503, { status: 'error', errorType: 'unavailable', error: 'TSDB not ready' }, false],
    [503, { status: 'error', errorType: 'canceled', error: 'query was canceled' }, false],
  ])(
    'of status %i with %j says whether the tool refused the question: %s',
    async (status, body, answered) => {
      const { read } = setup(() => json(body, status));
      await expect(read(ALERTS)).rejects.toMatchObject({ answered });
    }
  );

  it.each<[string, () => Response]>([
    ['a page', () => new Response('<h1>Bad gateway</h1>', { status: 502 })],
    ['nothing', () => new Response(null, { status: 502 })],
    ['no error', () => json({ status: 'error' }, 502)],
    ['an empty error', () => json({ error: '' }, 502)],
    ['an error that is not a text', () => json({ error: { code: 7 } }, 502)],
    ['a text', () => json('bad matcher', 502)],
    ['null', () => json(null, 502)],
  ])('of status 502 with %s gives its status as the message', async (_, answer) => {
    const { read } = setup(() => {
      const response = answer();
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        response.headers.set(name, value);
      }
      return response;
    });
    await expect(read(ALERTS)).rejects.toMatchObject({
      kind: 'down',
      message: 'Prometheus answered HTTP 502.',
    });
  });

  describe('of status 400 in plain text', () => {
    const plain = (text: string, type = 'text/plain; charset=utf-8') =>
      setup(() => new Response(text, { status: 400, headers: { 'Content-Type': type } }));
    /** The same, asked as Loki is. */
    const readPlain = (text: string, type?: string) =>
      plain(text, type).read(ALERTS, undefined, { plainErrors: true });

    it('gives the status alone, for a source that is not known to write so', async () => {
      await expect(plain('Bad Request').read(ALERTS)).rejects.toMatchObject({
        kind: 'rejected',
        message: 'Prometheus answered HTTP 400.',
      });
    });

    it('gives the status alone of another refusal than a 400', async () => {
      const { read } = setup(() => new Response('too many outstanding requests', { status: 500 }));
      await expect(read(ALERTS, undefined, { plainErrors: true })).rejects.toMatchObject({
        kind: 'unreadable',
        message: 'Prometheus answered HTTP 500.',
      });
    });

    it.each([
      ['its only line', 'parse error at line 1, col 7: unexpected }\n'],
      ['its first line', '\r\nparse error at line 1, col 7: unexpected }\r\nmore\n'],
    ])('gives %s as the message', async (_, text) => {
      await expect(readPlain(text)).rejects.toMatchObject({
        kind: 'rejected',
        message: 'parse error at line 1, col 7: unexpected }',
      });
    });

    it('gives 300 characters at most', async () => {
      await expect(readPlain('x'.repeat(301))).rejects.toMatchObject({
        message: 'x'.repeat(300),
      });
    });

    it.each([
      ['a page', '\n<!DOCTYPE HTML><title>400 Bad Request</title>', undefined],
      ['a page that starts with text', 'Bad Request<br>', 'text/html'],
      ['blank lines', ' \n\n', undefined],
      ['JSON with no error', '"bad matcher"', undefined],
    ])('gives the status alone for %s', async (_, text, type) => {
      await expect(readPlain(text, type)).rejects.toMatchObject({
        kind: 'rejected',
        message: 'Prometheus answered HTTP 400.',
      });
    });
  });

  it.each<[string, () => Response]>([
    ['another shape', () => json({ status: 'success' })],
    ['a page', () => new Response('<!doctype html>')],
    ['nothing', () => new Response(null, { status: 204 })],
  ])('with %s is unreadable', async (_, answer) => {
    const { read } = setup(answer);
    await expect(read(ALERTS)).rejects.toMatchObject({
      kind: 'unreadable',
      message: 'Prometheus answered something BBUI cannot read.',
    });
  });

  it('that never comes, for want of a network, is a failure of kind down', async () => {
    const { read } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(read(ALERTS)).rejects.toMatchObject({
      kind: 'down',
      message: 'BBUI does not answer.',
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a failure', () => {
  const page = () => new Response('<title>503 Service Unavailable</title>', { status: 503 });
  const bbui = (body: string, status: number) =>
    new Response(body, { status, headers: { 'Content-Security-Policy': "default-src 'self'" } });
  const said = (error: string, status: number) => bbui(JSON.stringify({ error }), status);
  const cut = () => Promise.reject(new TypeError('Failed to fetch'));
  /** The headers of BBUI, and a body that the network cuts. */
  const broken = () =>
    new Response(new ReadableStream({ start: (out) => out.error(new TypeError('cut')) }), {
      headers: SECURITY_HEADERS,
    });
  /** What the relay answers when the tool gives nothing it can pass on. */
  const relayed = (...of: Parameters<typeof failed> extends [unknown, ...infer R] ? R : never) => {
    const { status, body } = failed('prometheus', ...of);
    return new Response(String(body), { status, headers: SECURITY_HEADERS });
  };

  it.each<[string, string, Answer, boolean]>([
    ['the tool, stopped', ALERTS, () => relayed(502, NO_ANSWER), false],
    ['the tool, too slow', ALERTS, () => relayed(504, TOO_SLOW), false],
    ['the tool, which refuses the relay', ALERTS, () => relayed(502, REFUSED), false],
    ['the tool, by its own page', ALERTS, () => bbui('<h1>Starting</h1>', 503), false],
    ['BBUI, whose proxy answers', ALERTS, page, true],
    ['BBUI, out of reach', ALERTS, cut, true],
    ['BBUI, which starts', ALERTS, () => bbui('BBUI is starting\n', 503), true],
    [
      'BBUI, which checks no login',
      ALERTS,
      () => said('BBUI cannot check logins at the moment. Try again later.', 503),
      true,
    ],
    ['the pack, whose proxy answers', HOSTS, page, false],
    ['the network, on the way to a pack', HOSTS, cut, true],
  ])('is of %s', async (_, url, answer, ofBbui) => {
    expect(await outcome(setup(answer).read(url))).toMatchObject({ kind: 'down', ofBbui });
  });

  it.each<[string, Answer, string]>([
    [
      'the tool, whose own words say it',
      () => relayed(502, NO_ANSWER),
      'Prometheus does not answer',
    ],
    [
      'the tool, by a page of its own',
      () => bbui('<h1>Starting</h1>', 503),
      'Prometheus answered HTTP 503.',
    ],
    ['the tool, whose body breaks off', broken, 'Prometheus does not answer.'],
    ['BBUI, out of reach', cut, 'BBUI does not answer.'],
    ['BBUI, whose proxy answers', page, 'BBUI does not answer.'],
  ])('names what is silent: %s', async (_, answer, message) => {
    expect(await outcome(setup(answer).read(ALERTS))).toMatchObject({ message });
  });

  it('to read a good answer is of BBUI when it is a page that is not from it', async () => {
    // The login page of a network, or a proxy that says it is in maintenance.
    const portal = () => new Response('<title>Welcome</title>');
    const kind = 'unreadable';
    expect(await outcome(setup(portal).read(ALERTS))).toMatchObject({ kind, ofBbui: true });
    expect(await outcome(setup(portal).read(HOSTS))).toMatchObject({ kind, ofBbui: false });
    const odd = () => bbui('{}', 200);
    expect(await outcome(setup(odd).read(ALERTS))).toMatchObject({ kind, ofBbui: false });
  });

  it('to read a tool is of the tool, and a refusal of BBUI is not silence', async () => {
    const unreadable = setup(() => relayed(500, 'gave an answer BBUI cannot read')).read(ALERTS);
    expect(await outcome(unreadable)).toMatchObject({ kind: 'unreadable', ofBbui: false });
    const refused = setup(() => said('Forbidden', 403)).read(ALERTS);
    expect(await outcome(refused)).toMatchObject({ kind: 'refused', ofBbui: false });
    const over = setup(() => said('Log in', 401)).read(ALERTS);
    expect(await outcome(over)).toBeInstanceOf(LoginRefused);
  });

  it('of a pack is of BBUI while it checks no login', async () => {
    const unknown = setup(() => json([]), 'unknown');
    expect(await outcome(unknown.read(HOSTS))).toMatchObject({ ofBbui: true });
    const { read, block } = setup(() => json([]));
    block();
    expect(await outcome(read(HOSTS))).toMatchObject({ kind: 'unreadable', ofBbui: true });
  });

  it('for want of an answer in time is of the pack only when BBUI answers meanwhile', async () => {
    // The relay gives up before the page does: it is not the tool that hangs.
    const relay = outcome(setup(hang).read(ALERTS));
    const alone = outcome(setup(hang).read(HOSTS));
    let answer: Answer = hang;
    const { read } = setup((signal) => answer(signal));
    const pack = outcome(read(HOSTS));
    await pass(20_000);
    answer = () => bbui('[]', 200);
    await read(ALERTS);
    await pass(READ_TIMEOUT_MS);
    expect(await relay).toMatchObject({ ofBbui: true });
    expect(await alone).toMatchObject({ ofBbui: true });
    expect(await pack).toMatchObject({ ofBbui: false });
  });

  it.each([
    ['of BBUI when BBUI has answered nothing since soon after it left', 5_000, 0, true],
    ['of the pack when BBUI still answered 20 s before', 15_000, 0, false],
    ['of the pack after a sleep, when nobody asked BBUI', 5_000, 3_600_000, false],
  ])('for want of an answer in time is %s', async (_, answeredMs, sleptMs, ofBbui) => {
    let answer: Answer = hang;
    const { read } = setup((signal) => answer(signal));
    const pack = outcome(read(HOSTS));
    await pass(answeredMs);
    answer = () => bbui('[]', 200);
    await read(ALERTS);
    // The timers stop while the machine sleeps, and the clock does not.
    vi.setSystemTime(Date.now() + sleptMs);
    await pass(READ_TIMEOUT_MS - answeredMs);
    expect(await pack).toMatchObject({ ofBbui, waitMs: ofBbui ? undefined : HUNG_WAIT_MS });
  });

  it('is an error of BBUI only when BBUI itself says so', async () => {
    const fault = setup(() => said('BBUI had an internal error', 500)).read(ALERTS);
    expect(await outcome(fault)).toMatchObject({
      kind: 'unreadable',
      message: 'BBUI had an internal error',
      ofBbui: true,
      bbuiError: true,
    });
    for (const answer of [page, cut, () => relayed(502, NO_ANSWER)]) {
      expect(await outcome(setup(answer).read(ALERTS))).toMatchObject({ bbuiError: false });
    }
  });

  describe('tells whether BBUI answers:', () => {
    const BOARD = 'board';
    type Ask = (site: ReturnType<typeof setup>) => Promise<unknown>;
    const relay: Ask = ({ read }) => outcome(read(ALERTS));
    const store: Ask = ({ send }) => outcome(send(BOARD));
    const pack: Ask = ({ read }) => outcome(read(HOSTS));
    const fault = () => said('BBUI had an internal error', 500);

    it.each<[string, Ask, Answer]>([
      ['a good answer', relay, () => bbui('[]', 200)],
      ['a tool that is stopped', relay, () => relayed(502, NO_ANSWER)],
      ['a refusal', relay, () => said('Forbidden', 403)],
      ['a login refused', relay, () => said('Log in', 401)],
      ['a good answer of the store', store, () => bbui('{}', 200)],
      ['a store that is stopped', store, () => said("BBUI's database does not answer.", 503)],
      // From a write, which the server answers: a tool behind it is what fails.
      [
        'a list that it cannot read',
        store,
        () => said("BBUI cannot read the cluster's host list. Try again later.", 503),
      ],
      // Apache leaves out most headers of a 304.
      ['a board that has not changed', store, () => new Response(null, { status: 304 })],
      [
        'a plan that it does not run',
        store,
        () => said('BBUI runs no plan here: its service account is not set.', 503),
      ],
      ['a good login', pack, page],
    ])('yes for %s', async (_, ask, answer) => {
      const site = setup(answer);
      await ask(site);
      expect(site.bbui.answered).toHaveBeenCalledOnce();
      expect(site.bbui.failed).not.toHaveBeenCalled();
    });

    it.each<[string, Ask, Answer, boolean]>([
      ['its proxy', relay, page, false],
      ['a page that is not from it', relay, () => new Response('<title>Welcome</title>'), false],
      ['no network', relay, cut, false],
      ['its own error', relay, fault, true],
      ['its proxy, for the store', store, page, false],
      ['no network, for the store', store, cut, false],
      ['its own error, for the store', store, fault, true],
    ])('no for %s', async (_, ask, answer, isError) => {
      const site = setup(answer);
      const leftAt = Date.now();
      await ask(site);
      expect(site.bbui.failed).toHaveBeenCalledExactlyOnceWith(leftAt, isError);
      expect(site.bbui.answered).not.toHaveBeenCalled();
    });

    it('with what it said, for the store', async () => {
      const ofBbui = async (answer: Answer) =>
        ((await store(setup(answer))) as { ofBbui?: unknown }).ofBbui;
      expect(await ofBbui(page)).toEqual({ said: null });
      expect(await ofBbui(fault)).toEqual({ said: 'BBUI had an internal error' });
      expect(await ofBbui(() => bbui('BBUI is starting\n', 503))).toEqual({
        said: 'BBUI is starting',
      });
      expect(await ofBbui(() => bbui('{}', 200))).toBeUndefined();
    });

    it('no when nothing comes in time, from when the question left', async () => {
      for (const ask of [relay, store]) {
        const site = setup(hang);
        const leftAt = Date.now();
        const end = ask(site);
        await pass(READ_TIMEOUT_MS);
        await end;
        expect(site.bbui.failed).toHaveBeenCalledExactlyOnceWith(leftAt, false);
      }
    });

    it('no when the network to a pack is cut, whose login it had just accepted', async () => {
      const site = setup(cut);
      await pack(site);
      expect(site.bbui.failed).toHaveBeenCalledOnce();
    });

    it('once for a login that it accepted a moment before', async () => {
      const site = setup(page);
      await pack(site);
      await pack(site);
      expect(site.bbui.answered).toHaveBeenCalledOnce();
    });

    it('no once for a login that it cannot check, which does not say why', async () => {
      const site = setup(page, 'unknown');
      const leftAt = Date.now();
      await pack(site);
      await pack(site);
      expect(site.bbui.answered).not.toHaveBeenCalled();
      expect(site.bbui.failed).toHaveBeenCalledExactlyOnceWith(leftAt, null);
    });

    it('and asks for the login again at its return, in place of one it could not check', async () => {
      const site = setup(() => json([]), 'unknown');
      await pack(site);
      site.check.mockResolvedValue('accepted');
      expect(await pack(site)).toMatchObject({ ofBbui: true });
      site.bbui.comeBack();
      expect(await pack(site)).toEqual([]);
      // A good one holds.
      site.bbui.comeBack();
      await pack(site);
      expect(site.check).toHaveBeenCalledTimes(2);
    });

    it('nothing for a login that it does not check for now', async () => {
      const site = setup(page, 'unknown');
      site.check.mockImplementation(() => {
        site.block();
        return Promise.resolve('unknown' as const);
      });
      await pack(site);
      expect(site.bbui.failed).not.toHaveBeenCalled();
    });

    it('nothing for a read that is given up', async () => {
      const site = setup(hang);
      const stop = new AbortController();
      const end = outcome(site.read(ALERTS, stop.signal));
      stop.abort();
      await end;
      expect(site.bbui.failed).not.toHaveBeenCalled();
    });
  });
});

describe('the time limit', () => {
  it('lets an answer of 34 s pass, and gives up at 35 s', async () => {
    const passes = setup(slow(34_000, () => json(['a'])));
    const read = outcome(passes.read(ALERTS));
    await pass(34_000);
    expect(await read).toEqual(['a']);

    const late = setup(slow(READ_TIMEOUT_MS, () => json(['a'])));
    const given = outcome(late.read(ALERTS));
    await pass(READ_TIMEOUT_MS);
    expect(await given).toMatchObject({ kind: 'down', message: 'BBUI took more than 35 seconds.' });
    expect(late.signals[0]!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([200, 502])('covers the body too, at status %i', async (status) => {
    const { read } = setup((signal) => new Response(endless(signal).body, { status }));
    const settled = vi.fn();
    const given = outcome(read(ALERTS));
    void given.then(settled);
    await pass(READ_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await pass(1);
    expect(await given).toMatchObject({
      kind: 'down',
      message: 'Prometheus took more than 35 seconds.',
    });
  });

  it.each<[string, string, Answer, number | undefined]>([
    ['a pack before its headers, when BBUI gives nothing either', HOSTS, hang, undefined],
    ['a pack during its body', HOSTS, endless, undefined],
    ['the relay before its headers', ALERTS, hang, undefined],
  ])('gives the wait of %s', async (_, url, answer, waitMs) => {
    const given = outcome(setup(answer).read(url));
    await pass(READ_TIMEOUT_MS);
    expect(await given).toMatchObject({ kind: 'down', waitMs });
  });

  it('gives the wait of a pack that hangs alone, as its login window may be open', async () => {
    let answer: Answer = hang;
    const { read } = setup((signal) => answer(signal));
    const given = outcome(read(HOSTS));
    await pass(20_000);
    answer = () => new Response('[]', { headers: SECURITY_HEADERS });
    await read(ALERTS);
    await pass(READ_TIMEOUT_MS);
    expect(await given).toMatchObject({ kind: 'down', waitMs: HUNG_WAIT_MS });
  });

  it('starts after the login is checked', async () => {
    const { read, check } = setup(slow(34_000, () => json(['a'])));
    check.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('accepted'), 50_000))
    );
    const given = outcome(read(HOSTS));
    await pass(84_000);
    expect(await given).toEqual(['a']);
  });
});

describe('a request its caller stops', () => {
  it.each<[string, Answer]>([
    ['before the headers', slow(10_000, () => json(['a']))],
    ['during the body', endless],
  ])('%s ends with the reason of the caller, and leaves nothing running', async (_, answer) => {
    const { read, signals } = setup(answer);
    const caller = new AbortController();
    const given = outcome(read(ALERTS, caller.signal));
    await pass(1_000);
    const left = new Error('left');
    caller.abort(left);
    expect(await given).toBe(left);
    expect(signals[0]!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('while the login is checked never goes out', async () => {
    const { read, fetch, check } = setup(() => json(['a']));
    let say = (_: LoginState) => {};
    check.mockImplementation(() => new Promise((resolve) => (say = resolve)));
    const caller = new AbortController();
    const given = outcome(read(HOSTS, caller.signal));
    const left = new Error('left');
    caller.abort(left);
    say('accepted');
    expect(await given).toBe(left);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('before it starts asks nothing, not even the login', async () => {
    const { read, fetch, check } = setup(() => json(['a']));
    await expect(read(HOSTS, AbortSignal.abort(new Error('left')))).rejects.toThrow('left');
    expect(check).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the login', () => {
  it('is refused for good by a 401 of BBUI, which nothing asks after', async () => {
    const { read, fetch, refuse, check } = setup(() => json({ error: 'Log in' }, 401));
    await expect(read(ALERTS)).rejects.toBeInstanceOf(LoginRefused);
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(check).not.toHaveBeenCalled();
    // Another request would open the browser's login window again.
    await expect(read(ALERTS)).rejects.toBeInstanceOf(LoginRefused);
    await expect(read(HOSTS)).rejects.toBeInstanceOf(LoginRefused);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('is checked before a pack is asked, and not before BBUI is', async () => {
    const { read, fetch, check } = setup(() => json(['a']));
    await read(ALERTS);
    expect(check).not.toHaveBeenCalled();
    await read(HOSTS);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[1]!);
  });

  it('is checked once for the reads of five seconds, from its answer', async () => {
    const { read, check } = setup(() => json(['a']));
    check.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve('accepted'), 3_000))
    );
    const first = read(HOSTS);
    await pass(3_000);
    await first;
    for (let i = 1; i < 10; i++) {
      await pass(LOGIN_FRESH_MS / 10);
      await read(HOSTS);
    }
    expect(check).toHaveBeenCalledTimes(1);
    await pass(6_000);
    await read(HOSTS);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('is checked again once the clock of the browser has been set back', async () => {
    const { read, check } = setup(() => json(['a']));
    await read(HOSTS);
    vi.setSystemTime(Date.now() - 3_600_000);
    await read(HOSTS);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('is checked again after a check that did not accept it', async () => {
    const { read, check, fetch } = setup(() => json(['a']));
    await read(HOSTS);
    await pass(6_000);
    check.mockResolvedValueOnce('unknown');
    await outcome(read(HOSTS));
    expect(fetch).toHaveBeenCalledTimes(1);
    await pass(LOGIN_UNKNOWN_MS + 1);
    await read(HOSTS);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('is not checked again for the reads that follow a check BBUI could not make', async () => {
    const { read, check, fetch } = setup(() => json(['a']), 'unknown');
    for (let i = 0; i < 5; i++) {
      expect(await outcome(read(HOSTS))).toMatchObject({ kind: 'down', waitMs: undefined });
      await pass(LOGIN_UNKNOWN_MS / 10);
    }
    expect(check).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
    // From the check itself, not from the last read: the return is not put off.
    check.mockResolvedValueOnce('accepted');
    await pass(LOGIN_UNKNOWN_MS / 2 + 1);
    await expect(read(HOSTS)).resolves.toEqual(['a']);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('that has just been accepted lets nothing through once it is refused', async () => {
    const { read, refuse, fetch } = setup(() => json(['a']));
    await read(HOSTS);
    // By the session, at its own check of the minute.
    refuse();
    await expect(read(HOSTS)).rejects.toBeInstanceOf(LoginRefused);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps a pack from being asked when it is refused', async () => {
    const { read, fetch } = setup(() => json(['a']), 'refused');
    await expect(read(HOSTS)).rejects.toBeInstanceOf(LoginRefused);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps a pack from being asked when BBUI cannot check it', async () => {
    const { read, fetch } = setup(() => json(['a']), 'unknown');
    await expect(read(HOSTS)).rejects.toMatchObject({
      kind: 'down',
      message: 'Prometheus was not asked: BBUI cannot check logins at the moment.',
      waitMs: undefined,
      refusedLogin: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('that a pack refuses all the same is a failure to leave alone for 10 minutes', async () => {
    const { read, refuse } = setup(() => json({ error: 'Log in' }, 401));
    await expect(read(HOSTS)).rejects.toMatchObject({
      kind: 'down',
      message: 'Prometheus refused a login that BBUI accepts.',
      waitMs: REFUSED_WAIT_MS,
      refusedLogin: true,
    });
    expect(refuse).not.toHaveBeenCalled();
  });

  it('tells a pack from BBUI when BBUI is served at the root', async () => {
    const { read, check, refuse, heard } = setup(() => json({}, 401), 'accepted', '/');
    await expect(read(HOSTS)).rejects.toMatchObject({ kind: 'down' });
    expect(check).toHaveBeenCalledTimes(1);
    expect(heard).not.toHaveBeenCalled();
    expect(refuse).not.toHaveBeenCalled();
    await expect(read('/relay/prometheus/api/v1/alerts')).rejects.toBeInstanceOf(LoginRefused);
  });
});

describe('the time of the server', () => {
  it('is read on every answer of BBUI, a failure included, and on none of a pack', async () => {
    const { read, heard } = setup(() => json({ error: 'x' }, 502));
    await outcome(read(HOSTS));
    expect(heard).not.toHaveBeenCalled();
    await outcome(read(ALERTS));
    expect(heard.mock.calls).toEqual([[DATE]]);
  });

  it('that cannot be taken is a fault of BBUI, not a source that does not answer', async () => {
    const { read, heard } = setup(() => json(['a']));
    const fault = new TypeError('x is undefined');
    heard.mockImplementation(() => {
      throw fault;
    });
    expect(await outcome(read(ALERTS))).toBe(fault);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('too many failed logins', () => {
  const SENTENCE = 'Too many failed logins from 192.0.2.10, try again in 240 seconds';
  const limited = (headers: Record<string, string> = { 'Retry-After': '240' }) =>
    new Response(JSON.stringify({ error: SENTENCE }), { status: 429, headers });

  it('are told to the session, with their sentence and its seconds, and keep every read from leaving', async () => {
    let answer = () => limited();
    const { read, fetch, block, unblock, check } = setup(() => answer());
    const failure = { name: 'ReadError', kind: 'unreadable', message: 'Too many failed logins.' };
    expect(await outcome(read('/webui/bbui/relay/prometheus/api/v1/alerts'))).toMatchObject(
      failure
    );
    expect(block.mock.calls).toEqual([[SENTENCE, 240]]);
    for (const url of ['/webui/bbui/relay/prometheus/api/v1/rules', '/webui/slurm/api/summary']) {
      expect(await outcome(read(url))).toMatchObject(failure);
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(check).not.toHaveBeenCalled();
    answer = () => json(['a']);
    unblock();
    expect(await read('/webui/bbui/relay/prometheus/api/v1/alerts')).toEqual(['a']);
  });

  it.each([
    ['a tool, through the relay: it gives no time', '/webui/bbui/relay/loki/x', {}],
    ['a pack, which counts for itself', '/webui/slurm/api/summary', { 'Retry-After': '240' }],
  ])('of %s are a failure of that read alone', async (_, url, headers) => {
    const { read, block } = setup(() => limited(headers));
    expect(await outcome(read(url))).toMatchObject({ kind: 'down', message: SENTENCE });
    expect(block).not.toHaveBeenCalled();
  });
});

describe('a request to the API of BBUI', () => {
  const answerOf = async (answer: Awaited<ReturnType<Send>>) => ({
    status: answer.status,
    etag: answer.etag,
    text: await answer.text(),
  });

  it('goes as it is given, under the API, and gives the status, the tag and the body', async () => {
    const { send, fetch, heard, check } = setup(
      () => new Response('{"id":"e1"}', { status: 201, headers: { Date: DATE, ETag: '"7"' } })
    );
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
    expect(await answerOf(await send('notes', init))).toEqual({
      status: 201,
      etag: '"7"',
      text: '{"id":"e1"}',
    });
    const [url, sent] = fetch.mock.calls[0]!;
    expect(url).toBe('/webui/bbui/api/v1/notes');
    expect(sent).toMatchObject(init);
    expect(heard.mock.calls).toEqual([[DATE]]);
    // BBUI's own: nothing is asked of /me first.
    expect(check).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([304, 204, 409, 500])('is answered a %i, which is no failure', async (status) => {
    const { send } = setup(() => new Response(null, { status }));
    expect(await answerOf(await send('board'))).toEqual({ status, etag: null, text: '' });
  });

  it('that gets a 401 says that the login is over, and the next one is not sent', async () => {
    const { send, fetch, refuse } = setup(
      (signal) => new Response(endless(signal).body, { status: 401 })
    );
    await expect(send('board')).rejects.toBeInstanceOf(LoginRefused);
    expect(refuse).toHaveBeenCalledTimes(1);
    await expect(send('board')).rejects.toBeInstanceOf(LoginRefused);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Answer]>([
    ['its headers', hang],
    ['its body', endless],
  ])('gives up at its limit while it waits for %s', async (_, answer) => {
    const { send, signals } = setup(answer);
    const settled = vi.fn();
    const given = outcome(send('board'));
    void given.then(settled);
    await pass(SEND_LIMIT_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await pass(1);
    expect(await given).toEqual(new Error('BBUI took more than 10 seconds.'));
    expect(signals[0]!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('that finds no network rejects with a plain error', async () => {
    const { send } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await outcome(send('board'))).toEqual(new Error('BBUI does not answer.'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('that its caller stops ends with the reason of the caller, or never goes out', async () => {
    const { send, fetch } = setup(hang);
    const caller = new AbortController();
    const given = outcome(send('board', { signal: caller.signal }));
    const left = new Error('left');
    caller.abort(left);
    expect(await given).toBe(left);
    expect(await outcome(send('board', { signal: caller.signal }))).toBe(left);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('when too many logins have failed', () => {
    const SENTENCE = 'Too many failed logins from 192.0.2.10, try again in 240 seconds';
    const limited = () =>
      new Response(JSON.stringify({ error: SENTENCE }), {
        status: 429,
        headers: { 'Retry-After': '240' },
      });

    it('tells the session of the 429 of BBUI, and gives it as it is', async () => {
      const { send, block } = setup(limited);
      const answer = await answerOf(await send('board'));
      expect(answer).toMatchObject({ status: 429, text: JSON.stringify({ error: SENTENCE }) });
      expect(block.mock.calls).toEqual([[SENTENCE, 240]]);
    });

    it('is answered a 429 with nothing sent, which says that a write was not saved', async () => {
      const { http, send, fetch, block } = setup(limited);
      await send('board');
      expect(await answerOf(await send('board'))).toEqual({
        status: 429,
        etag: null,
        text: '{"error":"Too many failed logins."}',
      });
      const store = createStoreHttp((path, init) => http.send(path, init, SEND_LIMIT_MS));
      // Not `Unconfirmed`: it never left.
      await expect(store.addNote(['c001'], 'x')).rejects.toMatchObject({
        name: 'Error',
        message: 'Too many failed logins.',
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(block).toHaveBeenCalledTimes(1);
    });

    it('is refused for good rather than blocked, once the login is refused', async () => {
      const { send, refuse } = setup(limited);
      await send('board');
      refuse();
      await expect(send('board')).rejects.toBeInstanceOf(LoginRefused);
    });
  });
});
