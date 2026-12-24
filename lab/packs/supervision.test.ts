import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { SupervisionClient } from './supervision.ts';

const event = (number: number) => ({ number, kind: 'Error' });
let events: { number: number; kind: string }[];
let server: Server;
let got: string[];
let c: SupervisionClient;

beforeEach(async () => {
  events = [event(1), event(2)];
  got = [];
  const hosts = ['c001', 'c002'].map((host) => ({ host, state: 'ok' }));
  const answers: Record<string, () => unknown> = {
    'GET /api/hosts': () => ({ counts: { ok: 2 }, hosts }),
    'GET /api/hosts/c001': () => ({ summary: { host: 'c001' } }),
    'GET /api/hosts/c001/events': () => ({ events }),
    'GET /api/summary': () => ({ hosts: { c001: {}, c002: {} } }),
    'GET /api/jobs/j1': () => ({ state: 'failed', message: 'c001: failed: x' }),
  };
  server = createServer((req, res) => {
    const call = `${req.method} ${req.url}`;
    got.push(call);
    if (call === 'GET /metrics') {
      res.end('x{host="c001"} 1\nx{host="c002"} 0\n');
      return;
    }
    const probe = call === 'POST /api/hosts/c001/probe';
    res.writeHead(probe ? 202 : 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(probe ? { job: 'j1' } : answers[call]()));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  c = new SupervisionClient('real', base, `${base}/metrics`);
});
afterEach(() => new Promise((done) => server.close(done)));

const bodyOf = (name: string) => c.seen.find((seen) => seen.case === name)?.body;

it('probes with no mark and no record, and gives the end of the job', async () => {
  expect(await c.probe('c001')).toEqual({ state: 'failed', message: 'c001: failed: x' });
  expect(c.seen).toEqual([]);
  expect(got).toEqual(['POST /api/hosts/c001/probe', 'GET /api/jobs/j1']);
});

it('records what the host answers, and only its own entries', async () => {
  await c.read('healthy', 'c001');
  expect(c.seen.map(({ case: name, part }) => `${name} ${part}`)).toEqual([
    'healthy/host answer',
    'healthy/events events',
    'healthy/summary answer',
    'healthy/hosts answer',
    'healthy/exporter series',
  ]);
  expect(bodyOf('healthy/hosts')).toEqual({
    counts: { ok: 2 },
    hosts: [{ host: 'c001', state: 'ok' }],
  });
  expect(bodyOf('healthy/summary')).toEqual({ hosts: { c001: {} } });
  expect(bodyOf('healthy/exporter')).toEqual({ 'x{host="<host>"}': '1' });
});

it('gives the events alone when asked', async () => {
  await c.read('starting-events', 'c001', 'events');
  expect(c.seen.map((seen) => seen.case)).toEqual(['starting-events/events']);
});

it('gives the events since forgetEvents, and all of them after rememberEvents', async () => {
  await c.read('a', 'c001');
  expect(bodyOf('a/events')).toEqual(events);
  await c.forgetEvents('c001');
  events = [...events, event(3)];
  await c.read('b', 'c001');
  expect(bodyOf('b/events')).toEqual([event(3)]);
  c.rememberEvents();
  await c.read('c', 'c001');
  expect(bodyOf('c/events')).toEqual(events);
});
