// @ts-check
import { alertView, clockLine, duration, healthView, notificationView, viewName } from './view.js';

// The lab's control page: it polls the control API, draws what the server holds, and posts the
// Director's writes. It never guesses: after each write it reads the state again, and a round of
// reads older than the last one drawn is dropped, so two pages, or a page and `make lab-scenario`,
// never disagree for long. Every string the API gives is written with textContent.

/** @typedef {import('./view.js').StepAlertState} StepAlertState */
/** @typedef {import('./view.js').HealthReport} HealthReport */
/** @typedef {import('./view.js').NotificationEntry} NotificationEntry */
/** @typedef {import('./view.js').AlertView} AlertView */
/** @typedef {import('./view.js').HealthView} HealthView */
/** @typedef {import('./view.js').NotificationView} NotificationView */

/**
 * `GET /lab/api/state`.
 * @typedef {object} State
 * @property {number} now The world clock, in ms.
 * @property {number} run_start
 * @property {number} seed
 * @property {number} tick_lag_ms
 * @property {string | null} scenario
 * @property {number} step The step last run, -1 before the first.
 * @property {boolean} auto
 * @property {number} autoplay_ms
 * @property {string | null} error The Director's last refusal, until a step runs.
 * @property {boolean} operation_frozen
 */

/**
 * @typedef {object} Step
 * @property {string} label
 * @property {string | null} view The step's page in BBUI, under /webui/bbui/.
 * @property {string} expect What must appear once the step has run.
 * @property {{ name: string; hosts: string } | null} alert
 */

/** @typedef {{ id: string; title: string; desc: string; steps: Step[] }} Scenario */

/**
 * `GET /lab/api/step/alert`: the alert of the step the Director was at when it answered.
 * @typedef {{ scenario: string | null; step: number; alert: StepAlertState | null }} StepAlertAnswer
 */

/** @typedef {{ grafana: string | null; prometheus: string | null; alertmanager: string | null }} Links */

/** @typedef {{ scenarios: Scenario[]; links: Links }} Catalog */

/**
 * An answer: its status and its JSON body, undefined when the body is not JSON.
 * @typedef {{ status: number; body: unknown }} Answer
 */

/**
 * @typedef {object} Deps
 * @property {Document} doc
 * @property {typeof fetch} fetch
 * @property {(run: () => Promise<void>, ms: number) => void} every
 */

const API = '/lab/api/';
/** A request that hangs ends as a failed one, so the next tick runs. */
const TIMEOUT_MS = 5000;
const POLL_MS = 1000;
/** The health and the notifications are read at one tick in this many, from the first. */
const SLOW_EVERY = 5;
const NO_ANSWER = "The lab's API does not answer";

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v */
const isTextOrNull = (v) => v === null || typeof v === 'string';
/** @param {unknown} v */
const isNumberOrNull = (v) => v === null || typeof v === 'number';

/**
 * @param {unknown} v
 * @returns {v is State}
 */
function isState(v) {
  return (
    isObject(v) &&
    typeof v.now === 'number' &&
    typeof v.tick_lag_ms === 'number' &&
    isTextOrNull(v.scenario) &&
    Number.isInteger(v.step) &&
    typeof v.auto === 'boolean' &&
    typeof v.autoplay_ms === 'number' &&
    isTextOrNull(v.error) &&
    typeof v.operation_frozen === 'boolean'
  );
}

/**
 * @param {unknown} v
 * @returns {v is Step}
 */
const isStep = (v) =>
  isObject(v) &&
  typeof v.label === 'string' &&
  isTextOrNull(v.view) &&
  typeof v.expect === 'string';

/**
 * @param {unknown} v
 * @returns {v is Scenario[]}
 */
const isScenarios = (v) =>
  Array.isArray(v) &&
  v.every(
    (s) =>
      isObject(s) &&
      typeof s.id === 'string' &&
      typeof s.title === 'string' &&
      Array.isArray(s.steps) &&
      s.steps.length > 0 &&
      s.steps.every(isStep)
  );

/**
 * @param {unknown} v
 * @returns {v is Links}
 */
const isLinks = (v) =>
  isObject(v) &&
  isTextOrNull(v.grafana) &&
  isTextOrNull(v.prometheus) &&
  isTextOrNull(v.alertmanager);

/**
 * @param {unknown} v
 * @returns {v is StepAlertState}
 */
const isStepAlertState = (v) =>
  isObject(v) &&
  typeof v.name === 'string' &&
  typeof v.total === 'number' &&
  typeof v.pending === 'number' &&
  typeof v.firing === 'number' &&
  isNumberOrNull(v.for_s) &&
  isNumberOrNull(v.left_s) &&
  isTextOrNull(v.error);

/**
 * @param {unknown} v
 * @returns {v is StepAlertAnswer}
 */
const isStepAlertAnswer = (v) =>
  isObject(v) &&
  isTextOrNull(v.scenario) &&
  typeof v.step === 'number' &&
  (v.alert === null || isStepAlertState(v.alert));

/**
 * @param {unknown} v
 * @returns {v is HealthReport}
 */
const isHealthReport = (v) =>
  isObject(v) &&
  typeof v.ok === 'boolean' &&
  Array.isArray(v.parts) &&
  v.parts.every(
    (p) =>
      isObject(p) &&
      typeof p.name === 'string' &&
      typeof p.ok === 'boolean' &&
      typeof p.detail === 'string'
  );

/**
 * The newest notification is the only one read: the list is checked that far.
 * @param {unknown} v
 * @returns {v is { notifications: NotificationEntry[] }}
 */
const isNotifications = (v) =>
  isObject(v) &&
  Array.isArray(v.notifications) &&
  (v.notifications.length === 0 ||
    (isObject(v.notifications[0]) && Number.isFinite(v.notifications[0].received_at)));

/**
 * @template {HTMLElement} T
 * @param {Document} doc
 * @param {string} id
 * @param {{ new (): T }} type
 * @returns {T}
 */
function find(doc, id, type) {
  const found = doc.getElementById(id);
  if (!(found instanceof type)) throw new Error(`The page has no ${type.name} #${id}`);
  return found;
}

/** @param {Document} doc */
function elements(doc) {
  /** @param {string} id */
  const el = (id) => find(doc, id, HTMLElement);
  return {
    healthDot: el('health-dot'),
    healthWord: el('health-word'),
    clock: el('clock'),
    lights: el('lights'),
    title: el('scenario-title'),
    where: el('scenario-where'),
    baseline: el('baseline'),
    card: el('card'),
    stepLabel: el('step-label'),
    stepShow: el('step-show'),
    stepView: find(doc, 'step-view', HTMLAnchorElement),
    stepExpect: el('step-expect'),
    alert: el('alert'),
    alertText: el('alert-text'),
    alertDetail: el('alert-detail'),
    alertTrack: el('alert-track'),
    alertBar: el('alert-bar'),
    next: find(doc, 'next', HTMLButtonElement),
    thenPanel: el('then-panel'),
    then: el('then'),
    autoplay: find(doc, 'autoplay', HTMLButtonElement),
    restart: find(doc, 'restart', HTMLButtonElement),
    error: el('error'),
    notificationStatus: el('notification-status'),
    notificationText: el('notification-text'),
    notificationTime: el('notification-time'),
    settings: find(doc, 'settings', HTMLDetailsElement),
    select: find(doc, 'scenario-select', HTMLSelectElement),
    freeze: find(doc, 'freeze', HTMLInputElement),
    reset: find(doc, 'reset', HTMLButtonElement),
    links: el('links'),
    grafana: find(doc, 'link-grafana', HTMLAnchorElement),
    prometheus: find(doc, 'link-prometheus', HTMLAnchorElement),
    alertmanager: find(doc, 'link-alertmanager', HTMLAnchorElement),
  };
}

/** @typedef {ReturnType<typeof elements>} Elements */

/**
 * The scenario choice and the links, drawn once the catalog has answered.
 * @param {Elements} els
 * @param {Document} doc
 * @param {Catalog} catalog
 */
function drawCatalog(els, doc, catalog) {
  // Read again when the lab's scenarios changed: the options of the last read go, the placeholder stays.
  for (const option of [...els.select.options]) if (option.value !== '') option.remove();
  for (const scenario of catalog.scenarios) {
    const option = doc.createElement('option');
    option.value = scenario.id;
    option.textContent = scenario.title;
    els.select.append(option);
  }
  /** @type {[HTMLAnchorElement, string | null][]} */
  const links = [
    [els.grafana, catalog.links.grafana],
    [els.prometheus, catalog.links.prometheus],
    [els.alertmanager, catalog.links.alertmanager],
  ];
  for (const [link, url] of links) {
    link.hidden = url === null;
    if (url !== null) link.href = url;
  }
  els.links.hidden = links.every(([, url]) => url === null);
}

/**
 * @param {Elements} els
 * @param {string | null} view
 */
function drawLink(els, view) {
  els.stepShow.hidden = view === null;
  if (view === null) return;
  els.stepView.href = view;
  els.stepView.textContent = `${viewName(view)} ↗`;
}

/**
 * The alert's line in the card, or none.
 * @param {Elements} els
 * @param {StepAlertState | null} alert
 */
function drawAlert(els, alert) {
  els.alert.hidden = alert === null;
  if (alert === null) return;
  const view = alertView(alert);
  els.alert.dataset.tone = view.tone;
  els.alertText.textContent = view.text;
  els.alertDetail.textContent = view.detail;
  els.alertTrack.hidden = view.bar === null;
  // Through the CSSOM, which the CSP allows: it refuses a style attribute in the markup.
  els.alertBar.style.width = `${Math.round((view.bar ?? 0) * 100)}%`;
}

/** @param {Elements} els */
function drawNoScenario(els) {
  els.title.textContent = 'No scenario';
  els.where.textContent = 'Choose one in the lab settings';
  els.baseline.hidden = false;
  els.card.hidden = true;
  drawAlert(els, null);
  els.thenPanel.hidden = true;
}

/**
 * @param {Elements} els
 * @param {Scenario} scenario
 * @param {number} step
 * @param {StepAlertAnswer | null} stepAlert
 */
function drawScenario(els, scenario, step, stepAlert) {
  const { steps } = scenario;
  const last = step >= steps.length - 1;
  els.title.textContent = scenario.title;
  els.where.textContent = step < 0 ? 'Not started' : `Step ${step + 1} of ${steps.length}`;
  els.baseline.hidden = step >= 0;
  els.card.hidden = false;
  if (step < 0) {
    els.stepLabel.textContent = 'Not started';
    els.stepExpect.textContent = `Next runs step 1, ${steps[0].label}.`;
    drawLink(els, null);
    drawAlert(els, null);
  } else {
    els.stepLabel.textContent = steps[step].label;
    els.stepExpect.textContent = steps[step].expect;
    drawLink(els, steps[step].view);
    // An answer about another step than the state's is not this step's alert.
    const own = stepAlert !== null && stepAlert.scenario === scenario.id && stepAlert.step === step;
    drawAlert(els, own ? stepAlert.alert : null);
  }
  els.thenPanel.hidden = false;
  els.then.textContent = last
    ? 'Done: the scenario has no step left'
    : `${step + 2} · ${steps[step + 1].label}`;
}

/**
 * @param {Elements} els
 * @param {Document} doc
 * @param {HealthView} view
 */
function drawHealth(els, doc, view) {
  els.healthDot.dataset.tone = view.tone;
  els.healthWord.textContent = view.word;
  els.lights.replaceChildren(
    ...view.lights.map((light) => {
      const dot = doc.createElement('span');
      dot.className = 'dot';
      dot.dataset.tone = light.ok ? 'ok' : 'err';
      dot.title = light.title;
      return dot;
    })
  );
}

/**
 * @param {Elements} els
 * @param {NotificationView} view
 */
function drawNotification(els, view) {
  els.notificationStatus.hidden = view.status === 'none';
  els.notificationStatus.dataset.tone = view.status;
  els.notificationStatus.textContent = view.status === 'none' ? '' : `● ${view.status}`;
  els.notificationText.textContent = view.text;
  els.notificationTime.textContent = view.time;
}

/**
 * The text of a refused write: the API's error, or its status when it gave none.
 * @param {Answer} answer
 */
const refusal = (answer) =>
  isObject(answer.body) && typeof answer.body.error === 'string'
    ? answer.body.error
    : `HTTP ${answer.status}`;

/**
 * Starts the page: it resolves once the first round is drawn, or once it has failed and the error
 * line says so. `every` then runs a tick each second.
 * @param {Deps} deps
 * @returns {Promise<void>}
 */
export async function startPage(deps) {
  const { doc } = deps;
  const els = elements(doc);
  /** The scenarios and the links: read at each tick until both have answered. @type {Catalog | null} */
  let catalog = null;
  /**
   * The last state drawn names a scenario or a step the catalog does not hold: the lab restarted
   * with other scenarios while the page stayed open. The catalog is read again at each tick for as
   * long as that lasts, answered or not, and the state is drawn as with no scenario meanwhile.
   */
  let catalogStale = false;
  /** The last state drawn. @type {State | null} */
  let shown = null;
  /** The scenario of the last drawing, undefined before the first. @type {string | null | undefined} */
  let lastScenario;
  /** The last round drawn got no state. */
  let apiDown = false;
  /**
   * The last write's refusal, until a write succeeds, a Director error stands for it, or another
   * writer moves the lab. @type {string | null}
   */
  let refused = null;
  /**
   * The scenario and step of the first state drawn after the refusal, undefined until then.
   * @type {string | undefined}
   */
  let refusedAt;
  /** The number of the last round started, and of the last one drawn. */
  let started = 0;
  let drawn = 0;
  /** A write and its re-read are not done: every write control is off, and no other write is sent. */
  let writing = false;
  /** A tick's reads are not all answered: the next tick is skipped. */
  let ticking = false;
  let ticks = 0;

  /**
   * One request to the control API; null when it got no answer (refused, cut or timed out).
   * @param {string} path
   * @param {RequestInit} [init]
   * @returns {Promise<Answer | null>}
   */
  async function call(path, init = {}) {
    let response;
    try {
      response = await deps.fetch(API + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      return null;
    }
    // A body that is not JSON, or that the timeout cut, is no body: the reads check what they got.
    const body = await response.json().catch(() => undefined);
    return { status: response.status, body };
  }

  async function readCatalog() {
    const [scenarios, links] = await Promise.all([call('scenarios'), call('links')]);
    if (scenarios === null || scenarios.status !== 200 || !isScenarios(scenarios.body)) return;
    if (links === null || links.status !== 200 || !isLinks(links.body)) return;
    catalog = { scenarios: scenarios.body, links: links.body };
    drawCatalog(els, doc, catalog);
  }

  /** @returns {Promise<{ state: State; stepAlert: StepAlertAnswer | null } | null>} */
  async function readState() {
    const [state, alert] = await Promise.all([call('state'), call('step/alert')]);
    if (state === null || state.status !== 200 || !isState(state.body)) return null;
    // A failed step/alert read only hides the alert's line.
    const stepAlert =
      alert !== null && alert.status === 200 && isStepAlertAnswer(alert.body) ? alert.body : null;
    return { state: state.body, stepAlert };
  }

  function errorLine() {
    if (apiDown) return NO_ANSWER;
    if (shown !== null && shown.error !== null) return `Stopped: ${shown.error}`;
    if (refused !== null) return `Refused: ${refused}`;
    return '';
  }

  /**
   * The state's scenario, if the catalog holds it and the state's step; undefined otherwise.
   * @param {State} state
   * @returns {Scenario | undefined}
   */
  function knownScenario(state) {
    const scenario = catalog?.scenarios.find((s) => s.id === state.scenario);
    if (scenario === undefined || state.step < -1 || state.step >= scenario.steps.length) {
      return undefined;
    }
    return scenario;
  }

  /**
   * The write controls, from the last state drawn: the states table's rules, and all off while a
   * write is in flight, so that a double click never runs two steps.
   */
  function drawControls() {
    const state = shown;
    const scenario = state === null ? undefined : knownScenario(state);
    const last =
      state !== null && scenario !== undefined && state.step >= scenario.steps.length - 1;
    els.next.disabled = writing || scenario === undefined || last;
    els.autoplay.disabled = writing || scenario === undefined || last;
    els.restart.disabled = writing || scenario === undefined;
    els.select.disabled = writing;
    els.freeze.disabled = writing;
    els.reset.disabled = writing;
  }

  /**
   * @param {State} state
   * @param {StepAlertAnswer | null} stepAlert
   */
  function drawState(state, stepAlert) {
    shown = state;
    // A Director error is what the line says from now on; once a step clears it, the refusal
    // that came with it is stale and must not come back.
    if (state.error !== null) refused = null;
    // A refusal answers the lab where it stood: once a state elsewhere is drawn, another writer
    // moved it, and the refusal is stale.
    if (refused !== null) {
      const at = JSON.stringify([state.scenario, state.step]);
      if (refusedAt === undefined) refusedAt = at;
      else if (refusedAt !== at) refused = null;
    }
    els.clock.textContent = clockLine(state.now, state.tick_lag_ms);
    els.autoplay.textContent = `Autoplay, every ${duration(state.autoplay_ms / 1000)}`;
    els.autoplay.setAttribute('aria-pressed', String(state.auto));
    els.select.value = state.scenario ?? '';
    els.freeze.checked = state.operation_frozen;
    const scenario = knownScenario(state);
    catalogStale = state.scenario !== null && scenario === undefined;
    if (scenario === undefined) drawNoScenario(els);
    else drawScenario(els, scenario, state.step, stepAlert);
    drawControls();
    // Opened at the first drawing and at a move to none, not at every poll: the presenter may close them.
    if (state.scenario === null && lastScenario !== null) els.settings.open = true;
    lastScenario = state.scenario;
  }

  /** One round: the state and the step's alert, drawn unless a later round was drawn first. */
  async function refresh() {
    started += 1;
    const round = started;
    const read = catalog === null ? null : await readState();
    if (round < drawn) return;
    drawn = round;
    // A poll that fails keeps the last drawing, and says so.
    apiDown = read === null;
    if (read !== null) drawState(read.state, read.stepAlert);
    // The line is a live region: written again with the same text, it would be announced again.
    const line = errorLine();
    if (els.error.textContent !== line) els.error.textContent = line;
  }

  async function readHealth() {
    const answer = await call('health');
    // 200 and 503 both carry a report; anything else is no answer.
    const report = answer !== null && isHealthReport(answer.body) ? answer.body : null;
    drawHealth(els, doc, healthView(report));
  }

  async function readNotifications() {
    const answer = await call('notifications');
    // A failed read keeps the last one shown.
    if (answer === null || answer.status !== 200 || !isNotifications(answer.body)) return;
    drawNotification(els, notificationView(answer.body.notifications[0]));
  }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const slow = ticks % SLOW_EVERY === 0;
      ticks += 1;
      if (catalog === null || catalogStale) await readCatalog();
      await Promise.all([
        refresh(),
        slow ? readHealth() : undefined,
        slow ? readNotifications() : undefined,
      ]);
    } finally {
      ticking = false;
    }
  }

  /**
   * Posts a write, then reads the state again at once, whatever the answer. A write that got no
   * answer leaves the line to that read: the state it gets says whether the write took. One write
   * at a time: the controls are off until the re-read is drawn or has failed, and any write asked
   * for meanwhile is dropped.
   * @param {string} path
   * @param {Record<string, unknown>} body
   */
  async function write(path, body) {
    if (writing) return;
    writing = true;
    drawControls();
    try {
      const answer = await call(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (answer !== null) {
        refused = answer.status === 200 ? null : refusal(answer);
        refusedAt = undefined;
      }
      await refresh();
    } finally {
      writing = false;
      drawControls();
    }
  }

  els.next.addEventListener('click', () => void write('scenario/next', {}));
  els.autoplay.addEventListener('click', () => {
    void write('scenario/autoplay', { on: !(shown?.auto ?? false) });
  });
  els.restart.addEventListener('click', () => {
    const id = shown?.scenario ?? null;
    if (id !== null) void write('scenario', { id });
  });
  els.select.addEventListener('change', () => void write('scenario', { id: els.select.value }));
  els.freeze.addEventListener('change', () => {
    void write('operation/freeze', { on: els.freeze.checked });
  });
  els.reset.addEventListener('click', () => void write('reset', {}));

  deps.every(tick, POLL_MS);
  await tick();
}
