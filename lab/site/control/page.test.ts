// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { startPage } from './page.js';
import type { Links, State, StepAlertAnswer } from './page.js';
import type { HealthReport, StepAlertState } from './view.js';

// The page in jsdom, on a stand-in control API: each read answers from a variable, and every
// request is recorded. `tick` is the page's poll, called by the test.

// jsdom's URL would resolve against its own page, not this file: Node's path functions do not.
const HTML = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'index.html'), 'utf8');
const API = '/lab/api/';

const at = (h: number, m: number, s: number) => Date.UTC(2026, 11, 21, h, m, s);

const XID_EXPECT =
  'An Xid 79 line from the kernel of g042, then DemoGPUXidError on g042, critical, after 10 s.';

const step = (label: string, view: string | null, alert: string | null, expect?: string) => ({
  label,
  view,
  expect: expect ?? `What ${label} shows.`,
  alert: alert === null ? null : { name: alert, hosts: 'g042' },
});

const SCENARIOS = [
  {
    id: 'gpu',
    title: 'GPU failure on g042',
    desc: 'One incident, followed end to end without leaving the UI.',
    steps: [
      step('GPU 2 of g042 overheats', '/webui/bbui/hosts/g042', 'DemoGPUThermalThrottling'),
      step(
        'Xid 79: the GPU falls off the bus',
        '/webui/bbui/hosts/g042',
        'DemoGPUXidError',
        XID_EXPECT
      ),
      step('Alertmanager fires GPUXidError', '/webui/bbui/', 'DemoGPUXidError'),
      step('Supervision probe fails, on_fail drains g042', '/webui/bbui/hosts/g042', null),
      step('Operator acknowledges and starts maintenance', '/webui/bbui/hosts/g042', null),
      step('GPU swapped, power reset through the BMC', '/webui/bbui/hosts/g042', null),
      step('Probe now: every probe passes', null, null),
      step('Back to production: end maintenance, resume', '/webui/bbui/hosts/g042', null),
    ],
  },
  {
    id: 'rack',
    title: 'Rack r05 power loss',
    desc: 'A whole rack goes dark.',
    steps: [step('Rack r05 (c[129-160]) loses power', '/webui/bbui/', null)],
  },
  {
    id: 'plan',
    title: 'Planned maintenance on c[065-068]',
    desc: 'A planned Update.',
    steps: [step('The plan starts', '/webui/bbui/operations?tab=planned', null)],
  },
];

const XID_PENDING: StepAlertState = {
  name: 'DemoGPUXidError',
  hosts: 'g042',
  for_s: 10,
  total: 1,
  pending: 1,
  firing: 0,
  left_s: 4,
  error: null,
};

const PART_NAMES = [
  'site',
  'prometheus',
  'targets',
  'rules',
  'alertmanager',
  'loki',
  'logs',
  'alloy',
];
const report = (failing: string | null): HealthReport => ({
  ok: failing === null,
  parts: PART_NAMES.map((name) => ({
    name,
    ok: name !== failing,
    detail: name === failing ? 'not ready: 503' : 'ready',
  })),
});

const THROTTLING = {
  received_at: at(14, 30, 7),
  notification: {
    status: 'firing',
    alerts: [{ status: 'firing', labels: { alertname: 'DemoGPUThermalThrottling' } }],
    groupLabels: { alertname: 'DemoGPUThermalThrottling' },
    commonLabels: { alertname: 'DemoGPUThermalThrottling', host: 'g042', severity: 'warning' },
  },
};

type Answer = { status: number; body: unknown };
/** What the stand-in gives: an answer, or an Error for a request that gets none. */
type Reply = Answer | Error;
type Sent = {
  method: string;
  url: string;
  raw: unknown;
  type: string | null;
  signal: AbortSignal | null | undefined;
};

/** A JSON answer, copied as the wire would: the page never holds the test's objects. */
const ok = (body: unknown): Answer => ({ status: 200, body: JSON.parse(JSON.stringify(body)) });

let state: State;
let stepAlert: StepAlertAnswer;
let links: Links;
let health: Answer;
let notifications: unknown[];
let reads: Record<string, () => Reply | Promise<Reply>>;
let onWrite: (path: string, body: Record<string, unknown>) => Reply | Promise<Reply>;
let sent: Sent[];
let tick: () => Promise<void>;
let everyMs: number;

/** The Director, as far as the page sees it: each write moves `state` and answers it. */
function director(path: string, body: Record<string, unknown>): Reply {
  if (path === 'scenario/next') state = { ...state, step: state.step + 1, error: null };
  if (path === 'scenario/autoplay') state = { ...state, auto: body.on === true };
  if (path === 'scenario') {
    state = { ...state, scenario: String(body.id), step: -1, auto: false, error: null };
  }
  if (path === 'operation/freeze') state = { ...state, operation_frozen: body.on === true };
  if (path === 'reset') state = { ...state, scenario: null, step: -1, auto: false, error: null };
  return ok(state);
}

async function standIn(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = String(input);
  const method = init.method ?? 'GET';
  const raw = init.body;
  sent.push({
    method,
    url,
    raw,
    type: new Headers(init.headers).get('content-type'),
    signal: init.signal,
  });
  const path = url.startsWith(API) ? url.slice(API.length) : url;
  const reply =
    method === 'GET' ? await reads[path]() : await onWrite(path, JSON.parse(String(raw)) ?? {});
  if (reply instanceof Error) throw reply;
  return {
    status: reply.status,
    ok: reply.status >= 200 && reply.status < 300,
    json: async () => reply.body,
  } as Response;
}

beforeEach(() => {
  state = {
    now: at(14, 32, 7),
    run_start: at(14, 0, 0),
    seed: 20261211,
    tick_lag_ms: 12,
    scenario: 'gpu',
    step: 1,
    auto: false,
    autoplay_ms: 45_000,
    error: null,
    operation_frozen: false,
  };
  stepAlert = { scenario: 'gpu', step: 1, alert: XID_PENDING };
  links = { grafana: null, prometheus: null, alertmanager: null };
  health = { status: 200, body: report(null) };
  notifications = [THROTTLING];
  reads = {
    scenarios: () => ok(SCENARIOS),
    links: () => ok(links),
    state: () => ok(state),
    'step/alert': () => ok(stepAlert),
    health: () => ({ status: health.status, body: JSON.parse(JSON.stringify(health.body)) }),
    notifications: () => ok({ notifications }),
  };
  onWrite = director;
  sent = [];
});

/** Loads index.html into the document and starts the page: it resolves once the first round is drawn. */
async function open(): Promise<void> {
  const parsed = new DOMParser().parseFromString(HTML, 'text/html');
  document.body.replaceWith(document.importNode(parsed.body, true));
  await startPage({
    doc: document,
    fetch: standIn as typeof fetch,
    every: (run, ms) => {
      tick = run;
      everyMs = ms;
    },
  });
}

/** Lets a click's write, its re-read and their drawing run: the stand-in answers in microtasks. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Five ticks hold exactly one that also reads the health and the notifications. */
async function fiveTicks(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await tick();
}

const el = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no #${id}`);
  return found as T;
};
const text = (id: string) => el(id).textContent;
/** Neither the element nor a parent is hidden. */
const shown = (id: string) => el(id).closest('[hidden]') === null;
const button = (id: string) => el<HTMLButtonElement>(id);
/** The controls that post a write. */
const WRITE_CONTROLS = ['next', 'autoplay', 'restart', 'reset', 'scenario-select', 'freeze'];
/** The write controls that can be used now. */
const enabled = () =>
  WRITE_CONTROLS.filter(
    (id) => !el<HTMLButtonElement | HTMLSelectElement | HTMLInputElement>(id).disabled
  );
const reads_of = (path: string) =>
  sent.filter((s) => s.method === 'GET' && s.url === API + path).length;
const posts = () =>
  sent.filter((s) => s.method === 'POST').map(({ url, raw, type }) => ({ url, raw, type }));

function choose(id: string): void {
  const select = el<HTMLSelectElement>('scenario-select');
  select.value = id;
  select.dispatchEvent(new Event('change'));
}

describe('the control page', () => {
  it("shows the mockup's state: the GPU scenario after its second step, its alert pending", async () => {
    await open();
    expect(text('scenario-title')).toBe('GPU failure on g042');
    expect(text('scenario-where')).toBe('Step 2 of 8');
    expect(shown('baseline')).toBe(false);
    expect(shown('card')).toBe(true);
    expect(text('step-label')).toBe('Xid 79: the GPU falls off the bus');
    const link = el<HTMLAnchorElement>('step-view');
    expect(shown('step-view')).toBe(true);
    expect(link.textContent).toBe('g042 ↗');
    expect(link.getAttribute('href')).toBe('/webui/bbui/hosts/g042');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(text('step-expect')).toBe(XID_EXPECT);
    expect(shown('alert')).toBe(true);
    expect(el('alert').dataset.tone).toBe('pending');
    expect(text('alert-text')).toBe('DemoGPUXidError pending in Prometheus');
    expect(text('alert-detail')).toBe('for 10 s · 4 s left');
    expect(shown('alert-bar')).toBe(true);
    expect(el('alert-bar').style.width).toBe('60%');
    expect(text('next')).toBe('Next step ▶');
    expect(button('next').disabled).toBe(false);
    expect(text('then')).toBe('3 · Alertmanager fires GPUXidError');
    expect(text('autoplay')).toBe('Autoplay, every 45 s');
    expect(el('autoplay').getAttribute('aria-pressed')).toBe('false');
    expect(text('restart')).toBe('◀ Back to the start');
    expect(text('health-word')).toBe('Healthy');
    expect(el('health-dot').dataset.tone).toBe('ok');
    expect(el('lights').children).toHaveLength(8);
    expect(text('clock')).toBe('14:32:07 UTC · lag 12 ms');
    expect(text('notification-status')).toBe('● firing');
    expect(text('notification-text')).toBe('DemoGPUThermalThrottling · g042 · 1 alert');
    expect(text('notification-time')).toBe('14:30:07');
    expect(text('error')).toBe('');
    expect(el<HTMLDetailsElement>('settings').open).toBe(false);
    expect(everyMs).toBe(1000);
  });

  describe('the states', () => {
    it('with no scenario: says so, points to the settings, and offers no step', async () => {
      state = { ...state, scenario: null, step: -1 };
      stepAlert = { scenario: null, step: -1, alert: null };
      await open();
      expect(text('scenario-title')).toBe('No scenario');
      expect(text('scenario-where')).toBe('Choose one in the lab settings');
      expect(shown('baseline')).toBe(true);
      expect(text('baseline')?.replace(/\s+/g, ' ')).toContain(
        'some hosts are already in error or in maintenance'
      );
      expect(shown('card')).toBe(false);
      expect(button('next').disabled).toBe(true);
      expect(shown('then')).toBe(false);
      expect(button('autoplay').disabled).toBe(true);
      expect(button('restart').disabled).toBe(true);
      expect(el<HTMLDetailsElement>('settings').open).toBe(true);
    });

    it('selected, not started: names the step Next runs, with no link and no alert', async () => {
      state = { ...state, step: -1 };
      stepAlert = { scenario: 'gpu', step: -1, alert: null };
      await open();
      expect(text('scenario-title')).toBe('GPU failure on g042');
      expect(text('scenario-where')).toBe('Not started');
      expect(shown('baseline')).toBe(true);
      expect(shown('card')).toBe(true);
      expect(text('step-label')).toBe('Not started');
      expect(text('step-expect')).toBe('Next runs step 1, GPU 2 of g042 overheats.');
      expect(shown('step-view')).toBe(false);
      expect(shown('alert')).toBe(false);
      expect(button('next').disabled).toBe(false);
      expect(text('then')).toBe('1 · GPU 2 of g042 overheats');
      expect(button('autoplay').disabled).toBe(false);
      expect(button('restart').disabled).toBe(false);
    });

    it('a step run, more left: the step, its link and what comes next', async () => {
      state = { ...state, step: 2 };
      stepAlert = { scenario: 'gpu', step: 2, alert: { ...XID_PENDING, pending: 0, firing: 1 } };
      await open();
      expect(text('scenario-where')).toBe('Step 3 of 8');
      expect(text('step-label')).toBe('Alertmanager fires GPUXidError');
      expect(text('step-view')).toBe('Overview ↗');
      expect(el('step-view').getAttribute('href')).toBe('/webui/bbui/');
      expect(text('alert-text')).toBe('DemoGPUXidError firing');
      expect(el('alert').dataset.tone).toBe('firing');
      expect(shown('alert-bar')).toBe(false);
      expect(text('then')).toBe('4 · Supervision probe fails, on_fail drains g042');
      expect(button('next').disabled).toBe(false);
    });

    it('a step without a view has no link', async () => {
      state = { ...state, step: 6 };
      stepAlert = { scenario: 'gpu', step: 6, alert: null };
      await open();
      expect(text('step-label')).toBe('Probe now: every probe passes');
      expect(shown('step-view')).toBe(false);
      expect(shown('alert')).toBe(false);
    });

    it('the last step run: Next and Autoplay are off, and Then says it is done', async () => {
      state = { ...state, step: 7 };
      stepAlert = { scenario: 'gpu', step: 7, alert: null };
      await open();
      expect(text('scenario-where')).toBe('Step 8 of 8');
      expect(text('step-label')).toBe('Back to production: end maintenance, resume');
      expect(button('next').disabled).toBe(true);
      expect(button('autoplay').disabled).toBe(true);
      expect(button('restart').disabled).toBe(false);
      expect(text('then')).toBe('Done: the scenario has no step left');
    });
  });

  describe('the writes', () => {
    it('Next refused: the Director keeps its step and says why, and the page reads it again', async () => {
      await open();
      onWrite = () => {
        // As the real Director: the refused step leaves its error set, and autoplay off.
        state = { ...state, auto: false, error: 'g042 is not latched' };
        return { status: 409, body: { error: 'g042 is not latched' } };
      };
      const before = sent.length;
      button('next').click();
      await settle();
      const after = sent.slice(before);
      expect(after[0]).toMatchObject({
        method: 'POST',
        url: '/lab/api/scenario/next',
        raw: '{}',
        type: 'application/json',
      });
      expect(after.slice(1).map((s) => `${s.method} ${s.url}`)).toEqual(
        expect.arrayContaining(['GET /lab/api/state', 'GET /lab/api/step/alert'])
      );
      expect(text('error')).toBe('Stopped: g042 is not latched');
      expect(text('scenario-where')).toBe('Step 2 of 8');
      // The next step that runs, from elsewhere, clears the error on the server: the page
      // follows, and the refusal that set it does not come back.
      state = { ...state, step: 2, error: null };
      await tick();
      expect(text('scenario-where')).toBe('Step 3 of 8');
      expect(text('error')).toBe('');
    });

    it('Autoplay cannot be pressed with no scenario; a refusal that leaves no Director error shows as refused', async () => {
      state = { ...state, scenario: null, step: -1 };
      stepAlert = { scenario: null, step: -1, alert: null };
      await open();
      expect(button('autoplay').disabled).toBe(true);
      button('autoplay').click();
      await settle();
      expect(posts()).toEqual([]);
      onWrite = () => ({ status: 409, body: { error: 'Select a scenario first' } });
      choose('rack');
      await settle();
      expect(posts()).toEqual([
        { url: '/lab/api/scenario', raw: '{"id":"rack"}', type: 'application/json' },
      ]);
      expect(text('error')).toBe('Refused: Select a scenario first');
    });

    it('posts each write as JSON, and draws the state read after it', async () => {
      await open();
      button('next').click();
      await settle();
      expect(text('scenario-where')).toBe('Step 3 of 8');
      button('autoplay').click();
      await settle();
      expect(el('autoplay').getAttribute('aria-pressed')).toBe('true');
      button('autoplay').click();
      await settle();
      expect(el('autoplay').getAttribute('aria-pressed')).toBe('false');
      button('restart').click();
      await settle();
      expect(text('scenario-where')).toBe('Not started');
      choose('rack');
      await settle();
      expect(text('scenario-title')).toBe('Rack r05 power loss');
      el<HTMLInputElement>('freeze').click();
      await settle();
      expect(el<HTMLInputElement>('freeze').checked).toBe(true);
      button('reset').click();
      await settle();
      expect(text('scenario-title')).toBe('No scenario');
      const json = 'application/json';
      expect(posts()).toEqual([
        { url: '/lab/api/scenario/next', raw: '{}', type: json },
        { url: '/lab/api/scenario/autoplay', raw: '{"on":true}', type: json },
        { url: '/lab/api/scenario/autoplay', raw: '{"on":false}', type: json },
        { url: '/lab/api/scenario', raw: '{"id":"gpu"}', type: json },
        { url: '/lab/api/scenario', raw: '{"id":"rack"}', type: json },
        { url: '/lab/api/operation/freeze', raw: '{"on":true}', type: json },
        { url: '/lab/api/reset', raw: '{}', type: json },
      ]);
    });

    describe('one write at a time', () => {
      /** Holds each write's answer until `answerHeld` is called; the Director then moves. */
      let answerHeld: () => void;
      beforeEach(() => {
        answerHeld = () => {};
        onWrite = (path, body) =>
          new Promise<Reply>((resolve) => {
            answerHeld = () => resolve(director(path, body));
          });
      });

      it('a second click on Next while the first waits sends nothing, and every write control is off until the re-read is drawn', async () => {
        await open();
        expect(enabled()).toEqual(WRITE_CONTROLS);
        button('next').click();
        await settle();
        expect(enabled()).toEqual([]);
        button('next').click();
        choose('rack');
        el<HTMLInputElement>('freeze').click();
        button('reset').click();
        await settle();
        // A poll while the write waits draws the state, and keeps them off.
        await tick();
        expect(text('scenario-where')).toBe('Step 2 of 8');
        expect(enabled()).toEqual([]);
        expect(posts()).toEqual([
          { url: '/lab/api/scenario/next', raw: '{}', type: 'application/json' },
        ]);
        answerHeld();
        await settle();
        expect(text('scenario-where')).toBe('Step 3 of 8');
        expect(enabled()).toEqual(WRITE_CONTROLS);
        button('next').click();
        await settle();
        expect(posts()).toHaveLength(2);
      });

      it("they come back with the states table's rules: at the last step, Next and Autoplay stay off", async () => {
        state = { ...state, step: 6 };
        stepAlert = { scenario: 'gpu', step: 6, alert: null };
        await open();
        button('next').click();
        await settle();
        expect(enabled()).toEqual([]);
        answerHeld();
        await settle();
        expect(text('scenario-where')).toBe('Step 8 of 8');
        expect(enabled()).toEqual(['restart', 'reset', 'scenario-select', 'freeze']);
      });

      it('they come back when the re-read fails, as the last drawing had them', async () => {
        await open();
        button('next').click();
        await settle();
        reads.state = () => new Error('Failed to fetch');
        answerHeld();
        await settle();
        expect(text('error')).toBe("The lab's API does not answer");
        expect(text('scenario-where')).toBe('Step 2 of 8');
        expect(enabled()).toEqual(WRITE_CONTROLS);
      });

      it('they come back when the write gets no answer', async () => {
        await open();
        onWrite = () => new Error('Failed to fetch');
        button('next').click();
        await settle();
        expect(enabled()).toEqual(WRITE_CONTROLS);
      });

      it('they stay off while the re-read is held after the answer, and come back once it is drawn', async () => {
        await open();
        onWrite = director;
        let releaseRead: () => void = () => {};
        reads.state = () => {
          reads.state = () => ok(state);
          return new Promise<Reply>((resolve) => (releaseRead = () => resolve(ok(state))));
        };
        button('next').click();
        await settle();
        expect(posts()).toHaveLength(1);
        expect(text('scenario-where')).toBe('Step 2 of 8');
        expect(enabled()).toEqual([]);
        releaseRead();
        await settle();
        expect(text('scenario-where')).toBe('Step 3 of 8');
        expect(enabled()).toEqual(WRITE_CONTROLS);
      });
    });

    it('a write that succeeds clears the last refusal', async () => {
      await open();
      onWrite = () => ({ status: 400, body: { error: 'on must be true or false' } });
      el<HTMLInputElement>('freeze').click();
      await settle();
      expect(text('error')).toBe('Refused: on must be true or false');
      expect(el<HTMLInputElement>('freeze').checked).toBe(false);
      onWrite = director;
      button('next').click();
      await settle();
      expect(text('error')).toBe('');
    });

    it('a refusal stays while the lab stays where it was, and goes once another writer moves it', async () => {
      await open();
      // make lab-reset runs, and the presenter clicks Next before the next poll.
      state = { ...state, scenario: null, step: -1 };
      stepAlert = { scenario: null, step: -1, alert: null };
      onWrite = () => ({ status: 409, body: { error: 'Select a scenario first' } });
      button('next').click();
      await settle();
      expect(text('scenario-title')).toBe('No scenario');
      expect(text('error')).toBe('Refused: Select a scenario first');
      await tick();
      expect(text('error')).toBe('Refused: Select a scenario first');
      // make lab-scenario S=gpu moves the lab to the first step of gpu.
      state = { ...state, scenario: 'gpu', step: 0 };
      stepAlert = { scenario: 'gpu', step: 0, alert: null };
      await tick();
      expect(text('scenario-where')).toBe('Step 1 of 8');
      expect(text('error')).toBe('');
    });
  });

  describe('the server, not the page, says where the scenario is', () => {
    it('follows a poll to another step, and drops the alert of the step before', async () => {
      await open();
      state = { ...state, step: 2 };
      await tick();
      expect(text('scenario-where')).toBe('Step 3 of 8');
      expect(text('step-label')).toBe('Alertmanager fires GPUXidError');
      expect(shown('alert')).toBe(false);
      state = { ...state, scenario: null, step: -1 };
      await tick();
      expect(text('scenario-title')).toBe('No scenario');
      expect(shown('alert')).toBe(false);
      expect(button('next').disabled).toBe(true);
    });

    it('never draws rounds out of order, and skips a tick while the last one waits', async () => {
      await open();
      let answerHeld: (reply: Reply) => void = () => {};
      const older = ok(state);
      reads.state = () => {
        reads.state = () => ok(state);
        return new Promise<Reply>((resolve) => (answerHeld = resolve));
      };
      const held = tick();
      await settle();
      button('next').click();
      await settle();
      expect(text('scenario-where')).toBe('Step 3 of 8');
      const before = sent.length;
      await tick();
      expect(sent.length).toBe(before);
      answerHeld(older);
      await held;
      expect(text('scenario-where')).toBe('Step 3 of 8');
    });

    it('shows the Director error a poll brings, until a step runs', async () => {
      await open();
      state = { ...state, auto: false, error: 'Already in a running job' };
      await tick();
      expect(text('error')).toBe('Stopped: Already in a running job');
      state = { ...state, step: 2, error: null };
      await tick();
      expect(text('error')).toBe('');
    });

    it('sets the scenario choice and the freeze from each poll', async () => {
      await open();
      expect(el<HTMLSelectElement>('scenario-select').value).toBe('gpu');
      expect(el<HTMLInputElement>('freeze').checked).toBe(false);
      expect(shown('alert')).toBe(true);
      state = { ...state, scenario: 'rack', step: -1, operation_frozen: true };
      await tick();
      expect(el<HTMLSelectElement>('scenario-select').value).toBe('rack');
      expect(el<HTMLInputElement>('freeze').checked).toBe(true);
      expect(text('scenario-where')).toBe('Not started');
      expect(shown('alert')).toBe(false);
    });

    it('drops an alert answer about another scenario at the same step', async () => {
      state = { ...state, step: 0 };
      stepAlert = { scenario: 'gpu', step: 0, alert: XID_PENDING };
      await open();
      expect(shown('alert')).toBe(true);
      // The poll that moves to rack's first step still gets gpu's answer for step 0.
      state = { ...state, scenario: 'rack', step: 0 };
      await tick();
      expect(text('scenario-title')).toBe('Rack r05 power loss');
      expect(text('scenario-where')).toBe('Step 1 of 1');
      expect(shown('alert')).toBe(false);
    });

    it('a step the scenarios read does not hold: reads them again, draws no scenario until they answer, and keeps the error line', async () => {
      await open();
      // The lab restarted with a GPU scenario of 12 steps, while the page holds the one of 8.
      const extra = [8, 9, 10, 11].map((n) => step(`Extra step ${n + 1}`, null, null));
      const longer = SCENARIOS.map((s) =>
        s.id === 'gpu' ? { ...s, steps: [...s.steps, ...extra] } : s
      );
      reads.scenarios = () => new Error('Failed to fetch');
      state = { ...state, step: 10, error: 'g042 is not latched' };
      stepAlert = { scenario: 'gpu', step: 10, alert: null };
      await tick();
      expect(text('scenario-title')).toBe('No scenario');
      expect(shown('card')).toBe(false);
      expect(shown('then')).toBe(false);
      expect(enabled()).toEqual(['reset', 'scenario-select', 'freeze']);
      expect(text('error')).toBe('Stopped: g042 is not latched');
      const before = reads_of('scenarios');
      state = { ...state, error: null };
      await tick();
      expect(reads_of('scenarios')).toBe(before + 1);
      expect(text('scenario-title')).toBe('No scenario');
      expect(text('error')).toBe('');
      reads.scenarios = () => ok(longer);
      await tick();
      expect(reads_of('scenarios')).toBe(before + 2);
      expect(text('scenario-title')).toBe('GPU failure on g042');
      expect(text('scenario-where')).toBe('Step 11 of 12');
      expect(text('then')).toBe('12 · Extra step 12');
      const options = [...el<HTMLSelectElement>('scenario-select').options].map((o) => o.value);
      expect(options).toEqual(['', 'gpu', 'rack', 'plan']);
      await tick();
      expect(reads_of('scenarios')).toBe(before + 2);
    });

    it('opens the settings at the first drawing with no scenario and at each move to none, not at every poll', async () => {
      state = { ...state, scenario: null, step: -1 };
      stepAlert = { scenario: null, step: -1, alert: null };
      await open();
      const settings = el<HTMLDetailsElement>('settings');
      expect(settings.open).toBe(true);
      settings.open = false;
      await tick();
      expect(settings.open).toBe(false);
      state = { ...state, scenario: 'gpu' };
      await tick();
      expect(settings.open).toBe(false);
      state = { ...state, scenario: null };
      await tick();
      expect(settings.open).toBe(true);
    });
  });

  describe('the alert', () => {
    it("shows Prometheus's error in the alert's line, with the unknown tone", async () => {
      stepAlert = {
        scenario: 'gpu',
        step: 1,
        alert: {
          ...XID_PENDING,
          for_s: null,
          pending: 0,
          left_s: null,
          error: 'Prometheus did not answer: timed out after 2000 ms',
        },
      };
      await open();
      expect(shown('alert')).toBe(true);
      expect(el('alert').dataset.tone).toBe('unknown');
      expect(text('alert-text')).toBe('Prometheus did not answer: timed out after 2000 ms');
      expect(text('alert-detail')).toBe('');
      expect(shown('alert-bar')).toBe(false);
      expect(text('error')).toBe('');
    });
  });

  describe('health', () => {
    it('at 503: not healthy, the failing part lit, and no API error', async () => {
      health = { status: 503, body: report('loki') };
      await open();
      expect(text('health-word')).toBe('Not healthy');
      expect(el('health-dot').dataset.tone).toBe('err');
      const loki = el('lights').children[5] as HTMLElement;
      expect(loki.title).toBe('loki: not ready: 503');
      expect(loki.dataset.tone).toBe('err');
      expect((el('lights').children[0] as HTMLElement).dataset.tone).toBe('ok');
      expect(text('error')).toBe('');
    });

    it('with no answer: says so, with no light', async () => {
      reads.health = () => new Error('Failed to fetch');
      await open();
      expect(text('health-word')).toBe('No answer');
      expect(el('health-dot').dataset.tone).toBe('unknown');
      expect(el('lights').children).toHaveLength(0);
      expect(text('error')).toBe('');
    });

    it('with a body that is not a report: no answer', async () => {
      reads.health = () => ({ status: 502, body: 'Bad gateway' });
      await open();
      expect(text('health-word')).toBe('No answer');
    });

    it('is read again with the notifications every fifth tick, from the first', async () => {
      await open();
      expect([reads_of('health'), reads_of('notifications')]).toEqual([1, 1]);
      for (let i = 0; i < 4; i += 1) await tick();
      expect([reads_of('health'), reads_of('notifications')]).toEqual([1, 1]);
      expect(reads_of('state')).toBe(5);
      await tick();
      expect([reads_of('health'), reads_of('notifications')]).toEqual([2, 2]);
    });
  });

  describe('failed reads', () => {
    it("says the lab's API does not answer, keeps the drawing, and clears that message only", async () => {
      await open();
      onWrite = () => ({ status: 409, body: { error: 'Select a scenario first' } });
      choose('rack');
      await settle();
      expect(text('error')).toBe('Refused: Select a scenario first');
      reads.state = () => new Error('Failed to fetch');
      await tick();
      expect(text('error')).toBe("The lab's API does not answer");
      expect(text('scenario-title')).toBe('GPU failure on g042');
      expect(text('scenario-where')).toBe('Step 2 of 8');
      expect(shown('alert')).toBe(true);
      reads.state = () => ({ status: 500, body: { error: 'Internal error' } });
      await tick();
      expect(text('error')).toBe("The lab's API does not answer");
      reads.state = () => ok(state);
      await tick();
      expect(text('error')).toBe('Refused: Select a scenario first');
      expect(sent.every((s) => s.signal instanceof AbortSignal)).toBe(true);
      expect(sent.every((s) => s.url.startsWith(API))).toBe(true);
    });

    it('leaves the error line alone while its message stays the same, so it is not announced again', async () => {
      await open();
      reads.state = () => new Error('Failed to fetch');
      await tick();
      const node = el('error').firstChild;
      expect(node?.textContent).toBe("The lab's API does not answer");
      await tick();
      expect(el('error').firstChild).toBe(node);
    });

    it('a failed step/alert read hides the alert line, with no message', async () => {
      await open();
      reads['step/alert'] = () => new Error('Failed to fetch');
      await tick();
      expect(shown('alert')).toBe(false);
      expect(text('scenario-where')).toBe('Step 2 of 8');
      expect(text('error')).toBe('');
    });

    it('a failed notifications read keeps the last one shown', async () => {
      await open();
      notifications = [];
      reads.notifications = () => new Error('Failed to fetch');
      await fiveTicks();
      expect(reads_of('notifications')).toBe(2);
      expect(text('notification-text')).toBe('DemoGPUThermalThrottling · g042 · 1 alert');
      reads.notifications = () => ok({ notifications });
      await fiveTicks();
      expect(text('notification-text')).toBe('None yet');
      expect(shown('notification-status')).toBe(false);
      expect(text('notification-time')).toBe('');
    });

    it('reads the scenarios and the links again at each tick until they answer', async () => {
      reads.scenarios = () => new Error('Failed to fetch');
      await open();
      expect(text('error')).toBe("The lab's API does not answer");
      await tick();
      expect(reads_of('scenarios')).toBe(2);
      reads.scenarios = () => ok(SCENARIOS);
      reads.links = () => ({ status: 503, body: { error: 'Service unavailable' } });
      await tick();
      expect(text('error')).toBe("The lab's API does not answer");
      reads.links = () => ok(links);
      await tick();
      expect(text('scenario-title')).toBe('GPU failure on g042');
      expect(text('error')).toBe('');
      await tick();
      expect([reads_of('scenarios'), reads_of('links')]).toEqual([4, 4]);
    });
  });

  it('writes what the API gives as text, never as markup', async () => {
    notifications = [
      {
        received_at: at(14, 30, 7),
        notification: {
          status: 'firing',
          alerts: [{}],
          groupLabels: {},
          commonLabels: { alertname: '<b>x</b>', host: 'g042' },
        },
      },
    ];
    await open();
    expect(text('notification-text')).toBe('<b>x</b> · g042 · 1 alert');
    expect(document.querySelector('b')).toBeNull();
  });

  describe('the links', () => {
    it('are hidden when the profile publishes none', async () => {
      await open();
      expect(shown('links')).toBe(false);
    });

    it('open each tool in a new tab', async () => {
      links = {
        grafana: 'http://127.0.0.1:18300',
        prometheus: 'http://127.0.0.1:19090',
        alertmanager: 'http://127.0.0.1:19093',
      };
      await open();
      expect(shown('links')).toBe(true);
      for (const [id, href] of [
        ['link-grafana', 'http://127.0.0.1:18300'],
        ['link-prometheus', 'http://127.0.0.1:19090'],
        ['link-alertmanager', 'http://127.0.0.1:19093'],
      ]) {
        const link = el<HTMLAnchorElement>(id);
        expect(shown(id)).toBe(true);
        expect(link.getAttribute('href')).toBe(href);
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener noreferrer');
      }
    });

    it('leave out a tool the profile does not publish', async () => {
      links = { grafana: null, prometheus: 'http://127.0.0.1:19090', alertmanager: null };
      await open();
      expect(shown('links')).toBe(true);
      expect(shown('link-grafana')).toBe(false);
      expect(shown('link-prometheus')).toBe(true);
      expect(shown('link-alertmanager')).toBe(false);
    });
  });

  it('holds to the CSP: one module script by file, no inline script or style', () => {
    const scripts = HTML.match(/<script\b[^>]*>/g) ?? [];
    expect(scripts).toEqual(['<script type="module" src="main.js">']);
    expect(HTML).not.toMatch(/<style\b/i);
    expect(HTML).not.toMatch(/\sstyle\s*=/i);
    expect(HTML).not.toMatch(/\son[a-z]+\s*=/i);
    expect(HTML).toMatch(/<link rel="stylesheet" href="control\.css" \/>/);
  });
});
