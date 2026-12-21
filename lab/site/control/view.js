// @ts-check

// The control page's text and numbers, made from the control API's answers. Pure functions: the
// page draws what they give, and the tests read them without a page.

/**
 * The live state of a step's alert, as `GET /lab/api/step/alert` gives it (lab/site/step-alert.ts).
 * @typedef {object} StepAlertState
 * @property {string} name
 * @property {string} hosts
 * @property {number | null} for_s The rule's `for`, in seconds; null when Prometheus did not say.
 * @property {number} total How many hosts `hosts` names.
 * @property {number} pending
 * @property {number} firing
 * @property {number | null} left_s Whole seconds before the first pending one fires; null when none is pending.
 * @property {string | null} error Why the state is unknown.
 */

/**
 * @typedef {object} HealthPart
 * @property {string} name
 * @property {boolean} ok
 * @property {string} detail
 */

/**
 * `GET /lab/api/health`, with a 200 or a 503.
 * @typedef {{ ok: boolean; parts: HealthPart[] }} HealthReport
 */

/**
 * One entry of `GET /lab/api/notifications`: an Alertmanager webhook body, as it came.
 * @typedef {{ received_at: number; notification: unknown }} NotificationEntry
 */

/** @typedef {{ tone: 'pending' | 'firing' | 'idle' | 'unknown'; text: string; detail: string; bar: number | null }} AlertView */
/** @typedef {{ status: 'firing' | 'resolved' | 'none'; text: string; time: string }} NotificationView */
/** @typedef {{ word: 'Healthy' | 'Not healthy' | 'No answer'; tone: 'ok' | 'err' | 'unknown'; lights: { ok: boolean; title: string }[] }} HealthView */

const BBUI = '/webui/bbui';

/** @type {Readonly<Record<string, string>>} */
const PAGES = { '/': 'Overview', '/alerts': 'Alerts', '/slurm': 'Slurm' };

/**
 * The text of a step's link into BBUI, from its path there.
 * @param {string} view
 * @returns {string}
 */
export function viewName(view) {
  const path = view.startsWith(BBUI) ? view.slice(BBUI.length) || '/' : view;
  const host = /^\/hosts\/([^/?#]+)$/.exec(path);
  if (host !== null) return host[1];
  if (Object.hasOwn(PAGES, path)) return PAGES[path];
  if (/^\/operations(?:[/?#]|$)/.test(path)) return 'Operations';
  return path;
}

/**
 * @param {number} seconds
 * @returns {string}
 */
export function duration(seconds) {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  if (minutes === 0) return `${rest} s`;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** @param {number} n */
const within01 = (n) => Math.min(1, Math.max(0, n));

/**
 * The alert's line in the step's card, and the fill of its bar (null for no bar).
 * @param {StepAlertState} alert
 * @returns {AlertView}
 */
export function alertView(alert) {
  const { name, total, pending, firing, for_s: forS, left_s: leftS } = alert;
  if (alert.error !== null) return { tone: 'unknown', text: alert.error, detail: '', bar: null };
  if (total > 0 && firing === total) {
    const detail = total > 1 ? `on all ${total} hosts` : '';
    return { tone: 'firing', text: `${name} firing`, detail, bar: null };
  }
  if (pending > 0) {
    const detail = [];
    if (forS !== null) detail.push(`for ${duration(forS)}`);
    if (leftS !== null) detail.push(leftS === 0 ? 'about to fire' : `${leftS} s left`);
    if (total > 1) detail.push(`${firing} firing, ${pending} pending of ${total}`);
    const bar =
      forS !== null && forS > 0 && leftS !== null ? within01((forS - leftS) / forS) : null;
    return {
      tone: 'pending',
      text: `${name} pending in Prometheus`,
      detail: detail.join(' · '),
      bar,
    };
  }
  if (firing > 0) {
    return {
      tone: 'firing',
      text: `${name} firing`,
      detail: `on ${firing} of ${total} hosts`,
      bar: null,
    };
  }
  return { tone: 'idle', text: `${name} not active yet`, detail: '', bar: null };
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A label of a webhook body's label set, or undefined when it has none.
 * @param {unknown} labels
 * @param {string} key
 * @returns {string | undefined}
 */
function label(labels, key) {
  const value = isObject(labels) ? labels[key] : undefined;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** @param {number} ms */
const utcTime = (ms) => new Date(ms).toISOString().slice(11, 19);

/**
 * The last notification's line. The body is whatever Alertmanager, or anyone, posted to the
 * webhook: every field is checked before it is read.
 * @param {NotificationEntry | undefined} entry
 * @returns {NotificationView}
 */
export function notificationView(entry) {
  if (entry === undefined) return { status: 'none', text: 'None yet', time: '' };
  const body = isObject(entry.notification) ? entry.notification : {};
  const name = label(body.commonLabels, 'alertname') ?? label(body.groupLabels, 'alertname');
  const rack = label(body.commonLabels, 'rack');
  const where =
    label(body.commonLabels, 'host') ?? (rack === undefined ? undefined : `rack ${rack}`);
  const count = Array.isArray(body.alerts) ? body.alerts.length : 0;
  const text = [name, where, `${count} ${count === 1 ? 'alert' : 'alerts'}`]
    .filter((part) => part !== undefined)
    .join(' · ');
  const status = body.status === 'firing' || body.status === 'resolved' ? body.status : 'none';
  return { status, text, time: utcTime(entry.received_at) };
}

/**
 * The world clock, in UTC, and how far the site's tick runs behind the wall clock.
 * @param {number} now
 * @param {number} lagMs
 * @returns {string}
 */
export function clockLine(now, lagMs) {
  return `${utcTime(now)} UTC · lag ${Math.round(lagMs)} ms`;
}

/**
 * The health row: a word for the whole and one light per part. Null is no report at all.
 * @param {HealthReport | null} report
 * @returns {HealthView}
 */
export function healthView(report) {
  if (report === null) return { word: 'No answer', tone: 'unknown', lights: [] };
  return {
    word: report.ok ? 'Healthy' : 'Not healthy',
    tone: report.ok ? 'ok' : 'err',
    lights: report.parts.map((part) => ({ ok: part.ok, title: `${part.name}: ${part.detail}` })),
  };
}
