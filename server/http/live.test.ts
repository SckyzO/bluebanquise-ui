import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Outage } from '../db/database';
import type { StoreEntry } from '../../src/store/entries';
import { StoreError } from '../../src/store/errors';
import { createFailures } from '../auth/failures';
import { verifyPassword } from '../auth/hash';
import { createLoginCache, LOGIN_CHECKS_AT_ONCE, LOGIN_QUEUE } from '../auth/login';
import { createUsersSource } from '../auth/users';
import type { RelayAnswer } from '../relay/relay';
import type { ServerStore } from '../store/store';
import { send, type RawResponse } from '../testing/http';
import { writeFixtureDist } from '../testing/site';
import type { WorkerState } from '../worker/worker';
import { LOOPBACK } from '../addresses';
import { createClientOf } from './client';
import { SECURITY_HEADERS } from './headers';
import { createLiveHandler } from './live';
import { createMetrics } from './metrics';
import { loadSite, makeAsset } from './site';

const FIXTURES = join(import.meta.dirname, '..', 'auth', 'fixtures', 'users', 'users.yml');
const NOT_JSON =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';
const NOW = Date.UTC(2026, 11, 24, 9, 30);
const JSON_TYPE = { 'Content-Type': 'application/json' };
const FORM_TYPE = { 'Content-Type': 'application/x-www-form-urlencoded' };

type Deps = Parameters<typeof createLiveHandler>[0];

let dir: string;
let usersFile: string;
let server: Server;
/** The handler's own: resolves once it handles no request. */
let idle: () => Promise<void>;
let audits: string[];
let logs: string[];
/** The clock of the failed logins, in ms. */
let clock: number;
/** What the relay was asked, and the signal it was given. */
let asked: { tool: string; path: string; reader: string; query: string; signal: AbortSignal }[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-live-'));
  writeFixtureDist(dir);
  usersFile = join(dir, 'users.yml');
  copyFileSync(FIXTURES, usersFile);
  audits = [];
  logs = [];
  clock = 0;
  asked = [];
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const answerOf = (body: string, status = 200): RelayAnswer => ({
  status,
  type: 'application/json',
  body: Buffer.from(body),
});

const REPOSITORY: Deps['repository'] = {
  lastVisit: async () => null,
  check: async () => {},
  gapsSince: async () => [],
  worker: async () => ({ holder: null, heartbeatAt: null }),
};

/** The handler as the server builds it, over a relay that answers `{"status":"success"}`. */
async function start(basePath: string, more: Partial<Deps> = {}): Promise<void> {
  const log = (line: string) => void logs.push(line);
  const users = createUsersSource(dir, log);
  const cache = createLoginCache({
    verify: (hash, password) => verifyPassword(hash, password, log),
    now: () => performance.now(),
    version: () => users.version(),
    readable: () => users.readable(),
    failures: createFailures({ limit: () => users.limit(), now: () => clock, log }),
  });
  const deps: Deps = {
    site: loadSite(dir, {
      basePath,
      mode: 'live',
      tools: ['loki'],
      plans: false,
      demoLogin: false,
    }),
    config: makeAsset(Buffer.from('{"clusterName":"zephyr"}'), 'application/json'),
    basePath,
    metrics: createMetrics(),
    users,
    verify: (hash, password, user, client) => cache.verify(hash, password, user, client),
    // The tests that send no X-Forwarded-For have no client, hence no limit.
    clientOf: createClientOf(LOOPBACK, log),
    relay: async () => answerOf('{"status":"success"}'),
    repository: REPOSITORY,
    worker: null,
    // Each test gives the operations it calls.
    store: {} as ServerStore,
    inventory: { knows: async () => () => true },
    now: () => NOW,
    status: { version: '0.5.0', schema: 2, engine: 'sqlite' },
    audit: (line) => void audits.push(line),
    log,
    ...more,
  };
  const { relay } = deps;
  deps.relay = (route, query, signal) => {
    asked.push({ ...route, query, signal });
    return relay(route, query, signal);
  };
  const live = createLiveHandler(deps);
  idle = live.idle;
  server = createServer(live.handler);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
}

const login = (user: string, password = `${user}-pw`) => ({
  Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
});

type Options = { method?: string; headers?: Record<string, string>; body?: string };
const as = (user: string, path: string, { headers, ...options }: Options = {}) =>
  send(server, path, { ...options, headers: { ...login(user), ...headers } });

const textOf = (res: RawResponse) => res.body.toString();
const metricsText = async () => textOf(await send(server, '/metrics'));

function expectOwnHeaders(res: RawResponse): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(res.headers[name.toLowerCase()]).toBe(value);
  }
  expect(res.headers['cache-control']).toBe('no-store');
}

/** One request on a bare socket, for what `http.request` cannot send or do. */
async function raw(head: string): Promise<Socket> {
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  socket.write(`${head}\r\nHost: bbui\r\n\r\n`);
  return socket;
}

describe('under /webui/bbui/', () => {
  const QUERY = '/webui/bbui/relay/prometheus/api/v1/query';
  const LOKI = '/webui/bbui/relay/loki/loki/api/v1/query_range';

  describe('the login', () => {
    beforeEach(() => start('/webui/bbui/'));

    it.each([
      '/webui/bbui/',
      '/webui/bbui/hosts/c017',
      '/webui/bbui/config.json',
      '/webui/bbui/assets/index-abc.js',
      '/webui/bbui/assets/gone.js',
      '/webui/bbui/api/v1/me',
      '/webui/bbui/api/v1/status',
      '/webui/bbui/api/v1/nope',
      '/webui/bbui/metrics',
      QUERY,
      '/webui/bbui/relay/nope',
    ])('is asked for on %s', async (path) => {
      const res = await send(server, path);
      expect(res.status).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Basic realm="BlueBanquise"');
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('Authentication required\n');
      expect(asked).toEqual([]);
    });

    it.each([
      ['a wrong password', login('alice', 'jdoe-pw')],
      ['an unknown user', login('nobody', 'unknown user')],
    ])('refuses %s', async (_name, headers) => {
      expect((await send(server, '/webui/bbui/', { headers })).status).toBe(401);
      expect((await send(server, QUERY, { headers })).status).toBe(401);
      expect(asked).toEqual([]);
    });

    it('comes before the method, whatever the path', async () => {
      for (const path of ['/webui/bbui/', '/webui/bbui/api/v1/me', QUERY]) {
        for (const method of ['POST', 'DELETE', 'HEAD', 'OPTIONS']) {
          expect((await send(server, path, { method, headers: JSON_TYPE })).status).toBe(401);
        }
      }
      expect(audits).toEqual([]);
    });
  });

  describe('the login while users.yml cannot be read', () => {
    const UNCHECKED = 'BBUI cannot check logins at the moment. Try again later.';

    beforeEach(async () => {
      await start('/webui/bbui/');
      // The files of users.d still count.
      mkdirSync(join(dir, 'users.d'));
      copyFileSync(FIXTURES, join(dir, 'users.d', 'site.yml'));
      writeFileSync(usersFile, 'users: [');
    });

    it('is a 503 when it fails, in JSON on the API and the relay', async () => {
      const headers = login('alice', 'wrong');
      for (const path of ['api/v1/me', 'api/v1/nope', 'relay/prometheus/api/v1/query']) {
        const res = await send(server, `/webui/bbui/${path}`, { headers });
        expect(res.status).toBe(503);
        expect(res.headers['content-type']).toBe('application/json');
        expect(res.headers['www-authenticate']).toBeUndefined();
        expectOwnHeaders(res);
        expect(textOf(res)).toBe(JSON.stringify({ error: UNCHECKED }));
      }
      for (const path of ['', 'hosts/c017', 'config.json', 'assets/index-abc.js']) {
        const res = await send(server, `/webui/bbui/${path}`, { headers });
        expect(res.status).toBe(503);
        expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(res.headers['www-authenticate']).toBeUndefined();
        expectOwnHeaders(res);
        expect(textOf(res)).toBe(`${UNCHECKED}\n`);
      }
      expect(asked).toEqual([]);
      expect((await send(server, '/healthz')).status).toBe(200);
    });

    it('does not tell whether the login exists', async () => {
      const seen = [];
      for (const headers of [
        login('alice', 'wrong'),
        login('nobody', 'wrong'),
        // The password of the hash an unknown name is checked against.
        login('nobody', 'unknown user'),
        { Authorization: 'Basic ?' },
      ]) {
        const { status, headers: got, body } = await send(server, '/webui/bbui/', { headers });
        seen.push({ status, headers: { ...got, date: '' }, body: body.toString() });
      }
      expect(seen[0]!.status).toBe(503);
      expect(seen).toEqual(Array(4).fill(seen[0]));
    });

    it('is not touched when it passes', async () => {
      expect((await as('akim', '/webui/bbui/api/v1/me')).status).toBe(200);
      expect((await as('akim', LOKI)).status).toBe(403);
    });

    it('is still asked for when there is none, for those who can log in', async () => {
      const res = await send(server, '/webui/bbui/');
      expect(res.status).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Basic realm="BlueBanquise"');
    });

    it('is refused again once the file can be read', async () => {
      copyFileSync(FIXTURES, usersFile);
      const res = await send(server, '/webui/bbui/', { headers: login('alice', 'wrong') });
      expect(res.status).toBe(401);
    });
  });

  describe('the user logout', () => {
    const LOGOUT = { 'X-BlueBanquise-Logout': '1' };
    beforeEach(() => start('/webui/bbui/'));

    // Chromium sends the first one before it sends the login of a Log out button.
    it.each([
      ['the header of the button, with no login', LOGOUT],
      [
        'another value of the header',
        { ...login('logout', 'logout'), 'X-BlueBanquise-Logout': '0' },
      ],
      ['what the browser keeps after it', login('logout', '')],
    ])('gets the ordinary 401 with %s', async (_, headers) => {
      for (const path of ['', 'api/v1/me', 'relay/prometheus/api/v1/query']) {
        const res = await send(server, `/webui/bbui/${path}`, { headers });
        expect(res.status).toBe(401);
        expect(res.headers['www-authenticate']).toBe('Basic realm="BlueBanquise"');
        expect(textOf(res)).toBe('Authentication required\n');
      }
      expect(logs).toEqual([]);
    });

    it('gets a 200 from the button, and nothing else, whatever it asks', async () => {
      writeFileSync(usersFile, 'users: [');
      const headers = { ...login('logout', 'logout'), ...LOGOUT };
      for (const path of ['', 'config.json', 'api/v1/me', 'relay/prometheus/api/v1/query']) {
        for (const method of ['GET', 'POST']) {
          const res = await send(server, `/webui/bbui/${path}`, { headers, method });
          expect(res.status).toBe(200);
          expect(res.headers['cache-control']).toBe('no-store');
          expect(JSON.parse(textOf(res))).toEqual({ message: 'Logged out' });
        }
      }
    });

    it('is not whoever sends the header with another login', async () => {
      const good = { ...login('alice'), ...LOGOUT };
      const res = await send(server, '/webui/bbui/api/v1/me', { headers: good });
      expect(JSON.parse(textOf(res))).toMatchObject({ user: 'alice' });
      const wrong = { ...login('alice', 'wrong'), ...LOGOUT };
      expect((await send(server, '/webui/bbui/', { headers: wrong })).status).toBe(401);
    });

    it('gets it while users.yml cannot be read too, where a login that fails gets a 503', async () => {
      writeFileSync(usersFile, 'users: [');
      const answers = await Promise.all(
        ['logout', 'alice'].map((user) =>
          send(server, '/webui/bbui/api/v1/me', { headers: login(user, 'x') })
        )
      );
      expect(answers.map(({ status }) => status)).toEqual([401, 503]);
    });
  });

  describe('a client that fails too many logins', () => {
    const ME = '/webui/bbui/api/v1/me';
    const A = '192.0.2.10';
    const sentence = (seconds: number) =>
      `Too many failed logins from ${A}, try again in ${seconds} seconds`;
    /** As Apache passes it on, with what the client had written itself before its address. */
    const through = (client: string, headers: Record<string, string>, path = ME) =>
      send(server, path, { headers: { 'X-Forwarded-For': `203.0.113.9, ${client}`, ...headers } });
    async function fail(times: number, client = A): Promise<void> {
      for (let i = 0; i < times; i++) {
        const res = await through(client, login('alice', `wrong ${i}`));
        expect(res.status).toBe(401);
      }
    }
    beforeEach(() => start('/webui/bbui/'));

    it('gets a 429 that says when to come back, with a good login too', async () => {
      await fail(10);
      clock = 60_000;
      for (const path of ['api/v1/me', 'api/v1/nope', 'relay/prometheus/api/v1/query']) {
        const res = await through(A, login('alice'), `/webui/bbui/${path}`);
        expect(res.status).toBe(429);
        expect(res.headers['retry-after']).toBe('240');
        expect(res.headers['content-type']).toBe('application/json');
        expect(res.headers['www-authenticate']).toBeUndefined();
        expectOwnHeaders(res);
        expect(textOf(res)).toBe(JSON.stringify({ error: sentence(240) }));
      }
      const page = await through(A, login('alice'), '/webui/bbui/hosts/c017');
      expect(page.status).toBe(429);
      expect(page.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(textOf(page)).toBe(`${sentence(240)}\n`);
      expect(asked).toEqual([]);
      expect(await metricsText()).toContain('code="429"');
    });

    it('leaves the others alone, and those who are asked for a login', async () => {
      await fail(10);
      expect((await through('192.0.2.20', login('alice'))).status).toBe(200);
      expect((await through(A, {})).status).toBe(401);
      expect((await through(A, login('logout', 'logout'))).status).toBe(401);
      const button = { ...login('logout', 'logout'), 'X-BlueBanquise-Logout': '1' };
      expect((await through(A, button)).status).toBe(200);
      expect((await send(server, '/healthz')).status).toBe(200);
    });

    it('is let in again after the wait, which its tries do not make longer', async () => {
      await fail(10);
      clock = 299_000;
      for (let i = 0; i < 20; i++) {
        expect((await through(A, login('alice', 'wrong'))).status).toBe(429);
      }
      clock = 300_000;
      expect((await through(A, login('alice'))).status).toBe(200);
    });

    it('follows the limit of users.yml', async () => {
      const users = readFileSync(usersFile, 'utf8');
      writeFileSync(usersFile, `login:\n  max_failures: 2\n  failure_window: 30\n${users}`);
      await fail(2);
      const res = await through(A, login('alice'));
      expect(res.status).toBe(429);
      expect(res.headers['retry-after']).toBe('30');
    });

    it('does not fail by the name logout, nor while users.yml cannot be read', async () => {
      for (let i = 0; i < 12; i++) await through(A, login('logout', `${i}`));
      const users = readFileSync(usersFile, 'utf8');
      writeFileSync(usersFile, 'users: [');
      for (let i = 0; i < 12; i++) {
        expect((await through(A, login('alice', `wrong ${i}`))).status).toBe(503);
      }
      writeFileSync(usersFile, users);
      expect((await through(A, login('alice'))).status).toBe(200);
    });

    it('stops a write, with nothing audited', async () => {
      await fail(10);
      const headers = { 'X-Forwarded-For': A, ...login('alice'), ...JSON_TYPE };
      const body = '{"hosts":"c017","text":"Fan"}';
      const res = await send(server, '/webui/bbui/api/v1/notes', { method: 'POST', headers, body });
      expect(res.status).toBe(429);
      expect(audits).toEqual([]);
    });

    it('is not limited when the proxy gives no address, which the log says once', async () => {
      for (let i = 0; i < 12; i++) {
        const headers = login('alice', `wrong ${i}`);
        expect((await send(server, ME, { headers })).status).toBe(401);
      }
      expect((await as('alice', ME)).status).toBe(200);
      expect(logs.filter((line) => line.includes('X-Forwarded-For'))).toHaveLength(1);
    });
  });

  describe('the login while too many are being checked', () => {
    const BUSY = 'BBUI is checking too many logins at once. Try again in a few seconds.';
    const NOTES = '/webui/bbui/api/v1/notes';
    const NOTE = { method: 'POST', headers: JSON_TYPE, body: '{"hosts":"c017","text":"Fan"}' };
    const addNote = vi.fn<ServerStore['addNote']>();
    /** Ends the oldest check still running. */
    let ends: ((ok: boolean) => void)[];
    let wrong: Promise<RawResponse>[];

    /** alice is logged in, then wrong passwords fill the line. */
    beforeEach(async () => {
      ends = [];
      addNote.mockReset();
      addNote.mockRejectedValue(new StoreError('unknown', 'c017 is not in the inventory'));
      let arrived = 0;
      const cache = createLoginCache({
        verify: () => new Promise((resolve) => ends.push(resolve)),
        now: () => 0,
        version: () => 1,
        readable: () => true,
        failures: null,
      });
      await start('/webui/bbui/', {
        verify: (...given) => {
          arrived++;
          return cache.verify(...given);
        },
        store: { addNote } as Partial<ServerStore> as ServerStore,
      });
      const first = as('alice', '/webui/bbui/api/v1/me');
      await vi.waitFor(() => expect(ends).toHaveLength(1));
      ends.shift()!(true);
      expect((await first).status).toBe(200);
      const count = LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE;
      wrong = Array.from({ length: count }, (_, i) =>
        send(server, '/webui/bbui/', { headers: login('alice', `guess ${i}`) })
      );
      await vi.waitFor(() => expect(arrived).toBe(1 + count));
    });
    async function settleAll(): Promise<void> {
      while (ends.length > 0) {
        ends.shift()!(false);
        await new Promise((done) => setImmediate(done));
      }
    }
    // A test that fails must not leave the line full: the server would wait for it to close.
    afterEach(async () => {
      await settleAll();
      await Promise.allSettled(wrong);
    });

    it('is a 503 that says when to come back, in JSON on the API and the relay', async () => {
      for (const path of ['api/v1/me', 'api/v1/nope', 'relay/prometheus/api/v1/query']) {
        const res = await as('jdoe', `/webui/bbui/${path}`);
        expect(res.status).toBe(503);
        expect(res.headers['retry-after']).toBe('5');
        expect(res.headers['content-type']).toBe('application/json');
        expect(res.headers['www-authenticate']).toBeUndefined();
        expectOwnHeaders(res);
        expect(textOf(res)).toBe(JSON.stringify({ error: BUSY }));
      }
      const page = await as('jdoe', '/webui/bbui/hosts/c017');
      expect(page.status).toBe(503);
      expect(page.headers['retry-after']).toBe('5');
      expect(page.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(textOf(page)).toBe(`${BUSY}\n`);
      expect(asked).toEqual([]);
      expect(logs).toEqual([]);
    });

    it('stops a write too, with nothing written nor audited', async () => {
      const res = await as('jdoe', NOTES, NOTE);
      expect(res.status).toBe(503);
      expect(res.headers['retry-after']).toBe('5');
      expect(textOf(res)).toBe(JSON.stringify({ error: BUSY }));
      expect(addNote).not.toHaveBeenCalled();
      expect(audits).toEqual([]);
    });

    it('lets those already logged in read and write', async () => {
      expect((await as('alice', '/webui/bbui/')).status).toBe(200);
      // The store is asked, and its refusal comes back.
      expect((await as('alice', NOTES, NOTE)).status).toBe(404);
      expect(addNote).toHaveBeenCalledTimes(1);
    });

    it('still asks for a login when there is none', async () => {
      expect((await send(server, '/webui/bbui/')).status).toBe(401);
    });

    it('works again once the line has emptied', async () => {
      expect((await as('jdoe', '/webui/bbui/')).status).toBe(503);
      await settleAll();
      expect((await Promise.all(wrong)).map(({ status }) => status)).toEqual(
        Array(wrong.length).fill(401)
      );
      const again = as('jdoe', '/webui/bbui/');
      await vi.waitFor(() => expect(ends).toHaveLength(1));
      ends.shift()!(true);
      expect((await again).status).toBe(200);
    });
  });

  it.each([
    ['is removed', () => ''],
    [
      'has another password',
      (line: string) => line.replace('jZBW9B7tF51phc47', 'aZBW9B7tF51phc47'),
    ],
  ])('forgets at once a login renewed many times, once its account %s', async (_, change) => {
    let now = 0;
    const verify = vi.fn((hash: string, password: string) =>
      verifyPassword(hash, password, () => {})
    );
    const users = createUsersSource(dir, () => {});
    const cache = createLoginCache({
      verify,
      now: () => now,
      version: () => users.version(),
      readable: () => true,
      failures: null,
    });
    await start('/webui/bbui/', { users, verify: cache.verify });
    for (let minutes = 0; minutes <= 20; minutes += 4) {
      now = minutes * 60_000;
      expect((await as('jdoe', '/webui/bbui/api/v1/me')).status).toBe(200);
    }
    expect(verify).toHaveBeenCalledTimes(1);
    const before = readFileSync(usersFile, 'utf8');
    const after = before.replace(/^ {2}"jdoe".*\n/m, change);
    expect(after).not.toBe(before);
    writeFileSync(usersFile, after);
    expect((await as('jdoe', '/webui/bbui/api/v1/me')).status).toBe(401);
    expect((await as('alice', '/webui/bbui/api/v1/me')).status).toBe(200);
  });

  it('answers a login that fails by the users file it was checked against', async () => {
    let check = (_ok: boolean) => {};
    const checking = vi.fn(() => new Promise<boolean>((resolve) => (check = resolve)));
    await start('/webui/bbui/', { verify: checking });
    writeFileSync(usersFile, 'users: [');
    const answer = as('alice', '/webui/bbui/api/v1/me');
    await vi.waitFor(() => expect(checking).toHaveBeenCalled());
    // Repaired while the check runs: the login may well be a good one.
    copyFileSync(FIXTURES, usersFile);
    check(false);
    expect((await answer).status).toBe(503);
  });

  describe('the pages', () => {
    beforeEach(() => start('/webui/bbui/'));

    it('serves the app to a viewer, its assets for their own cache only', async () => {
      const page = await as('akim', '/webui/bbui/hosts/c017');
      expect(page.status).toBe(200);
      expect(page.headers['cache-control']).toBe('no-cache');
      expect(textOf(page)).toContain('src="/webui/bbui/assets/index-abc.js"');
      const asset = await as('akim', '/webui/bbui/assets/index-abc.js');
      expect(asset.status).toBe(200);
      expect(asset.headers['cache-control']).toBe('private, max-age=31536000, immutable');
      const config = await as('akim', '/webui/bbui/config.json');
      expect(textOf(config)).toBe('{"clusterName":"zephyr"}');
    });

    it("gives the app's page for its own /metrics, /healthz and /readyz", async () => {
      const page = (await as('akim', '/webui/bbui/')).body;
      for (const name of ['metrics', 'healthz', 'readyz']) {
        expect((await as('akim', `/webui/bbui/${name}`)).body).toEqual(page);
      }
    });

    it('refuses a write with a 405 and no audit line', async () => {
      const res = await as('alice', '/webui/bbui/', { method: 'POST', headers: JSON_TYPE });
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('GET, HEAD');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('Method not allowed\n');
      expect(audits).toEqual([]);
    });
  });

  describe('the API', () => {
    const NO_VISIT = '{"user":"akim","role":"viewer","last_visit":null}';
    const STATUS = '{"version":"0.5.0","schema":2,"engine":"sqlite","worker":null}';

    it('tells how the worker does, with its gaps of the last 7 days', async () => {
      const gapsSince = vi.fn(async () => [{ from: 1, to: 2 }]);
      const row = { holder: 'here' as string | null, heartbeatAt: NOW };
      const state: WorkerState = { leader: true, lastTick: null, fault: null };
      await start('/webui/bbui/', {
        repository: { ...REPOSITORY, gapsSince, worker: async () => row },
        worker: { state: () => state, wake: () => {} },
      });
      const worker = async () => {
        const res = await as('akim', '/webui/bbui/api/v1/status');
        return (JSON.parse(textOf(res)) as { worker: unknown }).worker;
      };
      const none = { fault: null, fault_since: null };
      const first = { running: true, leader: true, last_tick: null, gaps_7d: 1, ...none };
      expect(await worker()).toEqual(first);
      expect(gapsSince).toHaveBeenCalledWith(NOW - 7 * 24 * 3_600_000);
      Object.assign(state, {
        leader: false,
        lastTick: NOW,
        fault: { why: 'why', since: NOW - 1000 },
      });
      expect(await worker()).toEqual({
        leader: false,
        last_tick: new Date(NOW).toISOString(),
        // Another server does the work.
        running: true,
        gaps_7d: 1,
        fault: 'why',
        fault_since: new Date(NOW - 1000).toISOString(),
      });
      row.holder = null;
      expect(await worker()).toMatchObject({ running: false });
      // The worker may be what somebody looks for when the database is down.
      gapsSince.mockRejectedValue(new Outage('gone'));
      expect(await worker()).toMatchObject({ running: null, gaps_7d: null, fault: 'why' });
      // A fault of BBUI is not an outage.
      gapsSince.mockRejectedValue(new Error('no such table'));
      expect((await as('akim', '/webui/bbui/api/v1/status')).status).toBe(500);
    });

    it.each([
      ['me', NO_VISIT],
      ['status', STATUS],
    ])('gives api/v1/%s to a viewer', async (name, body) => {
      await start('/webui/bbui/');
      const res = await as('akim', `/webui/bbui/api/v1/${name}?x=1`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/json');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe(body);
      const head = await as('akim', `/webui/bbui/api/v1/${name}`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers['content-length']).toBe(`${res.body.length}`);
      expect(head.body.length).toBe(0);
    });

    it("says when the user's last visit was", async () => {
      const lastVisit = vi.fn(async () => 1_766_000_000_000);
      await start('/webui/bbui/', { repository: { ...REPOSITORY, lastVisit } });
      expect(textOf(await as('akim', '/webui/bbui/api/v1/me'))).toBe(
        '{"user":"akim","role":"viewer","last_visit":"2025-12-17T19:33:20.000Z"}'
      );
      expect(lastVisit.mock.calls).toEqual([['akim']]);
    });

    it('says who is logged in without the database', async () => {
      const lastVisit = () => Promise.reject(new Error('gone'));
      await start('/webui/bbui/', { repository: { ...REPOSITORY, lastVisit } });
      const res = await as('akim', '/webui/bbui/api/v1/me');
      expect(res.status).toBe(200);
      expect(textOf(res)).toBe('{"user":"akim","role":"viewer"}');
      // The repository says it, once: every open page asks each minute.
      expect(logs).toEqual([]);
    });

    it.each(['me', 'status'])('takes no write on api/v1/%s', async (name) => {
      await start('/webui/bbui/');
      const options = { method: 'POST', headers: JSON_TYPE };
      const res = await as('alice', `/webui/bbui/api/v1/${name}`, options);
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('GET, HEAD');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('{"error":"Method not allowed"}');
      expect(audits).toEqual([]);
    });

    it.each(['api/v1/nope', 'api/', 'api/v1/me/'])('404s %s in JSON', async (path) => {
      await start('/webui/bbui/');
      const res = await as('alice', `/webui/bbui/${path}`);
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toBe('application/json');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('{"error":"Not found"}');
    });
  });

  describe('the store', () => {
    const NOTES = '/webui/bbui/api/v1/notes';
    const NOTE = '{"hosts":"c017","text":"Fan noisy"}';
    const TOO_LONG = '{"error":"The body is over 1048576 bytes."}';

    const note: StoreEntry = {
      id: 'n-412',
      kind: 'note',
      hosts: ['c017'],
      action: null,
      text: 'Fan noisy',
      part: null,
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW,
    };
    let addNote: ReturnType<typeof vi.fn<ServerStore['addNote']>>;

    const serve = (store: Partial<ServerStore> = {}) =>
      start('/webui/bbui/', { store: { addNote, ...store } as ServerStore });
    const write = (user: string, body = NOTE, headers: Record<string, string> = {}) =>
      as(user, NOTES, { method: 'POST', headers: { ...JSON_TYPE, ...headers }, body });
    /** The head of a write by jdoe, for a bare socket. */
    const head = (more: string) =>
      `POST ${NOTES} HTTP/1.1\r\nAuthorization: ${login('jdoe').Authorization}\r\n` +
      `Content-Type: application/json\r\n${more}`;

    beforeEach(() => {
      addNote = vi.fn(async () => note);
    });

    it('takes a write, whose author is the login, and prints its line', async () => {
      await serve();
      const res = await write('jdoe', NOTE, { 'X-BlueBanquise-Job': 'a1' });
      expect(res.status).toBe(201);
      expect(res.headers['content-type']).toBe('application/json');
      expectOwnHeaders(res);
      expect(JSON.parse(textOf(res))).toMatchObject({ id: 'n-412', author: 'jdoe' });
      const who = { user: 'jdoe', role: 'operator', authorization: login('jdoe').Authorization };
      expect(addNote.mock.calls).toEqual([[who, ['c017'], 'Fan noisy']]);
      expect(audits).toEqual([
        'AUDIT user="jdoe" pack="bbui" action="note.add" hosts="c017" result="ok" job="a1" message="n-412, 9 characters"',
      ]);
      expect(await metricsText()).toContain('bbui_http_requests_total{route="api",code="201"} 1\n');
    });

    it('refuses in this order: login, JSON, level, path, method, body', async () => {
      await serve();
      const options = { method: 'POST', body: '{' };
      expect((await send(server, NOTES, { ...options, headers: FORM_TYPE })).status).toBe(401);
      expect((await as('akim', NOTES, { ...options, headers: FORM_TYPE })).status).toBe(415);
      const refused = await as('akim', NOTES, { ...options, headers: JSON_TYPE });
      expect(refused.status).toBe(403);
      expect(textOf(refused)).toBe('{"error":"operator level needed, akim is viewer"}');
      const json = { ...options, headers: JSON_TYPE };
      expect((await as('jdoe', '/webui/bbui/api/v1/nope', json)).status).toBe(404);
      expect((await as('jdoe', '/webui/bbui/api/v1/hosts/a%2Fb/logbook', json)).status).toBe(404);
      const wrong = await as('jdoe', NOTES, { ...json, method: 'PUT' });
      expect(wrong.status).toBe(405);
      expect(wrong.headers.allow).toBe('POST');
      const bad = await as('jdoe', NOTES, json);
      expect(bad.status).toBe(400);
      expect(textOf(bad)).toBe('{"error":"The body is not valid JSON."}');
      expect(addNote).not.toHaveBeenCalled();
      // The two refused writes alone, as before.
      expect(audits.map((line) => /action="[^"]*"/.exec(line)?.[0])).toEqual(
        Array(2).fill('action="POST /api/v1/notes"')
      );
    });

    it('refuses a removal to an operator, with its line', async () => {
      const removeText = vi.fn<ServerStore['removeText']>();
      await serve({ removeText });
      const path = '/webui/bbui/api/v1/entries/n-412/redact';
      const body = '{"reason":"It held a password"}';
      const refused = await as('jdoe', path, { method: 'POST', headers: JSON_TYPE, body });
      expect(refused.status).toBe(403);
      expect(textOf(refused)).toBe('{"error":"admin level needed, jdoe is operator"}');
      expect(removeText).not.toHaveBeenCalled();
      expect(audits).toEqual([
        'AUDIT user="jdoe" pack="bbui" action="POST /api/v1/entries/n-412/redact" hosts="" result="refused" job="" message="admin level needed, jdoe is operator"',
      ]);
    });

    it('prints the line of a removal before it takes the bytes out, and answers after', async () => {
      const removeText = vi.fn<ServerStore['removeText']>(async () => ({
        ...note,
        text: '',
        removed: { by: 'alice', at: NOW, reason: 'It held a password' },
      }));
      let end = () => {};
      /** The lines printed when the clean-up starts: a kill during it must not cost the line. */
      let printed: string[] = [];
      const forgetRemoved = vi.fn<ServerStore['forgetRemoved']>(() => {
        printed = [...audits];
        return new Promise((resolve) => (end = resolve));
      });
      await serve({ removeText, forgetRemoved });
      const path = '/webui/bbui/api/v1/entries/n-412/redact';
      const body = '{"reason":"It held a password"}';
      let answered = false;
      const asked = as('alice', path, { method: 'POST', headers: JSON_TYPE, body });
      void asked.then(() => (answered = true));
      await vi.waitFor(() => expect(forgetRemoved).toHaveBeenCalledTimes(1));
      expect(printed).toEqual([expect.stringContaining('action="entry.redact"')]);
      expect(answered).toBe(false);
      end();
      expect((await asked).status).toBe(200);
      expect(audits).toHaveLength(1);
    });

    // A search is a POST that writes nothing: refused, it must not look like a refused write.
    it.each([
      ['journal/search', '{}'],
      ['thread/search', '{"hosts":"c017","since":"2026-12-24T09:00:00Z"}'],
      ['records/search', '{"hosts":"c017"}'],
    ])('a refused %s has no audit line, a refused note has one', async (path, body) => {
      await serve();
      const search = (user: string, headers: Record<string, string>) =>
        as(user, `/webui/bbui/api/v1/${path}`, { method: 'POST', headers, body });
      const refused = await search('akim', JSON_TYPE);
      expect(refused.status).toBe(403);
      expect(textOf(refused)).toBe('{"error":"operator level needed, akim is viewer"}');
      for (const user of ['akim', 'jdoe']) {
        const res = await search(user, FORM_TYPE);
        expect(res.status).toBe(415);
        expect(textOf(res)).toBe(JSON.stringify({ error: NOT_JSON }));
      }
      expect(audits).toEqual([]);
      expect(logs).toEqual([
        `POST /api/v1/${path} refused to akim: operator level needed, user is viewer`,
      ]);
      expect((await write('akim')).status).toBe(403);
      expect(audits).toEqual([expect.stringContaining('action="POST /api/v1/notes"')]);
    });

    it('answers a search, with no audit line', async () => {
      const page = { entries: [], total: 0, authors: ['jdoe'] };
      await serve({ journal: async () => page });
      const path = '/webui/bbui/api/v1/journal/search';
      const res = await as('jdoe', path, { method: 'POST', headers: JSON_TYPE, body: '{}' });
      expect(res.status).toBe(200);
      expect(JSON.parse(textOf(res))).toEqual(page);
      expect([audits, logs]).toEqual([[], []]);
    });

    it('answers a refused login before the body comes', async () => {
      await serve();
      const socket = await raw(
        `POST ${NOTES} HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 1000`
      );
      const [data] = (await once(socket, 'data')) as [Buffer];
      expect(data.toString()).toMatch(/^HTTP\/1\.1 401 /);
      socket.destroy();
    });

    it('a refusal of the store has its status and its sentence, and no line', async () => {
      addNote.mockRejectedValue(new StoreError('unknown', 'c999 is not in the inventory'));
      await serve();
      const res = await write('jdoe');
      expect(res.status).toBe(404);
      expect(textOf(res)).toBe('{"error":"c999 is not in the inventory"}');
      expect([audits, logs]).toEqual([[], []]);
    });

    it('a bug is a 500 and one line, without what was typed', async () => {
      const detail = 'Failing row contains (Fan noisy)';
      addNote.mockRejectedValue(Object.assign(new Error('null value'), { detail }));
      await serve();
      expect((await write('jdoe')).status).toBe(500);
      expect(logs).toEqual(['POST /api/v1/notes failed: Error: null value']);
      expect(audits).toEqual([]);
    });

    it('gives the board with its tag, then a 304 with neither type nor length', async () => {
      const board = vi.fn(async () => ({ revision: 7 }));
      await serve({ board, revision: async () => 7 } as unknown as Partial<ServerStore>);
      const path = '/webui/bbui/api/v1/board?today=2026-12-24T00:00:00Z';
      const res = await as('akim', path);
      expect(res.status).toBe(200);
      const etag = res.headers.etag!;
      expect(etag).toBe(`"7-2026-12-24T00:00:00.000Z-akim-viewer-${NOW / 60_000}"`);
      const head = await as('akim', path, { method: 'HEAD' });
      expect(head.headers).toMatchObject({ etag, 'content-length': `${res.body.length}` });
      expect(head.body.length).toBe(0);
      const same = await as('akim', path, { headers: { 'If-None-Match': etag } });
      expect(same.status).toBe(304);
      expect(same.headers.etag).toBe(etag);
      expect(same.headers['content-type']).toBeUndefined();
      expect(same.headers['content-length']).toBeUndefined();
      expectOwnHeaders(same);
      expect(board).toHaveBeenCalledTimes(2);
    });

    it('answers a 204 with nothing, and keeps the connection for the next request', async () => {
      await serve({ reportFirstSeen: async () => {} });
      const body = '{"at":"2026-12-24T09:30:00Z","keys":[]}';
      const res = await as('jdoe', '/webui/bbui/api/v1/first-seen', {
        method: 'PUT',
        headers: JSON_TYPE,
        body,
      });
      expect(res.status).toBe(204);
      expect(res.headers['content-type']).toBeUndefined();
      expect(res.headers['content-length']).toBeUndefined();
      expect(res.headers.connection).not.toBe('close');
      expectOwnHeaders(res);
    });

    it.each([
      ['with its length', false],
      ['in chunks', true],
    ])('a client still sending 8 MB %s reads the 413 whole, then the close', async (_, chunked) => {
      await serve();
      const part = Buffer.alloc(64 * 1024, 'x');
      const parts = 128;
      const socket = await raw(
        head(chunked ? 'Transfer-Encoding: chunked' : `Content-Length: ${part.length * parts}`)
      );
      const errors: unknown[] = [];
      socket.on('error', (error) => errors.push(error));
      const got: Buffer[] = [];
      socket.on('data', (data: Buffer) => got.push(data));
      const ended = once(socket, 'end');
      for (let sent = 0; sent < parts; sent += 1) {
        const chunk = chunked
          ? Buffer.concat([
              Buffer.from(`${part.length.toString(16)}\r\n`),
              part,
              Buffer.from('\r\n'),
            ])
          : part;
        await new Promise((next) => socket.write(chunk, next));
      }
      if (chunked) socket.write('0\r\n\r\n');
      await ended;
      const answer = Buffer.concat(got).toString();
      expect(answer).toMatch(/^HTTP\/1\.1 413 /);
      expect(answer).toMatch(/\r\nConnection: close\r\n/);
      expect(answer.endsWith(TOO_LONG)).toBe(true);
      expect(errors).toEqual([]);
      expect(addNote).not.toHaveBeenCalled();
      expect([audits, logs]).toEqual([[], []]);
    });

    it('sends the 413 before the body, and does not wait for ever for the rest', async () => {
      await serve();
      const socket = await raw(head('Content-Length: 1048577'));
      const ended = once(socket, 'end');
      const [data] = (await once(socket, 'data')) as [Buffer];
      expect(data.toString().endsWith(TOO_LONG)).toBe(true);
      await ended;
    });

    it('takes a body of 1 MiB', async () => {
      await serve();
      const body = NOTE.padEnd(1_048_576);
      expect((await write('jdoe', body)).status).toBe(201);
      expect((await write('jdoe', `${body} `)).status).toBe(413);
    });

    it('a body cut halfway writes, logs and counts nothing', async () => {
      await serve();
      const closed = new Promise<void>((resolve) =>
        server.once('request', (_req, res) => res.once('close', resolve))
      );
      const reading = new Promise<void>((resolve) =>
        server.once('request', (req) => req.once('resume', resolve))
      );
      const socket = await raw(head('Content-Length: 1000'));
      socket.write(NOTE);
      await reading;
      socket.destroy();
      await closed;
      expect(await metricsText()).not.toContain('route="api"');
      expect(addNote).not.toHaveBeenCalled();
      expect([audits, logs]).toEqual([[], []]);
    });

    it('a write whose reader has left still has its line', async () => {
      let give = () => {};
      addNote.mockImplementation(() => new Promise((resolve) => (give = () => resolve(note))));
      await serve();
      const closed = new Promise<void>((resolve) =>
        server.once('request', (_req, res) => res.once('close', resolve))
      );
      const socket = await raw(head(`Content-Length: ${NOTE.length}`));
      socket.write(NOTE);
      await vi.waitFor(() => expect(addNote).toHaveBeenCalled());
      socket.destroy();
      await closed;
      give();
      await vi.waitFor(() => expect(audits).toHaveLength(1));
      expect(audits[0]).toContain('result="ok"');
      expect(await metricsText()).not.toContain('route="api"');
      expect(logs).toEqual([]);
    });

    it.each([
      ['ends', () => note, 'result="ok"', []],
      [
        'fails',
        () => Promise.reject(new Error('null value')),
        undefined,
        ['POST /api/v1/notes failed: Error: null value'],
      ],
    ])('is idle once a write whose reader has left %s', async (_, end, line, logged) => {
      const writes: ((entry: StoreEntry | Promise<StoreEntry>) => void)[] = [];
      addNote.mockImplementation(() => new Promise((resolve) => writes.push(resolve)));
      await serve();
      await idle();
      const closed = new Promise<void>((resolve) =>
        server.once('request', (_req, res) => res.once('close', resolve))
      );
      const socket = await raw(head(`Content-Length: ${NOTE.length}`));
      socket.write(NOTE);
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      const other = write('jdoe');
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      socket.destroy();
      await closed;
      let isIdle = false;
      const waiting = idle().then(() => (isIdle = true));
      // One of the two has ended, and its answer has come: the other still counts.
      writes[1]!(note);
      expect((await other).status).toBe(201);
      expect(isIdle).toBe(false);
      audits = [];
      writes[0]!(end());
      await waiting;
      // Its line is out: nothing of it is left to do.
      expect(audits).toEqual(line === undefined ? [] : [expect.stringContaining(line)]);
      expect(logs).toEqual(logged);
    });
  });

  describe('the relay', () => {
    it('forwards a path of the list, with its query as it came', async () => {
      await start('/webui/bbui/');
      const res = await as('akim', `${QUERY}?query=up%7Bhost%3D%22c017%22%7D&x=a+b?`);
      expect(res.status).toBe(200);
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('{"status":"success"}');
      await as('akim', QUERY);
      expect(asked).toMatchObject([
        {
          tool: 'prometheus',
          path: 'api/v1/query',
          query: 'query=up%7Bhost%3D%22c017%22%7D&x=a+b?',
        },
        { tool: 'prometheus', path: 'api/v1/query', query: '' },
      ]);
      const text = await metricsText();
      expect(text).toContain('bbui_relay_requests_total{tool="prometheus",code="200"} 2\n');
      expect(text).toContain('bbui_http_requests_total{route="relay",code="200"} 2\n');
    });

    it('says who reads', async () => {
      await start('/webui/bbui/');
      for (const user of ['akim', 'jdoe']) await as(user, QUERY);
      expect(asked.map(({ reader }) => reader)).toEqual(['viewer', 'operator']);
    });

    it('drops a fragment', async () => {
      await start('/webui/bbui/');
      const socket = await raw(
        `GET ${QUERY}?query=up#x?y HTTP/1.1\r\nAuthorization: ${login('akim').Authorization}`
      );
      await once(socket, 'data');
      expect(asked).toMatchObject([{ path: 'api/v1/query', query: 'query=up' }]);
      socket.destroy();
    });

    it("sends the tool's failure and counts it", async () => {
      await start('/webui/bbui/', {
        relay: async () => answerOf('{"error":"Prometheus does not answer"}', 502),
      });
      const res = await as('akim', QUERY);
      expect(res.status).toBe(502);
      expect(textOf(res)).toBe('{"error":"Prometheus does not answer"}');
      expect(await metricsText()).toContain(
        'bbui_relay_requests_total{tool="prometheus",code="502"} 1\n'
      );
    });

    it('asks for the level of the path', async () => {
      await start('/webui/bbui/');
      const refused = await as('akim', LOKI);
      expect(refused.status).toBe(403);
      expect(refused.headers['content-type']).toBe('application/json');
      expectOwnHeaders(refused);
      expect(textOf(refused)).toBe('{"error":"operator level needed, akim is viewer"}');
      // A refused read is logged, not audited, as in the packs.
      expect(audits).toEqual([]);
      expect(logs).toEqual([
        'GET /relay/loki/loki/api/v1/query_range refused to akim: operator level needed, user is viewer',
      ]);
      expect(asked).toEqual([]);
      expect((await as('jdoe', LOKI)).status).toBe(200);
      expect(asked).toMatchObject([{ tool: 'loki' }]);
    });

    it.each(['loki/loki/api/v1/query', 'prometheus/api/v1/%71uery', 'nope/api/v1/query', ''])(
      '404s "%s", off the list, for every level and method',
      async (path) => {
        await start('/webui/bbui/');
        for (const user of ['akim', 'jdoe']) {
          for (const method of ['GET', 'POST']) {
            const options = { method, headers: JSON_TYPE };
            const res = await as(user, `/webui/bbui/relay/${path}`, options);
            expect(res.status).toBe(404);
            expectOwnHeaders(res);
            expect(textOf(res)).toBe('{"error":"Not found"}');
          }
        }
        expect(asked).toEqual([]);
      }
    );

    it('takes GET only', async () => {
      await start('/webui/bbui/');
      for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
        const res = await as('jdoe', QUERY, { method, headers: JSON_TYPE });
        expect(res.status).toBe(405);
        expect(res.headers.allow).toBe('GET');
        expectOwnHeaders(res);
        expect(textOf(res)).toBe(method === 'HEAD' ? '' : '{"error":"Method not allowed"}');
      }
      expect(asked).toEqual([]);
      expect(audits).toEqual([]);
    });

    it('stops the request of a reader who leaves, and counts nothing', async () => {
      let give = (_answer: RelayAnswer) => {};
      const answer = new Promise<RelayAnswer>((resolve) => (give = resolve));
      await start('/webui/bbui/', { relay: () => answer });
      const socket = await raw(
        `GET ${QUERY} HTTP/1.1\r\nAuthorization: ${login('akim').Authorization}`
      );
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      const { signal } = asked[0]!;
      expect(signal.aborted).toBe(false);
      socket.destroy();
      await vi.waitFor(() => expect(signal.aborted).toBe(true));
      give(answerOf('{"error":"Prometheus does not answer"}', 502));
      const text = await metricsText();
      expect(text).not.toContain('bbui_relay_requests_total');
      expect(text).not.toContain('route="relay"');
      expect(logs).toEqual([]);
    });

    it('asks nothing for a reader who left during the login', async () => {
      let pass = (_ok: boolean) => {};
      let checks = 0;
      await start('/webui/bbui/', {
        verify: () => {
          checks += 1;
          return new Promise((resolve) => (pass = resolve));
        },
      });
      const closed = new Promise<void>((resolve) =>
        server.once('request', (_req, res) => res.once('close', resolve))
      );
      const socket = await raw(
        `GET ${QUERY} HTTP/1.1\r\nAuthorization: ${login('akim').Authorization}`
      );
      await vi.waitFor(() => expect(checks).toBe(1));
      socket.destroy();
      await closed;
      pass(true);
      await metricsText();
      expect(asked).toEqual([]);
    });

    it('leaves the signal alone once the answer has ended', async () => {
      await start('/webui/bbui/');
      const closed = new Promise<void>((resolve) =>
        server.once('request', (_req, res) => res.once('close', resolve))
      );
      await as('akim', QUERY);
      await closed;
      expect(asked[0]!.signal.aborted).toBe(false);
    });
  });

  describe('a refused write', () => {
    beforeEach(() => start('/webui/bbui/'));

    it('is audited when it is not JSON', async () => {
      const res = await as('jdoe', `${QUERY}?query=s3cret`, {
        method: 'POST',
        headers: FORM_TYPE,
        body: 'query=up',
      });
      expect(res.status).toBe(415);
      expect(res.headers['content-type']).toBe('application/json');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe(JSON.stringify({ error: NOT_JSON }));
      expect(audits).toEqual([
        `AUDIT user="jdoe" pack="bbui" action="POST /relay/prometheus/api/v1/query" hosts="" result="refused" job="" message="${NOT_JSON}"`,
      ]);
      expect(asked).toEqual([]);
    });

    it('is audited when the level is too low', async () => {
      const res = await as('akim', LOKI, { method: 'POST', headers: JSON_TYPE });
      expect(res.status).toBe(403);
      expect(audits).toEqual([
        'AUDIT user="akim" pack="bbui" action="POST /relay/loki/loki/api/v1/query_range" hosts="" result="refused" job="" message="operator level needed, akim is viewer"',
      ]);
    });

    it('is audited on any path under the base', async () => {
      for (const path of ['', 'api/v1/me', 'api/v1/nope']) {
        await as('jdoe', `/webui/bbui/${path}`, { method: 'POST', headers: FORM_TYPE });
      }
      expect(audits.map((line) => /action="[^"]*"/.exec(line)?.[0])).toEqual([
        'action="POST /"',
        'action="POST /api/v1/me"',
        'action="POST /api/v1/nope"',
      ]);
    });

    it('gives its job to the line, which stays one line of ASCII', async () => {
      const headers = { ...FORM_TYPE, 'X-BlueBanquise-Job': 'a1" result="ok\u0085é' };
      await as('jdoe', QUERY, { method: 'POST', headers });
      expect(audits).toHaveLength(1);
      expect(audits[0]).toContain(' job="a1\\" result=\\"ok\\u0085\\u00e9" ');
    });

    it('leaves no line without a login', async () => {
      const res = await send(server, QUERY, { method: 'POST', headers: FORM_TYPE, body: 'x=1' });
      expect(res.status).toBe(401);
      expect(audits).toEqual([]);
    });
  });

  describe('/readyz without the database', () => {
    beforeEach(() => {
      const check = () => Promise.reject(new Error('gone'));
      return start('/webui/bbui/', { repository: { ...REPOSITORY, check } });
    });

    it('is a 503', async () => {
      const res = await send(server, '/readyz');
      expect(res.status).toBe(503);
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('the database does not answer\n');
      expect(logs).toEqual([]);
      expect((await send(server, '/healthz')).status).toBe(200);
    });

    it('names users.yml first when it is broken too', async () => {
      writeFileSync(usersFile, 'users: [');
      const res = await send(server, '/readyz');
      expect(res.status).toBe(503);
      expect(textOf(res)).toBe('users.yml cannot be read\n');
    });
  });

  describe('outside the base path', () => {
    beforeEach(() => start('/webui/bbui/'));

    it('answers /healthz, /readyz and /metrics with no login', async () => {
      for (const path of ['/healthz', '/readyz']) {
        const res = await send(server, path);
        expect(res.status).toBe(200);
        expectOwnHeaders(res);
        expect(textOf(res)).toBe('ok\n');
        expect((await send(server, path, { method: 'HEAD' })).status).toBe(200);
      }
      const metrics = await send(server, '/metrics');
      expect(metrics.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
      expect(textOf(metrics)).toContain('bbui_http_requests_total{route="readyz",code="200"} 2\n');
    });

    it.each(['/healthz', '/readyz', '/metrics'])('reads %s only', async (path) => {
      const res = await send(server, path, { method: 'POST' });
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('GET, HEAD');
    });

    it('is ready while users.yml can be read', async () => {
      rmSync(usersFile);
      const gone = await send(server, '/readyz');
      expect(gone.status).toBe(503);
      expectOwnHeaders(gone);
      expect(textOf(gone)).toBe('users.yml cannot be read\n');
      expect((await send(server, '/healthz')).status).toBe(200);
      copyFileSync(FIXTURES, usersFile);
      expect((await send(server, '/readyz')).status).toBe(200);
    });

    it('redirects to the base path, and 404s the rest with no login', async () => {
      const res = await send(server, '/webui/bbui?tab=1');
      expect(res.status).toBe(301);
      expect(res.headers.location).toBe('/webui/bbui/?tab=1');
      for (const path of ['/', '/hosts/c017', '/webui/bbuix', '//evil.example/webui/bbui/']) {
        const gone = await send(server, path);
        expect(gone.status).toBe(404);
        expect(gone.headers['www-authenticate']).toBeUndefined();
      }
    });

    it('refuses the absolute form', async () => {
      const socket = await raw('GET http://evil.example/webui/bbui/ HTTP/1.1');
      const [data] = (await once(socket, 'data')) as [Buffer];
      expect(data.toString()).toMatch(/^HTTP\/1\.1 400 /);
      socket.destroy();
    });
  });

  describe('a failure', () => {
    it('is a 500 and one line without the query, and the next request is served', async () => {
      let broken = true;
      await start('/webui/bbui/', {
        relay: async () => {
          if (broken) throw new TypeError('no jobs\n  here');
          return answerOf('{}');
        },
      });
      const res = await as('akim', `${QUERY}?query=s3cret`);
      expect(res.status).toBe(500);
      expect(res.headers['content-type']).toBe('application/json');
      expectOwnHeaders(res);
      expect(textOf(res)).toBe('{"error":"BBUI had an internal error"}');
      expect(logs).toEqual(['GET /relay/prometheus/api/v1/query failed: TypeError: no jobs here']);
      broken = false;
      expect((await as('akim', QUERY)).status).toBe(200);
      expect(await metricsText()).toContain(
        'bbui_http_requests_total{route="relay",code="500"} 1\n'
      );
    });

    it('lets nobody in when the login check throws', async () => {
      await start('/webui/bbui/', { verify: () => Promise.reject(new Error('no threads')) });
      const res = await as('alice', '/webui/bbui/');
      expect(res.status).toBe(500);
      expect(textOf(res)).toBe('{"error":"BBUI had an internal error"}');
      expect(logs).toEqual(['GET / failed: Error: no threads']);
      expect((await send(server, '/healthz')).status).toBe(200);
    });

    it('covers what throws at once, outside the base path too', async () => {
      const metrics = createMetrics();
      const render = vi.spyOn(metrics, 'render').mockImplementationOnce(() => {
        throw new Error('no metrics');
      });
      await start('/webui/bbui/', { metrics });
      expect((await send(server, '/metrics')).status).toBe(500);
      expect(logs).toEqual(['GET /metrics failed: Error: no metrics']);
      expect((await send(server, '/metrics')).status).toBe(200);
      expect(render).toHaveBeenCalledTimes(2);
    });

    it('cuts the connection of an answer that has begun', async () => {
      const metrics = createMetrics();
      vi.spyOn(metrics, 'count').mockImplementationOnce(() => {
        throw new Error('no counter');
      });
      await start('/webui/bbui/', { metrics });
      await expect(as('akim', '/webui/bbui/')).rejects.toThrow('socket hang up');
      expect(logs).toEqual(['GET / failed: Error: no counter']);
      expect((await as('akim', '/webui/bbui/')).status).toBe(200);
    });
  });
});

describe('under /', () => {
  beforeEach(() => start('/'));

  it('keeps /healthz, /readyz and /metrics open, and the rest behind the login', async () => {
    for (const path of ['/healthz', '/readyz', '/metrics']) {
      expect((await send(server, path)).status).toBe(200);
    }
    const paths = ['/', '/config.json', '/api/v1/me', '/relay/prometheus/api/v1/query'];
    for (const path of [...paths, '//evil.example/']) {
      expect((await send(server, path)).status).toBe(401);
      const res = await as('akim', path);
      expect(res.status).toBe(200);
      expect(res.headers.location).toBeUndefined();
    }
    expect(asked).toMatchObject([{ tool: 'prometheus', path: 'api/v1/query' }]);
  });
});
