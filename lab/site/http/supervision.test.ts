import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { send } from '../../../server/testing/http';
import { packJobs } from '../../../src/sim/serialize/jobs';
import {
  supervisionConfig,
  supervisionEvents,
  supervisionGroups,
  supervisionHosts,
  supervisionSummary,
} from '../../../src/sim/serialize/supervision';
import { advance, createWorld, stopPrometheus, type World } from '../../../src/sim/world';
import { createPackHandler, type PackDeps } from './pack';
import type { Route } from './router';
import { supervisionRoutes } from './supervision';
import { createProposed } from '../proposed';
import { createWorldRef } from '../world';
import { NOW, PASSWORDS, users, type Login } from './testing';

const FORM_MESSAGE =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';
const NO_REASON = 'A reason is needed (one line of text, at most 1000 characters)';

let w: World;
let log: string[];
let afterWrite: ReturnType<typeof vi.fn<() => void>>;
let server: Server;
const proposed = createProposed(true);

async function listen(over: Partial<PackDeps> = {}): Promise<Server> {
  const s = createServer(
    createPackHandler({
      pack: 'supervision',
      routes: () => supervisionRoutes(proposed),
      world: () => w,
      users,
      log: (line) => log.push(line),
      print: () => {},
      afterWrite,
      ...over,
    })
  );
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  return s;
}

function close(s: Server): Promise<void> {
  s.closeAllConnections();
  return new Promise((resolve) => s.close(() => resolve()));
}

beforeEach(async () => {
  w = createWorld(NOW);
  proposed.set(true);
  log = [];
  afterWrite = vi.fn();
  server = await listen();
});

afterEach(() => close(server));

type Call = {
  /** Logs in as this user. */
  as?: Login;
  /** Sent as a JSON body. */
  json?: unknown;
  /** Sent as it is, as JSON unless `type` says otherwise. */
  body?: string;
  type?: string;
  headers?: Record<string, string>;
  /** The whole path, for one outside the pack's prefix. */
  raw?: boolean;
};

// A request to the pack, under /webui/supervision/ unless `raw`.
async function call(method: string, path: string, opts: Call = {}) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.as) {
    const pair = `${opts.as}:${PASSWORDS[opts.as]}`;
    headers.Authorization = `Basic ${Buffer.from(pair).toString('base64')}`;
  }
  const body = opts.json !== undefined ? JSON.stringify(opts.json) : opts.body;
  if (body !== undefined) headers['Content-Type'] = opts.type ?? 'application/json';
  const target = opts.raw ? path : `/webui/supervision/${path}`;
  const res = await send(server, target, { method, headers, body });
  const text = res.body.toString('utf8');
  return { status: res.status, headers: res.headers, text, json: () => JSON.parse(text) };
}

const lines = () => w.journal.map((j) => j.line);

describe('logins', () => {
  it('answers no credentials with 401 and the realm, and writes no line', async () => {
    const before = lines();
    const res = await call('POST', 'api/hosts/c001/probe', { json: {} });
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Basic realm="BlueBanquise"');
    expect(res.text).toBe('Authentication required\n');
    expect(lines()).toEqual(before);
    expect(afterWrite).not.toHaveBeenCalled();
  });

  it('gives a viewer the summary, as the serializer writes it', async () => {
    const res = await call('GET', 'api/summary', { as: 'akim' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.json()).toEqual(supervisionSummary(w, supervisionHosts(w, true), w.now));
  });

  it('refuses a viewer the hosts with 403, and writes no line for a read', async () => {
    const before = lines();
    const res = await call('GET', 'api/hosts', { as: 'akim' });
    expect(res.status).toBe(403);
    expect(res.json()).toEqual({ error: 'operator level needed, akim is viewer' });
    expect(lines()).toEqual(before);
    expect(afterWrite).not.toHaveBeenCalled();
  });

  it('audits a write refused to a viewer, path under the prefix', async () => {
    const res = await call('POST', 'api/hosts/c001/probe', { as: 'akim', json: {} });
    expect(res.status).toBe(403);
    expect(w.journal[0].line).toBe(
      'AUDIT user="akim" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="" message="operator level needed, akim is viewer"'
    );
    expect(afterWrite).toHaveBeenCalledTimes(1);
  });

  it('audits a write sent as a form with the 415 message', async () => {
    const res = await call('POST', 'api/hosts/c001/probe', {
      as: 'jdoe',
      body: 'reason=x',
      type: 'application/x-www-form-urlencoded',
    });
    expect(res.status).toBe(415);
    expect(res.json()).toEqual({ error: FORM_MESSAGE });
    expect(w.journal[0].line).toBe(
      `AUDIT user="jdoe" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="" message="${FORM_MESSAGE}"`
    );
  });

  it('writes the X-BlueBanquise-Job header in the refused line', async () => {
    await call('POST', 'api/hosts/c001/probe', {
      as: 'akim',
      json: {},
      headers: { 'X-BlueBanquise-Job': 'j-7' },
    });
    expect(w.journal[0].line).toContain(' job="j-7" ');
  });

  it('audits and logs the path as it came, not percent-decoded', async () => {
    const res = await call('POST', 'api/hosts/c%0A01/probe', { as: 'akim', json: {} });
    expect(res.status).toBe(403);
    expect(w.journal[0].line).toContain(' action="POST /api/hosts/c%0A01/probe" ');
    expect(log).toEqual([
      'POST /api/hosts/c%0A01/probe refused to akim: operator level needed, user is viewer',
    ]);
  });

  it('answers another method of a route with 405 after the login, and a form with 415 first', async () => {
    const res = await call('DELETE', 'api/hosts/c001/probe', { as: 'jdoe', json: {} });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('POST');
    expect(res.json()).toEqual({ error: 'Method not allowed' });

    expect((await call('DELETE', 'api/hosts/c001/probe', { json: {} })).status).toBe(401);
    const form = await call('DELETE', 'api/hosts/c001/probe', {
      as: 'akim',
      body: 'x=1',
      type: 'application/x-www-form-urlencoded',
    });
    expect(form.status).toBe(415);
  });
});

describe('the probe', () => {
  it('answers 202 with the job, which succeeds after the pass', async () => {
    const res = await call('POST', 'api/hosts/c001/probe', { as: 'jdoe', json: {} });
    expect(res.status).toBe(202);
    const { job, url, message } = res.json();
    expect(url).toBe(`api/jobs/${job}`);
    expect(message).toBe('Probe of c001 requested');
    expect(afterWrite).toHaveBeenCalledTimes(1);

    advance(w, w.now + 2600);
    const done = await call('GET', url, { as: 'jdoe' });
    expect(done.status).toBe(200);
    expect(done.json()).toEqual(packJobs(w, true).supervision.find((j) => j.job === job));
    expect(done.json()).toMatchObject({ job, state: 'success' });
    const host = await call('GET', 'api/hosts/c001', { as: 'jdoe' });
    expect(host.json().summary.last_probe).toBe(new Date(w.now).toISOString());
  });
});

describe('maintenance', () => {
  it('starts, refuses a second start with 409 and its failed line, then stops', async () => {
    const reason = { reason: 'DIMM swap' };
    const start = await call('POST', 'api/hosts/c001/maintenance', { as: 'jdoe', json: reason });
    expect(start.status).toBe(200);
    expect(start.json()).toEqual({ message: 'c001 is now in maintenance' });
    expect(afterWrite).toHaveBeenCalledTimes(1);

    const again = await call('POST', 'api/hosts/c001/maintenance', { as: 'jdoe', json: reason });
    expect(again.status).toBe(409);
    expect(again.json().error).toMatch(/^c001 is already in maintenance/);
    expect(w.journal[0].line).toContain(' result="failed" ');

    const stop = await call('DELETE', 'api/hosts/c001/maintenance', { as: 'jdoe', json: reason });
    expect(stop.status).toBe(200);
    expect(stop.json()).toEqual({ message: 'c001 is no longer in maintenance' });

    const none = await call('DELETE', 'api/hosts/c001/maintenance', { as: 'jdoe', json: reason });
    expect(none.status).toBe(409);
    expect(none.json()).toEqual({ error: 'c001 is not in maintenance' });
  });
});

describe('a world a reset renewed', () => {
  it('answers from the new world', async () => {
    const ref = createWorldRef(w);
    await close(server);
    server = await listen({ world: ref.get });
    await call('POST', 'api/hosts/c001/maintenance', { as: 'jdoe', json: { reason: 'DIMM swap' } });
    const before = await call('GET', 'api/hosts/c001', { as: 'jdoe' });
    expect(before.json().summary.maintenance).toBe(true);
    ref.renew(NOW + 5000);
    const after = await call('GET', 'api/hosts/c001', { as: 'jdoe' });
    expect(after.json().summary.maintenance).toBe(false);
  });
});

describe('acknowledge', () => {
  it('refuses a host with no error with 409, and acknowledges a latched one', async () => {
    const reason = { reason: 'seen' };
    const ok = await call('POST', 'api/hosts/c001/acknowledge', { as: 'jdoe', json: reason });
    expect(ok.status).toBe(409);
    expect(ok.json()).toEqual({ error: 'c001 is not in error, nothing to acknowledge' });

    const latched = await call('POST', 'api/hosts/c145/acknowledge', { as: 'jdoe', json: reason });
    expect(latched.status).toBe(200);
    expect(latched.json()).toEqual({ message: 'c145 acknowledged' });
  });
});

describe('a reason the pack refuses', () => {
  it.each([
    ['a missing reason', '{}'],
    ['a reason that is not text', JSON.stringify({ reason: 42 })],
    ['a blank reason', JSON.stringify({ reason: '  ' })],
    ['1001 characters', JSON.stringify({ reason: 'x'.repeat(1001) })],
    ['two lines', JSON.stringify({ reason: 'one\ntwo' })],
    ['a body that is not JSON', 'not json'],
  ])('answers %s with 400 and no line', async (_, body) => {
    const before = lines();
    for (const [method, path] of [
      ['POST', 'api/hosts/c145/acknowledge'],
      ['POST', 'api/hosts/c001/maintenance'],
      ['DELETE', 'api/hosts/c001/maintenance'],
    ]) {
      const res = await call(method, path, { as: 'jdoe', body });
      expect(res.status, `${method} ${path}`).toBe(400);
      expect(res.json()).toEqual({ error: NO_REASON });
    }
    expect(lines()).toEqual(before);
  });
});

describe('bodies', () => {
  it('reads a body of 64 KiB, and answers a longer one with 413 and no line', async () => {
    const before = lines();
    const fill = (size: number) => JSON.stringify({ reason: 'x'.repeat(size - 13) });
    expect(Buffer.byteLength(fill(65536))).toBe(65536);

    const most = await call('POST', 'api/hosts/c001/maintenance', {
      as: 'jdoe',
      body: fill(65536),
    });
    expect(most.status).toBe(400);
    const over = await call('POST', 'api/hosts/c001/maintenance', {
      as: 'jdoe',
      body: fill(65537),
    });
    expect(over.status).toBe(413);
    expect(lines()).toEqual(before);
  });
});

describe('404', () => {
  it('answers a host the inventory does not have, on a read and on a write, with no line', async () => {
    const before = lines();
    const gone = { error: 'nope is not a supervised host' };
    for (const path of ['api/hosts/nope', 'api/hosts/nope/events']) {
      const res = await call('GET', path, { as: 'jdoe' });
      expect(res.status, path).toBe(404);
      expect(res.json()).toEqual(gone);
    }
    // Before the body is looked at: a body with no reason, or none at all, changes nothing.
    for (const [path, body] of [
      ['api/hosts/nope/maintenance', JSON.stringify({ reason: 'DIMM swap' })],
      ['api/hosts/nope/acknowledge', 'not json'],
      ['api/hosts/nope/probe', '{}'],
    ]) {
      const res = await call('POST', path, { as: 'jdoe', body });
      expect(res.status, path).toBe(404);
      expect(res.json()).toEqual(gone);
    }
    expect(lines()).toEqual(before);
  });

  it('answers a job it does not have', async () => {
    const res = await call('GET', 'api/jobs/zzz', { as: 'jdoe' });
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: 'No job zzz' });
  });

  it('answers a path with no route after the login', async () => {
    expect((await call('GET', 'api/nope')).status).toBe(401);
    const res = await call('GET', 'api/nope', { as: 'akim' });
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: 'Not found' });
  });

  it('answers a path outside the prefix before any login', async () => {
    for (const path of [
      '/other/api/summary',
      '/webui/supervision',
      '/webui/operation/api/summary',
    ]) {
      const res = await call('GET', path, { raw: true });
      expect(res.status, path).toBe(404);
      expect(res.text).toBe('Not found\n');
    }
  });
});

describe('events', () => {
  it('gives the events of a host, and none for a host with none', async () => {
    const events = supervisionEvents(w, true);
    const res = await call('GET', 'api/hosts/c017/events', { as: 'jdoe' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(events.c017);

    const quiet = w.hosts.map((h) => h.inv.name).find((name) => !(name in events));
    expect(quiet).toBeDefined();
    expect((await call('GET', `api/hosts/${quiet}/events`, { as: 'jdoe' })).json()).toEqual({
      events: [],
    });
  });
});

describe('the probe configuration', () => {
  it('gives an operator the merged configuration of a host', async () => {
    const res = await call('GET', 'api/hosts/g042/config', { as: 'jdoe' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(supervisionConfig(w, 'g042'));
  });

  it('gives an operator the block of each group', async () => {
    const res = await call('GET', 'api/groups', { as: 'jdoe' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(supervisionGroups(w));
    expect(res.json().groups).toHaveLength(12);
  });

  it('gives an operator the scripts installed, and says that one can be run alone', async () => {
    const res = await call('GET', 'api/probes', { as: 'jdoe' });
    expect(res.status).toBe(200);
    expect(res.json()).toMatchObject({
      test: true,
      probes: expect.arrayContaining([
        { name: 'check_bmc', runs_on: 'management', usage: null },
        { name: 'ssh_check_fs_usage', runs_on: 'host', usage: 'ssh_check_fs_usage /path 80' },
      ]),
    });
  });

  it('answers a host the inventory does not have with 404', async () => {
    const res = await call('GET', 'api/hosts/nope/config', { as: 'jdoe' });
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: 'nope is not a supervised host' });
  });

  it.each(['api/hosts/g042/config', 'api/groups', 'api/probes'])(
    'refuses a viewer %s with 403',
    async (path) => {
      const res = await call('GET', path, { as: 'akim' });
      expect(res.status).toBe(403);
      expect(res.json()).toEqual({ error: 'operator level needed, akim is viewer' });
    }
  );
});

describe('one probe, once', () => {
  const TEST = 'api/hosts/c017/test';
  const KERNEL = { probe: 'ssh_check_dmesg_errors', args: 'crit' };

  it('answers 202 with a job, whose end has the result of the probe', async () => {
    const res = await call('POST', TEST, { as: 'jdoe', json: KERNEL });
    expect(res.status).toBe(202);
    const { job, url, message } = res.json() as Record<string, string>;
    expect(url).toBe(`api/jobs/${job}`);
    expect(message).toBe('Test of ssh_check_dmesg_errors on c017 requested');
    expect(afterWrite).toHaveBeenCalledTimes(1);
    const started = w.now / 1000;
    const same = { job, action: 'test', host: 'c017', by: 'jdoe', started };
    expect((await call('GET', url!, { as: 'jdoe' })).json()).toEqual({
      ...same,
      state: 'running',
      message: 'Test running',
      ended: null,
    });
    advance(w, w.now + 600);
    expect((await call('GET', url!, { as: 'jdoe' })).json()).toEqual({
      ...same,
      state: 'success',
      message: 'c017: ssh_check_dmesg_errors failed',
      ended: w.now / 1000,
      result: {
        ...{ args: 'crit', exit_code: 2, error: true, duration: 0.6, stderr: '' },
        stdout: expect.stringContaining('EXT4-fs error'),
      },
    });
  });

  it.each([
    ['ssh_check_mce_errors', '', 'passed'],
    ['check_prometheus', "'node_load1{' above 1", 'not checked'],
  ])('says in the message of its job that %s %s %s', async (probe, args, said) => {
    const res = await call('POST', TEST, { as: 'jdoe', json: { probe, args } });
    advance(w, w.now + 600);
    const job = await call('GET', (res.json() as { url: string }).url, { as: 'jdoe' });
    expect(job.json()).toMatchObject({ state: 'success', message: `c017: ${probe} ${said}` });
  });

  it('writes one AUDIT line, and nothing else of the host nor of the jobs', async () => {
    const before = { ...w, events: [...w.events], actions: [...w.actions], lines: lines() };
    const host = supervisionHosts(w, true);
    await call('POST', TEST, { as: 'jdoe', json: KERNEL });
    advance(w, w.now + 600);
    expect(w.events).toEqual(before.events);
    expect(w.actions).toEqual(before.actions);
    expect(supervisionHosts(w, true)).toEqual(host);
    expect(lines().slice(1)).toEqual(before.lines);
    expect(lines()[0]).toMatch(
      /^AUDIT user="jdoe" pack="supervision" action="test" hosts="c017" result="ok" job="" message="Test of ssh_check_dmesg_errors requested, job [0-9a-f-]{36}"$/
    );
  });

  it.each([
    ['no body', undefined],
    ['no probe', { args: '' }],
    ['a probe that is no text', { probe: 1, args: '' }],
    ['arguments that are no text', { probe: 'check_bmc', args: 24 }],
    ['arguments of two lines', { probe: 'check_bmc', args: 'a\nb' }],
  ])('answers 400 to %s', async (_, json) => {
    const res = await call('POST', TEST, { as: 'jdoe', json, body: '' });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error: 'A probe and its arguments are needed, as one line each' });
    expect(lines().join('\n')).not.toContain('action="test"');
  });

  it('answers 400 to a script that is not installed, 404 to a host it does not have', async () => {
    const no = await call('POST', TEST, { as: 'jdoe', json: { probe: '../x', args: '' } });
    expect(no.status).toBe(400);
    expect(no.json()).toEqual({ error: 'No probe script is named "../x"' });
    const nope = await call('POST', 'api/hosts/nope/test', { as: 'jdoe', json: KERNEL });
    expect(nope.status).toBe(404);
  });

  it('takes a probe with no arguments', async () => {
    const res = await call('POST', TEST, { as: 'jdoe', json: { probe: 'check_bmc' } });
    expect(res.status).toBe(202);
  });

  it('answers 409 for the BMC of a host with no access to it', async () => {
    const h = w.byName.get('c017')!;
    h.checks = { ...h.checks, probes: h.checks.probes.filter((p) => p.id !== 'check_bmc') };
    const res = await call('POST', TEST, { as: 'jdoe', json: { probe: 'check_bmc', args: '' } });
    expect(res.status).toBe(409);
    expect(res.json()).toEqual({ error: 'The configuration of c017 has no access to its BMC' });
  });

  it('refuses a viewer with 403', async () => {
    const res = await call('POST', TEST, { as: 'akim', json: KERNEL });
    expect(res.status).toBe(403);
    expect(w.journal[0]!.line).toContain('result="refused"');
  });

  it('forgets its jobs with the world, and the oldest past 60', async () => {
    const ask = async () =>
      ((await call('POST', TEST, { as: 'jdoe', json: KERNEL })).json() as { url: string }).url;
    const status = async (url: string) => (await call('GET', url, { as: 'jdoe' })).status;
    const first = await ask();
    for (let i = 0; i < 59; i++) await ask();
    expect(await status(first)).toBe(200);
    const last = await ask();
    expect(await status(first)).toBe(404);
    expect(await status(last)).toBe(200);
    w = createWorld(NOW);
    expect(await status(last)).toBe(404);
  });
});

describe("today's packs, the proposals off", () => {
  const ROUTES = ['api/hosts/g042/config', 'api/groups', 'api/probes'];
  beforeEach(() => proposed.set(false));

  it.each(ROUTES)('has no %s, whatever the level, once logged in', async (path) => {
    expect((await call('GET', path)).status).toBe(401);
    for (const as of ['akim', 'jdoe'] as const) {
      const res = await call('GET', path, { as });
      expect(res.status, as).toBe(404);
      expect(res.json()).toEqual({ error: 'Not found' });
    }
  });

  it('has no test of one probe', async () => {
    const json = { probe: 'check_bmc', args: '' };
    const res = await call('POST', 'api/hosts/c017/test', { as: 'jdoe', json });
    expect(res.status).toBe(404);
  });

  it('leaves api/groups out of the page at the root', async () => {
    const page = async () => (await call('GET', '', { as: 'akim' })).text;
    expect(await page()).toContain('api/hosts');
    expect(await page()).not.toContain('api/groups');
    proposed.set(true);
    expect(await page()).toContain('api/groups');
  });

  it('answers as if the probe on a query had never run', async () => {
    stopPrometheus(w, true);
    const { url } = (
      await call('POST', 'api/hosts/g042/probe', { as: 'jdoe', json: {} })
    ).json() as { url: string };
    advance(w, w.now + 2600);
    const paths = ['api/hosts', 'api/hosts/g042', 'api/hosts/g042/events', 'api/summary', url];
    const read = async () => {
      const answers = await Promise.all(paths.map((path) => call('GET', path, { as: 'jdoe' })));
      expect(answers.map((a) => a.status)).toEqual(paths.map(() => 200));
      return answers.map((a) => a.text).join('\n');
    };
    expect(await read()).not.toMatch(/check_prometheus|not.checked/);
    expect(await read()).toContain('g042: every probe passed');
    proposed.set(true);
    expect(await read()).toContain('"not_checked":["check_prometheus@node_temperature"]');
    expect(await read()).toContain('g042: 10 of 11 passed, 1 not checked');
  });

  it('keeps the other routes', async () => {
    expect((await call('GET', 'api/hosts/g042', { as: 'jdoe' })).status).toBe(200);
  });
});

// Review Focus 1: a throw in a request listener would end the process, and every pack with it.
describe('an unexpected error', () => {
  it('answers a route that throws with 500 and one log line, and keeps serving', async () => {
    const boom: Route = {
      method: 'GET',
      path: 'api/boom',
      level: 'viewer',
      run: () => {
        throw new Error('boom');
      },
    };
    await close(server);
    server = await listen({ routes: () => [boom] });

    const first = await call('GET', 'api/boom', { as: 'akim' });
    expect(first.status).toBe(500);
    expect(first.json()).toEqual({ error: 'Internal error' });
    expect(log).toHaveLength(1);
    expect(log[0]).toContain('GET /api/boom');
    expect(log[0]).toContain('boom');

    const second = await call('GET', 'api/boom', { as: 'akim' });
    expect(second.status).toBe(500);
    expect(log).toHaveLength(2);
  });

  it('answers 500 when the users files cannot be read, and keeps serving', async () => {
    await close(server);
    server = await listen({
      users: () => {
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      },
    });
    for (const n of [1, 2]) {
      const res = await call('GET', 'api/summary', { as: 'akim' });
      expect(res.status).toBe(500);
      expect(res.json()).toEqual({ error: 'Internal error' });
      expect(log).toHaveLength(n);
      expect(log[n - 1]).toContain('GET /api/summary');
      expect(log[n - 1]).toContain('EACCES');
    }
  });

  it('logs a body the client cut short, and keeps serving', async () => {
    const { port } = server.address() as AddressInfo;
    const client = connect(port, '127.0.0.1');
    client.on('error', () => {}); // the test cuts it
    const dispatched = once(server, 'request');
    client.write(
      [
        'POST /webui/supervision/api/hosts/c001/maintenance HTTP/1.1',
        'Host: mg1',
        `Authorization: Basic ${Buffer.from('jdoe:jdoe-pw').toString('base64')}`,
        'Content-Type: application/json',
        'Content-Length: 100',
        '',
        '{"reason"',
      ].join('\r\n')
    );
    await dispatched;
    client.destroy();

    await expect
      .poll(() => log, { timeout: 5000 })
      .toEqual([expect.stringContaining('POST /api/hosts/c001/maintenance failed')]);
    expect((await call('GET', 'api/summary', { as: 'akim' })).status).toBe(200);
  });
});
