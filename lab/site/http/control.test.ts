import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { send } from '../../../server/testing/http';
import type { Director } from '../../../src/sim/director';
import { power } from '../../../src/sim/operation';
import { createWorld } from '../../../src/sim/world';
import { createLabDirector, labStore } from '../director';
import type { HealthReport } from '../health';
import type { StepAlertState } from '../step-alert';
import type { StepAlert } from '../../../src/sim/scenarios';
import { createNotifications } from '../notifications';
import { createProposed, type Proposed } from '../proposed';
import { createWorldRef, type WorldRef } from '../world';
import { createControlHandler } from './control';
import { readPage } from './page';
import { PAGE_CSP } from './page-headers';

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'control');
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const JSON_HEADERS = { 'Content-Type': 'application/json' };
// Nothing here reads what the scenarios write in BBUI.
const bbui = () => ({
  claim: () => [],
  addLogbookEntry: () => 'l-1',
  plan: () => 'p-1',
  endPlan: () => undefined,
});

// What a test reads out of an answer: the assertions that follow check its shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

let server: Server;
let ref: WorldRef;
let clock: number;
let logged: string[];
let afterWrite: ReturnType<typeof vi.fn<() => void>>;
let health: () => Promise<HealthReport>;
let director: Director;
let proposed: Proposed;
let stepAlert: (alert: StepAlert) => Promise<StepAlertState>;
let stepAlertCalls: StepAlert[];
const LINKS = { grafana: 'http://127.0.0.1:18300', prometheus: null, alertmanager: null };
const ALERT_STATE: StepAlertState = {
  name: 'DemoGPUThermalThrottling',
  hosts: 'g042',
  for_s: 20,
  total: 1,
  pending: 1,
  firing: 0,
  left_s: 13,
  error: null,
};

beforeEach(async () => {
  ref = createWorldRef(createWorld(NOW));
  clock = NOW;
  logged = [];
  afterWrite = vi.fn();
  stepAlertCalls = [];
  health = () =>
    Promise.resolve({ ok: true, parts: [{ name: 'site', ok: true, detail: 'lag 0 ms' }] });
  stepAlert = () => Promise.resolve(ALERT_STATE);
  const now = () => clock;
  const store = labStore(bbui, (line) => logged.push(line));
  director = createLabDirector({ ref, now, store, afterWrite: () => afterWrite() });
  proposed = createProposed(true);
  server = createServer(
    createControlHandler({
      world: ref.get,
      director,
      proposed,
      notifications: createNotifications(),
      health: () => health(),
      stepAlert: (alert) => {
        stepAlertCalls.push(alert);
        return stepAlert(alert);
      },
      links: LINKS,
      page: readPage(PAGE_DIR),
      now,
      log: (line) => logged.push(line),
      afterWrite: () => afterWrite(),
    })
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

async function call(method: string, path: string, json?: unknown, raw?: string) {
  const body = raw ?? (json === undefined ? undefined : JSON.stringify(json));
  const headers = body === undefined ? {} : JSON_HEADERS;
  const res = await send(server, `/lab/api/${path}`, { method, headers, body });
  const text = res.body.toString('utf8');
  return { status: res.status, headers: res.headers, text, json: () => JSON.parse(text) as Json };
}

const get = (path: string) => call('GET', path);
const post = (path: string, json: unknown = {}) => call('POST', path, json);

describe('the page', () => {
  const page = (path: string, method = 'GET') => send(server, path, { method });

  it('serves index.html under /lab/ and /lab/index.html, with the strict headers', async () => {
    const html = readFileSync(join(PAGE_DIR, 'index.html'));
    for (const path of ['/lab/', '/lab/index.html']) {
      const res = await page(path);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers['content-security-policy']).toBe(PAGE_CSP);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.body.equals(html)).toBe(true);
    }
  });

  it('serves the other files with their type', async () => {
    const res = await page('/lab/view.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect((await page('/lab/control.css')).headers['content-type']).toBe(
      'text/css; charset=utf-8'
    );
  });

  it('answers 404 for a file that is not the page, however it is spelled', async () => {
    for (const path of ['/lab/nope.js', '/lab/..%2Fsite.ts', '/lab/control/index.html']) {
      expect((await page(path)).status, path).toBe(404);
    }
  });

  it('answers 405 with Allow: GET to another method', async () => {
    const res = await page('/lab/', 'POST');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET');
  });

  it('leaves a path outside /lab/ a 404', async () => {
    expect((await page('/')).status).toBe(404);
    expect((await page('/labx')).status).toBe(404);
  });
});

describe('the refusals', () => {
  it('refuses a write that is not JSON with 415', async () => {
    const res = await send(server, '/lab/api/scenario/next', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'a=b',
    });
    expect(res.status).toBe(415);
    expect(JSON.parse(res.body.toString())).toEqual({
      error: 'Writes are JSON (Content-Type: application/json)',
    });
    expect(afterWrite).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown path, and one outside /lab/api/', async () => {
    expect((await get('nope')).status).toBe(404);
    expect((await send(server, '/')).status).toBe(404);
  });

  it('answers 405 with Allow for a known path with another method', async () => {
    const res = await get('reset');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('POST');
  });

  it('answers 413 for a body over 8 MiB', async () => {
    const res = await call(
      'POST',
      'alertmanager',
      undefined,
      `{"alerts":[],"x":"${'a'.repeat(8 * 1024 * 1024)}"}`
    );
    expect(res.status).toBe(413);
  });

  it('answers 400 for a body that is not JSON', async () => {
    expect((await call('POST', 'scenario', undefined, '{nope')).status).toBe(400);
  });
});

describe("the state, the step's alert and the links", () => {
  it('gives the autoplay interval', async () => {
    expect((await get('state')).json().autoplay_ms).toBe(45000);
  });

  it('gives no alert before the first step, and does not ask Prometheus', async () => {
    expect((await get('step/alert')).json()).toEqual({ scenario: null, step: -1, alert: null });
    await post('scenario', { id: 'gpu' });
    expect((await get('step/alert')).json()).toEqual({ scenario: 'gpu', step: -1, alert: null });
    expect(stepAlertCalls).toEqual([]);
  });

  it("gives the last step's alert", async () => {
    await post('scenario', { id: 'gpu' });
    await post('scenario/next');
    expect((await get('step/alert')).json()).toEqual({
      scenario: 'gpu',
      step: 0,
      alert: ALERT_STATE,
    });
    expect(stepAlertCalls).toEqual([{ name: 'DemoGPUThermalThrottling', hosts: 'g042' }]);
  });

  it('pairs the alert with the step read before Prometheus answers, whatever the Director does meanwhile', async () => {
    await post('scenario', { id: 'gpu' });
    await post('scenario/next');
    stepAlert = async () => {
      director.next();
      return ALERT_STATE;
    };
    expect((await get('step/alert')).json()).toEqual({
      scenario: 'gpu',
      step: 0,
      alert: ALERT_STATE,
    });
    expect(director.getState().step).toBe(1);
  });

  it('gives null for a step that names no alert, and does not ask Prometheus', async () => {
    await post('scenario', { id: 'rack' });
    for (let i = 0; i < 4; i++) await post('scenario/next');
    expect((await get('step/alert')).json()).toEqual({ scenario: 'rack', step: 3, alert: null });
    expect(stepAlertCalls).toEqual([]);
  });

  it('refuses a POST on step/alert with 405', async () => {
    const res = await post('step/alert');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET');
  });

  it('gives the links', async () => {
    expect((await get('links')).json()).toEqual(LINKS);
  });
});

describe('the scenarios', () => {
  it('lists them with their steps and views', async () => {
    const list = (await get('scenarios')).json();
    expect(list.map((s: { id: string }) => s.id)).toEqual(['gpu', 'rack', 'plan']);
    expect(list[0]).toMatchObject({ title: 'GPU failure on g042', steps: expect.any(Array) });
    expect(list[0].steps[0]).toEqual({
      label: expect.any(String),
      view: expect.anything(),
      expect: expect.any(String),
      alert: { name: 'DemoGPUThermalThrottling', hosts: 'g042' },
    });
    expect(list[0].steps[1].alert).toEqual({ name: 'DemoGPUXidError', hosts: 'g042' });
    expect(list[0].steps[1].expect).toMatch(/^An Xid 79 line/);
    expect(list[0].steps[4].alert).toBeNull();
    expect(list[0].steps[0].view).toBe('/webui/bbui/hosts/g042');
    expect(list[2].steps.map((x: { view: unknown }) => x.view)).toContain(
      '/webui/bbui/operations?tab=planned'
    );
    const views = list.flatMap((s: { steps: { view: unknown }[] }) => s.steps.map((x) => x.view));
    expect(
      views.every(
        (v: unknown) => v === null || (typeof v === 'string' && v.startsWith('/webui/bbui/'))
      )
    ).toBe(true);
  });

  it('refuses next before any select', async () => {
    const res = await post('scenario/next');
    expect(res.status).toBe(409);
    expect(res.json()).toEqual({ error: 'Select a scenario first' });
  });

  it('selects, then runs the first step', async () => {
    const selected = await post('scenario', { id: 'gpu' });
    expect(selected.status).toBe(200);
    expect(selected.json()).toMatchObject({ scenario: 'gpu', step: -1, auto: false, error: null });
    const next = await post('scenario/next');
    expect(next.json()).toMatchObject({ scenario: 'gpu', step: 0 });
    expect(afterWrite).toHaveBeenCalled();
  });

  it('refuses an unknown scenario', async () => {
    const res = await post('scenario', { id: 'nope' });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error: 'Unknown scenario nope: gpu, rack, plan' });
  });

  it('answers 409 with the pack refusal, and keeps the step', async () => {
    await post('scenario', { id: 'gpu' });
    for (let i = 0; i < 5; i++) expect((await post('scenario/next')).status).toBe(200);
    power(ref.get(), ['g042'], 'reset', 'mlefevre');
    const res = await post('scenario/next');
    const error = 'Already in a running job, wait for its end: g042';
    expect(res.status).toBe(409);
    expect(res.json()).toEqual({ error });
    const state = (await get('state')).json();
    expect(state.error).toBe(error);
    expect(state.step).toBe(4);
  });

  it('answers 409 past the last step', async () => {
    await post('scenario', { id: 'plan' });
    let last = await post('scenario/next');
    while (last.status === 200) last = await post('scenario/next');
    expect(last.status).toBe(409);
    expect(last.json()).toEqual({ error: 'Planned maintenance on c[065-068] has no step left' });
  });

  it('refuses autoplay with no scenario', async () => {
    const res = await post('scenario/autoplay', { on: true });
    expect(res.status).toBe(409);
    expect(res.json()).toEqual({ error: 'Select a scenario first' });
  });

  it('turns autoplay on, and off', async () => {
    await post('scenario', { id: 'rack' });
    const on = (await post('scenario/autoplay', { on: true })).json();
    expect(on).toMatchObject({ auto: true, step: 0 });
    expect((await post('scenario/autoplay', { on: false })).json().auto).toBe(false);
  });
});

describe('the state', () => {
  it('gives the clock, the Director and the freeze', async () => {
    clock = NOW + 1500;
    const state = (await get('state')).json();
    expect(state).toEqual({
      now: NOW,
      run_start: NOW,
      seed: ref.get().seed,
      tick_lag_ms: 1500,
      scenario: null,
      step: -1,
      auto: false,
      autoplay_ms: 45000,
      error: null,
      operation_frozen: false,
    });
  });

  it('freezes the Operation worker', async () => {
    const res = await post('operation/freeze', { on: true });
    expect(res.json().operation_frozen).toBe(true);
    expect(ref.get().packs.operation.frozen).toBe(true);
  });

  it('refuses an on that is not a boolean', async () => {
    for (const path of ['scenario/autoplay', 'operation/freeze']) {
      const res = await post(path, { on: 'yes' });
      expect(res.status).toBe(400);
      expect(res.json()).toEqual({ error: 'on must be true or false' });
    }
  });
});

describe('the proposals', () => {
  it('says whether they are on, and switches them', async () => {
    const first = await get('proposed');
    expect(first.status).toBe(200);
    expect(first.json()).toEqual({ on: true });
    for (const on of [false, true]) {
      const res = await post('proposed', { on });
      expect(res.status).toBe(200);
      expect(res.json()).toEqual({ on });
      expect(proposed.on()).toBe(on);
      expect((await get('proposed')).json()).toEqual({ on });
    }
  });

  it.each([{}, { on: 'no' }, { on: 0 }, [], null])('refuses %j with 400', async (body) => {
    const res = await post('proposed', body);
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error: 'on must be true or false' });
    expect(proposed.on()).toBe(true);
  });

  it('answers 405 with both methods to another one', async () => {
    const res = await call('DELETE', 'proposed');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, POST');
  });

  it('stay as they are through a reset', async () => {
    await post('proposed', { on: false });
    await post('reset');
    expect((await get('proposed')).json()).toEqual({ on: false });
  });
});

describe('reset', () => {
  it('renews the world, and runs afterWrite once it is new', async () => {
    const before = ref.get();
    const seen: boolean[] = [];
    afterWrite.mockImplementation(() => void seen.push(ref.get() !== before));
    await post('scenario', { id: 'gpu' });
    seen.length = 0;
    clock = NOW + 60_000;
    const res = await post('reset');
    expect(res.status).toBe(200);
    expect(ref.get()).not.toBe(before);
    expect(res.json()).toMatchObject({ scenario: null, step: -1, run_start: NOW + 60_000 });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });
});

describe('expected', () => {
  it('gives the baseline of the world', async () => {
    expect((await get('expected')).json()).toEqual({
      not_answering: ['c212'],
      bmc_mute: ['c330'],
      supervision_error: ['c017', 'c145', 'c330', 'io07'],
    });
  });
});

describe('health', () => {
  it('gives 200 with the report, and 503 when it is not ok', async () => {
    const ok = await get('health');
    expect(ok.status).toBe(200);
    expect(ok.json().ok).toBe(true);
    health = () =>
      Promise.resolve({ ok: false, parts: [{ name: 'rules', ok: false, detail: 'x' }] });
    const bad = await get('health');
    expect(bad.status).toBe(503);
    expect(bad.json().parts[0].name).toBe('rules');
  });

  it('answers 500 when the check throws, and serves the next request', async () => {
    health = () => Promise.reject(new Error('boom'));
    expect((await get('health')).status).toBe(500);
    expect(logged.join('\n')).toContain('boom');
    expect((await get('state')).status).toBe(200);
  });
});

describe('the webhook', () => {
  it('stores a notification with its time, newest first', async () => {
    clock = NOW + 7;
    const body = { version: '4', status: 'firing', alerts: [] };
    const res = await post('alertmanager', body);
    expect(res.status).toBe(200);
    expect(res.json()).toEqual({});
    expect((await get('notifications')).json()).toEqual({
      notifications: [{ received_at: NOW + 7, notification: body }],
    });
    expect(afterWrite).toHaveBeenCalled();
  });

  it('keeps the last 100 of 150', async () => {
    for (let i = 0; i < 150; i++) await post('alertmanager', { alerts: [], n: i });
    const { notifications } = (await get('notifications')).json();
    expect(notifications).toHaveLength(100);
    expect(notifications[0].notification.n).toBe(149);
    expect(notifications[99].notification.n).toBe(50);
  });

  it.each([{ alerts: 3 }, [], { status: 'firing' }, 'x'])('refuses %j', async (body) => {
    expect((await post('alertmanager', body)).status).toBe(400);
  });

  it('stores a 1 MiB body whole', async () => {
    const alerts = Array.from({ length: 1000 }, (_, i) => ({
      status: 'firing',
      labels: {
        alertname: 'SlurmNodeCritical',
        host: `c${String(i).padStart(3, '0')}`,
        pad: 'x'.repeat(800),
      },
      annotations: { summary: 'y'.repeat(100) },
    }));
    const text = JSON.stringify({ version: '4', alerts });
    expect(text.length).toBeGreaterThan(1024 * 1024 * 0.9);
    const res = await call('POST', 'alertmanager', undefined, text);
    expect(res.status).toBe(200);
    const { notifications } = (await get('notifications')).json();
    expect(notifications[0].notification.alerts).toHaveLength(1000);
    expect(notifications[0].notification.alerts[999]).toEqual(alerts[999]);
  });
});
