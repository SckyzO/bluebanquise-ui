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

const client = () => new Client('real', base);

describe('text', () => {
  it('gives a page whole, where an answer keeps its start', async () => {
    const page = 'x'.repeat(5000);
    handler = (_req, res) => void res.writeHead(200, { 'Content-Type': 'text/html' }).end(page);
    const c = client();
    expect(await c.text('/')).toBe(page);
    expect(c.seen).toEqual([]);
    expect(got).toEqual(['GET /']);
  });

  it('rejects another status than 200', async () => {
    handler = (_req, res) => json(res, 503, {});
    await expect(client().text('/static/x.js')).rejects.toThrow('GET /static/x.js: 503');
  });
});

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
      'POST /api/mark [case:healthy/probe] form',
      'POST /api/hosts/c001/probe',
      'GET /api/jobs/j1',
      'GET /api/jobs/j1',
      'GET /api/jobs/j1',
      'POST /api/mark [case:] form',
    ]);
    expect(c.seen.map(({ part, body }) => ({ part, body }))).toEqual([
      { part: 'answer', body: { job: 'j1' } },
      { part: 'job', body: { job: 'j1', state: 'success' } },
    ]);
  });

  it('gives the path the host and what this side has given, and the body the host', async () => {
    const bodies: string[] = [];
    handler = (_req, res, body) => {
      bodies.push(body);
      json(res, 200, { offset: 42 });
    };
    const c = client();
    await c.run('console/first', 'g001', { ...get, path: (host) => `/api/hosts/${host}/console` });
    await c.run('console/next', 'g001', {
      ...get,
      path: (host, seen) => {
        const { offset } = seen.at(-1)!.body as { offset: number };
        return `/api/hosts/${host}/console?offset=${offset}`;
      },
    });
    await c.run('power/on', 'c002', {
      method: 'POST',
      path: () => '/api/power',
      jsonOf: (host) => ({ action: 'on', hosts: host }),
      status: 200,
    });
    expect(got).toEqual([
      'GET /api/hosts/g001/console',
      'GET /api/hosts/g001/console?offset=42',
      'POST /api/mark [case:power/on] form',
      'POST /api/power',
      'POST /api/mark [case:] form',
    ]);
    expect(bodies).toEqual(['', '', '{"action":"on","hosts":"c002"}']);
  });

  it('records what the step keeps of the body, and all of an answer with another status', async () => {
    let status = 202;
    handler = (req, res) => {
      if (req.method === 'POST') json(res, status, { job: 'j1', hosts: 'c001', other: 1 });
      else json(res, 200, { state: 'success' });
    };
    const kept: Step = {
      ...probe,
      keep: (body, host) => ({ [host]: (body as { hosts: string }).hosts }),
    };
    const c = client();
    // The job is followed all the same.
    await c.run('a/kept', 'c001', kept);
    status = 409;
    await c.run('a/refused', 'c001', kept);
    expect(c.seen.map(({ case: name, part, body }) => ({ name, part, body }))).toEqual([
      { name: 'a/kept', part: 'answer', body: { c001: 'c001' } },
      { name: 'a/kept', part: 'job', body: { state: 'success' } },
      { name: 'a/refused', part: 'answer', body: { job: 'j1', hosts: 'c001', other: 1 } },
    ]);
  });

  it('says which case a refused connection stopped', async () => {
    // A port that was free a moment ago. The low ones, fetch refuses by itself.
    const closed = createServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const { port } = closed.address() as AddressInfo;
    await new Promise((done) => closed.close(done));
    const c = new Client('real', `http://127.0.0.1:${port}`);
    await expect(c.run('healthy/host', 'c001', get)).rejects.toThrow(/healthy\/host.*ECONNREFUSED/);
  });
});

describe('what prepare uses', () => {
  it('writes, gets and follows a job with no mark and no record', async () => {
    handler = (req, res) => {
      if (req.url === '/api/jobs/j1')
        json(res, 200, { state: 'failed', message: 'c001: failed: x' });
      else if (req.method === 'POST') json(res, 202, { job: 'j1' });
      else json(res, 200, { state: 'on' });
    };
    const c = client();
    await c.write('c001', probe);
    expect(await c.get('c001', get)).toEqual({ state: 'on' });
    expect(await c.end('c001', 'j1')).toEqual({ state: 'failed', message: 'c001: failed: x' });
    expect(c.seen).toEqual([]);
    expect(got).toEqual(['POST /api/hosts/c001/probe', 'GET /api/hosts/c001', 'GET /api/jobs/j1']);
  });

  it('rejects a write that does not give its status', async () => {
    handler = (_req, res) => json(res, 409, { error: 'not in maintenance' });
    await expect(client().write('c001', { ...probe, status: 200 })).rejects.toThrow(
      /409.*not in maintenance/
    );
  });
});
