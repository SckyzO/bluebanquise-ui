import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, type Step } from './client.ts';

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let server: Server;
let base: string;
let handler: Handler;
/** What the server got: the method, the path, the job header and the kind of body. */
let got: string[];

const json = (res: ServerResponse, status: number, body: unknown, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const get: Step = { method: 'GET', path: (host) => `/api/hosts/${host}`, status: 200 };
const probe: Step = {
  method: 'POST',
  path: (host) => `/api/hosts/${host}/probe`,
  json: {},
  status: 202,
  follow: true,
};

beforeEach(async () => {
  got = [];
  server = createServer(async (req, res) => {
    const body = await text(req);
    const form = req.headers['content-type'] === 'application/x-www-form-urlencoded';
    const job = req.headers['x-bluebanquise-job'];
    got.push(
      `${req.method} ${req.url}${job === undefined ? '' : ` [${String(job)}]`}${form ? ' form' : ''}`
    );
    if (form) json(res, 415, { error: 'JSON only' });
    else handler(req, res, body);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise((done) => server.close(done)));

const client = () => new Client('real', { base, exporter: `${base}/metrics` });

describe('run', () => {
  it('records the status, the body and the headers that are compared, and follows no redirect', async () => {
    handler = (_req, res) =>
      json(
        res,
        302,
        { a: 1 },
        { Location: '/webui/', 'X-Other': 'x', 'Cache-Control': 'no-cache' }
      );
    const c = client();
    await c.run('healthy/host', 'c001', { ...get, status: 302 });
    expect(c.seen).toEqual([
      {
        case: 'healthy/host',
        part: 'answer',
        host: 'c001',
        status: 302,
        headers: {
          'content-type': 'application/json',
          location: '/webui/',
          'cache-control': 'no-cache',
        },
        body: { a: 1 },
      },
    ]);
    expect(got).toEqual(['GET /api/hosts/c001']);
  });

  it('logs in as the step says', async () => {
    const logins: (string | undefined)[] = [];
    handler = (req, res) => {
      logins.push(req.headers.authorization);
      json(res, 200, {});
    };
    const c = client();
    await c.run('a/b', 'c001', get);
    await c.run('a/c', 'c001', { ...get, user: null });
    await c.run('a/d', 'c001', { ...get, user: 'akim', password: 'x' });
    const basic = (login: string) => `Basic ${Buffer.from(login).toString('base64')}`;
    expect(logins).toEqual([basic('jdoe:jdoe-lab'), undefined, basic('akim:x')]);
  });

  it('marks a write in the logs, before it and once its job is over', async () => {
    let asked = 0;
    handler = (req, res) => {
      if (req.method === 'POST') json(res, 202, { job: 'j1' });
      else json(res, 200, { job: 'j1', state: (asked += 1) < 3 ? 'running' : 'success' });
    };
    const c = client();
    await c.run('healthy/probe', 'c001', probe);
    expect(got).toEqual([
      'POST /api/hosts/c001/probe [case:healthy/probe] form',
      'POST /api/hosts/c001/probe',
      'GET /api/jobs/j1',
      'GET /api/jobs/j1',
      'GET /api/jobs/j1',
      'POST /api/hosts/c001/probe [case:] form',
    ]);
    expect(c.seen.map(({ part, body }) => ({ part, body }))).toEqual([
      { part: 'answer', body: { job: 'j1' } },
      { part: 'job', body: { job: 'j1', state: 'success' } },
    ]);
  });

  it('says which case a refused connection stopped', async () => {
    // A port that was free a moment ago. The low ones, fetch refuses by itself.
    const closed = createServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const { port } = closed.address() as AddressInfo;
    await new Promise((done) => closed.close(done));
    const c = new Client('real', { base: `http://127.0.0.1:${port}`, exporter: '' });
    await expect(c.run('healthy/host', 'c001', get)).rejects.toThrow(/healthy\/host.*ECONNREFUSED/);
  });
});

describe('what prepare uses', () => {
  it('writes and probes with no mark and no record', async () => {
    handler = (req, res) => {
      if (req.url === '/api/jobs/j1')
        json(res, 200, { state: 'failed', message: 'c001: failed: x' });
      else json(res, 202, { job: 'j1' });
    };
    const c = client();
    await c.write('c001', { ...probe, follow: undefined });
    expect(await c.probe('c001')).toMatchObject({ state: 'failed', message: 'c001: failed: x' });
    expect(c.seen).toEqual([]);
    expect(got.some((line) => line.includes('form'))).toBe(false);
  });

  it('rejects a write that does not give its status', async () => {
    handler = (_req, res) => json(res, 409, { error: 'not in maintenance' });
    await expect(client().write('c001', { ...probe, status: 200 })).rejects.toThrow(
      /409.*not in maintenance/
    );
  });
});

describe('read', () => {
  const event = (number: number) => ({ number, kind: 'Error' });
  let events: { number: number; kind: string }[];
  beforeEach(() => {
    events = [event(1), event(2)];
    handler = (req, res) => {
      const hosts = ['c001', 'c002'].map((host) => ({ host, state: 'ok' }));
      if (req.url === '/api/hosts/c001/events') json(res, 200, { events });
      else if (req.url === '/api/hosts') json(res, 200, { counts: { ok: 2 }, hosts });
      else if (req.url === '/api/summary') json(res, 200, { hosts: { c001: {}, c002: {} } });
      else if (req.url === '/metrics') {
        res.end('x{host="c001"} 1\nx{host="c002"} 0\n');
      } else json(res, 200, { summary: { host: 'c001' } });
    };
  });
  const bodyOf = (c: Client, name: string) => c.seen.find((seen) => seen.case === name)?.body;

  it('records what the host answers, and only its own entries', async () => {
    const c = client();
    await c.read('healthy', 'c001');
    expect(c.seen.map(({ case: name, part }) => `${name} ${part}`)).toEqual([
      'healthy/host answer',
      'healthy/events events',
      'healthy/summary answer',
      'healthy/hosts answer',
      'healthy/exporter series',
    ]);
    expect(bodyOf(c, 'healthy/hosts')).toEqual({
      counts: { ok: 2 },
      hosts: [{ host: 'c001', state: 'ok' }],
    });
    expect(bodyOf(c, 'healthy/summary')).toEqual({ hosts: { c001: {} } });
    expect(bodyOf(c, 'healthy/exporter')).toEqual({ 'x{host="<host>"}': '1' });
  });

  it('gives the events alone when asked', async () => {
    const c = client();
    await c.read('starting-events', 'c001', 'events');
    expect(c.seen.map((seen) => seen.case)).toEqual(['starting-events/events']);
  });

  it('gives the events since forgetEvents, and all of them after rememberEvents', async () => {
    const c = client();
    await c.read('a', 'c001');
    expect(bodyOf(c, 'a/events')).toEqual(events);
    await c.forgetEvents('c001');
    events = [...events, event(3)];
    await c.read('b', 'c001');
    expect(bodyOf(c, 'b/events')).toEqual([event(3)]);
    c.rememberEvents();
    await c.read('c', 'c001');
    expect(bodyOf(c, 'c/events')).toEqual(events);
  });
});
