import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { isJson } from '../../../server/auth/check';
import type { StepAlert } from '../../../src/sim/scenarios';
import type { Director } from '../../../src/sim/director';
import { hostAnswers } from '../../../src/sim/serialize/exporters';
import { supervisionState } from '../../../src/sim/supervision';
import type { World } from '../../../src/sim/world';
import { LAB_AUTOPLAY_MS } from '../director';
import type { HealthReport } from '../health';
import type { Links } from '../links';
import type { Notifications } from '../notifications';
import type { Proposed } from '../proposed';
import type { StepAlertState } from '../step-alert';
import { parseJson, readBody, send, sendJson } from './body';
import { guard } from './pack';
import type { Page } from './page';
import { PAGE_HEADERS } from './page-headers';
import type { Reply } from './router';

// The lab's control API, under /lab/api/ on its own port, with no login: the demo publishes on
// 127.0.0.1 only and the tests run on a private network. Writes are JSON or nothing. Nothing a
// request does may end the process: whatever throws is a 500 and one log line.

export type ControlDeps = {
  /** The world, read once by each request as it starts: a reset renews it. */
  world(): World;
  director: Director;
  /** Whether the site answers with what BBUI proposes upstream; a reset leaves it as it is. */
  proposed: Proposed;
  notifications: Notifications;
  health(): Promise<HealthReport>;
  /** The live state of a step's alert, read from Prometheus; it never throws. */
  stepAlert(alert: StepAlert): Promise<StepAlertState>;
  /** The links to the lab's tools, null for a tool the profile does not publish. */
  links: Links;
  /** The control page's files, read at start. */
  page: Page;
  now(): number;
  log(line: string): void;
  /** Called after every write: the clock is rearmed and the new lines are printed. */
  afterWrite(): void;
};

const PREFIX = '/lab/api/';
const PAGE_PREFIX = '/lab/';
/** The longest body a write may send; a notification of a row of racks down is about 1 MiB. */
const MAX_BODY = 8 * 1024 * 1024;
const NOT_JSON = 'Writes are JSON (Content-Type: application/json)';
const SELECT_FIRST = 'Select a scenario first';

const ok = (body: unknown): Reply => ({ status: 200, body });
const refuse = (status: number, error: string): Reply => ({ status, body: { error } });

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

type Handler = (body: unknown) => Reply | Promise<Reply>;

export function createControlHandler(deps: ControlDeps): RequestListener {
  const { director, notifications, proposed } = deps;

  function state(): Reply {
    const w = deps.world();
    const { scenario, step, auto, error } = director.getState();
    return ok({
      now: w.now,
      run_start: w.runStart,
      seed: w.seed,
      tick_lag_ms: deps.now() - w.now,
      scenario: scenario?.id ?? null,
      step,
      auto,
      autoplay_ms: LAB_AUTOPLAY_MS,
      error,
      operation_frozen: w.packs.operation.frozen,
    });
  }

  /** The `on` of a body, or the 400. */
  function onOf(body: unknown): boolean | Reply {
    const on = isObject(body) ? body.on : undefined;
    return typeof on === 'boolean' ? on : refuse(400, 'on must be true or false');
  }

  const READS: Record<string, Handler> = {
    state,
    scenarios: () =>
      ok(
        director.scenarios.map(({ id, title, desc, steps }) => ({
          id,
          title,
          desc,
          steps: steps.map((s) => ({
            label: s.label,
            view: s.view === undefined ? null : `/webui/bbui${s.view}`,
            expect: s.expect.text,
            alert: s.expect.alert ?? null,
          })),
        }))
      ),
    'step/alert': async () => {
      // Read once: the answer pairs this step with its own alert, whatever the Director does next.
      const { scenario, step } = director.getState();
      const alert = scenario === null || step < 0 ? undefined : scenario.steps[step].expect.alert;
      return ok({
        scenario: scenario?.id ?? null,
        step,
        alert: alert === undefined ? null : await deps.stepAlert(alert),
      });
    },
    proposed: () => ok({ on: proposed.on() }),
    links: () => ok(deps.links),
    health: async () => {
      const report = await deps.health();
      return { status: report.ok ? 200 : 503, body: report };
    },
    expected() {
      const w = deps.world();
      const names = (keep: (h: World['hosts'][number]) => boolean) =>
        w.hosts.filter(keep).map((h) => h.inv.name);
      return ok({
        not_answering: names((h) => !hostAnswers(w, h)),
        bmc_mute: names((h) => h.power.state === 'bmc'),
        supervision_error: names((h) => supervisionState(h) === 'error'),
      });
    },
    notifications: () => ok({ notifications: notifications.list() }),
  };

  const WRITES: Record<string, Handler> = {
    scenario(body) {
      const id = isObject(body) ? body.id : undefined;
      const known = director.scenarios.find((s) => s.id === id);
      if (known === undefined) {
        const ids = director.scenarios.map((s) => s.id).join(', ');
        return refuse(
          400,
          `Unknown scenario ${typeof id === 'string' ? id : JSON.stringify(id)}: ${ids}`
        );
      }
      director.select(known.id);
      return state();
    },
    'scenario/next'() {
      const { scenario, step } = director.getState();
      if (scenario === null) return refuse(409, SELECT_FIRST);
      if (step >= scenario.steps.length - 1)
        return refuse(409, `${scenario.title} has no step left`);
      director.next();
      const { error } = director.getState();
      return error === null ? state() : refuse(409, error);
    },
    'scenario/autoplay'(body) {
      const on = onOf(body);
      if (typeof on !== 'boolean') return on;
      if (on && director.getState().scenario === null) return refuse(409, SELECT_FIRST);
      director.autoplay(on);
      return state();
    },
    'operation/freeze'(body) {
      const on = onOf(body);
      if (typeof on !== 'boolean') return on;
      director.freezeOperation(on);
      return state();
    },
    proposed(body) {
      const on = onOf(body);
      if (typeof on !== 'boolean') return on;
      proposed.set(on);
      return ok({ on });
    },
    reset() {
      director.reset();
      return state();
    },
    alertmanager(body) {
      if (!isObject(body) || !Array.isArray(body.alerts)) {
        return refuse(
          400,
          'The body must be an Alertmanager webhook: a JSON object with an alerts array'
        );
      }
      notifications.add(body, deps.now());
      return ok({});
    },
  };

  /** The page's files, under /lab/ and outside /lab/api/: GET only, a closed list of names. */
  function servePage(method: string, name: string, res: ServerResponse): void {
    const file = deps.page.get(name === '' ? 'index.html' : name);
    if (file === undefined) {
      sendJson(res, refuse(404, 'Not found'));
      return;
    }
    if (method !== 'GET') {
      sendJson(res, refuse(405, 'Method not allowed'), { Allow: 'GET' });
      return;
    }
    send(
      res,
      200,
      {
        'Content-Type': file.type,
        ...PAGE_HEADERS,
      },
      file.body
    );
  }

  async function answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? '';
    const target = req.url ?? '';
    const cut = target.indexOf('?');
    const full = cut < 0 ? target : target.slice(0, cut);
    if (full.startsWith(PAGE_PREFIX) && !full.startsWith(PREFIX)) {
      servePage(method, full.slice(PAGE_PREFIX.length), res);
      return;
    }
    const name = full.startsWith(PREFIX) ? full.slice(PREFIX.length) : null;
    const allow: string[] = [];
    if (name !== null && Object.hasOwn(READS, name)) allow.push('GET');
    if (name !== null && Object.hasOwn(WRITES, name)) allow.push('POST');
    if (name === null || allow.length === 0) {
      sendJson(res, refuse(404, 'Not found'));
      return;
    }
    if (!allow.includes(method)) {
      sendJson(res, refuse(405, 'Method not allowed'), { Allow: allow.join(', ') });
      return;
    }
    if (method === 'GET') {
      sendJson(res, await READS[name](undefined));
      return;
    }
    if (!isJson(req.headers['content-type'])) {
      sendJson(res, refuse(415, NOT_JSON));
      return;
    }
    const raw = await readBody(req, MAX_BODY);
    if (raw === null) {
      sendJson(res, refuse(413, 'The body is over 8 MiB'));
      return;
    }
    const body = parseJson(raw);
    if (body === undefined) {
      sendJson(res, refuse(400, 'The body must be JSON'));
      return;
    }
    let reply: Reply;
    try {
      reply = await WRITES[name](body);
    } finally {
      // A write that threw may have changed the world before it did.
      deps.afterWrite();
    }
    sendJson(res, reply);
  }

  return (req, res) => {
    guard(answer(req, res), res, `${req.method ?? ''} ${req.url ?? ''}`, deps.log);
  };
}
