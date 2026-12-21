import { expand } from '../../src/data/nodeset';
import type { StepAlert } from '../../src/sim/scenarios';
import { describeError } from './health';

// The live state of the alert a step must raise: read from Prometheus's rules API, so the page
// shows what Prometheus holds, not what the lab guesses.

export type StepAlertState = {
  name: string;
  hosts: string;
  /** The rule's `for`, in seconds, as Prometheus has it loaded; null when it has no such rule or did not answer. */
  for_s: number | null;
  /** How many hosts `hosts` names. */
  total: number;
  /** Hosts of `hosts` with an alert of that rule pending and none firing. */
  pending: number;
  /** Hosts of `hosts` with an alert of that rule firing. */
  firing: number;
  /** Whole seconds before the first pending one fires, never below 0; null when none is pending. */
  left_s: number | null;
  /** Why the state is unknown; null otherwise. */
  error: string | null;
};

type Deps = { prometheus: string; now(): number; timeoutMs?: number };

const DEFAULT_TIMEOUT_MS = 2000;

type RuleAlert = { host: string; state: string; activeAt: string; duration: number };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * `activeAt` has up to nine fraction digits. ECMAScript's date format has three, and engines may
 * refuse more: keep three.
 */
function parseActiveAt(text: string): number {
  return Date.parse(text.replace(/(\.\d{3})\d*/, '$1'));
}

/** The rules of `name`, in every group: the first one's `for` and every alert, or null if not rules. */
function rulesNamed(
  body: unknown,
  name: string
): { forS: number | null; alerts: RuleAlert[]; found: boolean } | null {
  const groups = isObject(body) && isObject(body.data) ? body.data.groups : undefined;
  if (!Array.isArray(groups)) return null;
  let forS: number | null = null;
  let found = false;
  const alerts: RuleAlert[] = [];
  for (const group of groups) {
    if (!isObject(group) || !Array.isArray(group.rules)) return null;
    for (const rule of group.rules) {
      if (!isObject(rule)) return null;
      if (rule.name !== name) continue;
      const duration = typeof rule.duration === 'number' ? rule.duration : 0;
      if (!found) forS = duration;
      found = true;
      for (const a of Array.isArray(rule.alerts) ? rule.alerts : []) {
        if (!isObject(a) || !isObject(a.labels)) continue;
        const { host } = a.labels;
        if (typeof host !== 'string') continue;
        if (typeof a.state !== 'string' || typeof a.activeAt !== 'string') continue;
        alerts.push({ host, state: a.state, activeAt: a.activeAt, duration });
      }
    }
  }
  return { forS, alerts, found };
}

export async function readStepAlert(deps: Deps, alert: StepAlert): Promise<StepAlertState> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const hosts = expand(alert.hosts);
  const unknown = (error: string): StepAlertState => ({
    ...alert,
    for_s: null,
    total: hosts.length,
    pending: 0,
    firing: 0,
    left_s: null,
    error,
  });
  const query = new URLSearchParams({ type: 'alert' });
  query.append('rule_name[]', alert.name);
  let status: number;
  let text: string;
  try {
    const response = await fetch(`${deps.prometheus}/api/v1/rules?${query}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    return unknown(describeError(error, timeoutMs));
  }
  if (status !== 200) return unknown(`Prometheus answered ${status}`);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return unknown('Prometheus answered something else than JSON');
  }
  const rules = rulesNamed(body, alert.name);
  if (rules === null) return unknown('Prometheus answered something else than rules');
  if (!rules.found) return unknown(`${alert.name} is not loaded in Prometheus`);

  const mine = new Set(hosts);
  const firing = new Set<string>();
  const pending = new Map<string, number>();
  for (const a of rules.alerts) {
    if (!mine.has(a.host)) continue;
    if (a.state === 'firing') firing.add(a.host);
    else if (a.state === 'pending') {
      const fires = parseActiveAt(a.activeAt) + a.duration * 1000;
      if (Number.isNaN(fires)) continue;
      pending.set(a.host, Math.min(pending.get(a.host) ?? Infinity, fires));
    }
  }
  const stillPending = [...pending].filter(([host]) => !firing.has(host)).map(([, fires]) => fires);
  const left =
    stillPending.length === 0
      ? null
      : Math.max(0, Math.ceil((Math.min(...stillPending) - deps.now()) / 1000));
  return {
    ...alert,
    for_s: rules.forS,
    total: hosts.length,
    pending: stillPending.length,
    firing: firing.size,
    left_s: left,
    error: null,
  };
}
