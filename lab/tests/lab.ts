import { isLivePlan } from '../../src/data/plans';
import type {
  BbuiBoard,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiPlan,
  LokiQueryResponse,
} from '../../src/data/wire';

// What the lab tests share. `make lab-test` runs them in the runner of lab/compose.test.yml, on the
// lab's network, which sets the LAB_ variables below.

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} is not set: run the lab tests with \`make lab-test\`.`);
  }
  return value;
}

/** Apache, in front of the packs: `http://apache`. */
export const HTTP = setting('LAB_HTTP');
/** The site's management host, where the packs and slurmrestd listen: `mg1`. */
export const SITE = setting('LAB_SITE');

/** Prometheus, on the lab's network: `http://prometheus:9090`. */
export const PROMETHEUS = setting('LAB_PROMETHEUS');
/** Alertmanager: `http://alertmanager:9093`. */
export const ALERTMANAGER = setting('LAB_ALERTMANAGER');
/** The site's control API host: `http://site:8081`; the API is under `/lab/api/`. */
export const CONTROL = setting('LAB_CONTROL');
/** Loki: `http://loki:3100`. */
export const LOKI = setting('LAB_LOKI');

/** The lab's accounts, from the header of lab/users/users.yml. */
export const PASSWORDS: Record<'alice' | 'jdoe' | 'mlefevre' | 'akim', string> = {
  alice: 'alice-lab',
  jdoe: 'jdoe-lab',
  mlefevre: 'mlefevre-lab',
  akim: 'akim-lab',
};

type CallOptions = {
  /** Logs in with Basic, with `password`. */
  user?: string;
  password?: string;
  method?: string;
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as a form, as it is. */
  form?: string;
  headers?: Record<string, string>;
};

/** A request, as BBUI or a browser sends it. */
export function call(url: string, options: CallOptions = {}): Promise<Response> {
  const { user, password, method = 'GET', json, form } = options;
  const headers: Record<string, string> = { ...options.headers };
  if (user !== undefined) {
    if (password === undefined) throw new Error(`no password given for ${user}`);
    headers.Authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  }
  let body: string | undefined;
  if (json !== undefined) {
    body = JSON.stringify(json);
    headers['Content-Type'] = 'application/json';
  } else if (form !== undefined) {
    body = form;
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  return fetch(url, { method, headers, body });
}

async function getJson<T>(url: string): Promise<T> {
  const res = await call(url);
  if (res.status !== 200) throw new Error(`GET ${url}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** The `data` of a Prometheus API answer. */
async function promData<T>(path: string): Promise<T> {
  const body = await getJson<{ status: string; data: T }>(`${PROMETHEUS}${path}`);
  if (body.status !== 'success') throw new Error(`${path}: ${JSON.stringify(body)}`);
  return body.data;
}

/** An instant query: the series it gives, with their labels and `[time, value]`. */
export async function query(
  expr: string
): Promise<{ metric: Record<string, string>; value: [number, string] }[]> {
  const data = await promData<{
    result: { metric: Record<string, string>; value: [number, string] }[];
  }>(`/api/v1/query?query=${encodeURIComponent(expr)}`);
  return data.result;
}

export type ActiveTarget = {
  labels: Record<string, string>;
  scrapePool: string;
  health: string;
  lastError: string;
};

export async function activeTargets(): Promise<{ activeTargets: ActiveTarget[] }> {
  return promData('/api/v1/targets?state=active');
}

export type PromRule = {
  name: string;
  type: string;
  health: string;
  lastError?: string;
  state?: string;
};
export type PromGroup = { name: string; file: string; lastEvaluation: string; rules: PromRule[] };

export async function promRules(): Promise<{ groups: PromGroup[] }> {
  return promData('/api/v1/rules');
}

export async function promAlerts(): Promise<{
  alerts: { labels: Record<string, string>; state: string }[];
}> {
  return promData('/api/v1/alerts');
}

export type AmAlert = {
  fingerprint: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt: string;
  status: { state: string; inhibitedBy: string[]; silencedBy: string[] };
};

/** Alertmanager's alerts, each matcher of `filter` (`alertname="X"`) a `filter` parameter. */
export function amAlerts(filter: string[]): Promise<AmAlert[]> {
  const q = filter.map((f) => `filter=${encodeURIComponent(f)}`).join('&');
  return getJson(`${ALERTMANAGER}/api/v2/alerts${q === '' ? '' : `?${q}`}`);
}

/** Posts alerts to Alertmanager, as a Prometheus would. */
export async function amPost(
  alerts: {
    labels: Record<string, string>;
    annotations?: Record<string, string>;
    startsAt: string;
    endsAt: string;
  }[]
): Promise<void> {
  const res = await call(`${ALERTMANAGER}/api/v2/alerts`, { method: 'POST', json: alerts });
  if (res.status !== 200) throw new Error(`POST alerts: ${res.status} ${await res.text()}`);
}

/**
 * The lines of a LogQL `query` that Loki stored from `sinceMs` (ms since the epoch) to now: one entry
 * per value of every stream, with the stream's labels, each stream's oldest first, at most 1000.
 */
export async function lokiLines(
  query: string,
  sinceMs: number
): Promise<{ labels: Record<string, string>; line: string }[]> {
  // Nanoseconds are written from the milliseconds, never computed as numbers past 2^53.
  const params = new URLSearchParams({
    query,
    start: `${sinceMs}000000`,
    limit: '1000',
    direction: 'forward',
  });
  const body = await getJson<LokiQueryResponse>(`${LOKI}/loki/api/v1/query_range?${params}`);
  return body.data.result.flatMap(({ stream, values }) =>
    values.map((value) => ({ labels: stream, line: value[1] }))
  );
}

/** The control API: a GET, or a POST of `json`. `path` is under `/lab/api/`, e.g. `state`. */
export function control(path: string, json?: unknown): Promise<Response> {
  const url = `${CONTROL}/lab/api/${path}`;
  return json === undefined ? call(url) : call(url, { method: 'POST', json });
}

/** The notifications the receiver got at or after `t0` (ms since the epoch). */
export async function notificationsSince(
  t0: number
): Promise<{ received_at: number; notification: unknown }[]> {
  const res = await control('notifications');
  if (res.status !== 200) throw new Error(`notifications: ${res.status}`);
  const { notifications } = (await res.json()) as {
    notifications: { received_at: number; notification: unknown }[];
  };
  return notifications.filter((n) => n.received_at >= t0);
}

/** Puts the site back to its seeded world. */
export async function resetWorld(): Promise<void> {
  const res = await control('reset', {});
  if (res.status !== 200) throw new Error(`reset: ${res.status} ${await res.text()}`);
}

/** A call to the store of BBUI, as jdoe: a GET, or a POST or PUT of `json`. `path` is under `api/v1/`. */
export function bbui(
  path: string,
  json?: unknown,
  method: 'POST' | 'PUT' = 'POST'
): Promise<Response> {
  const url = `${HTTP}/webui/bbui/api/v1/${path}`;
  const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };
  return call(url, json === undefined ? jdoe : { ...jdoe, method, json });
}

async function readBbui<T>(path: string): Promise<T> {
  const res = await bbui(path);
  if (res.status !== 200) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function bbuiBoard(): Promise<BbuiBoard> {
  const today = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
  return readBbui<BbuiBoard>(`board?today=${today}`);
}

/** The plans of BBUI, those of the last 7 days that are over included. */
export const bbuiPlans = async (): Promise<BbuiPlan[]> => (await bbuiBoard()).plans;

/** When BBUI first saw the failures with no time of their own, by `<host>|<cause>`. */
export const firstSeen = async (): Promise<Record<string, string>> =>
  (await bbuiBoard()).first_seen;

/** What the Journal says of a plan, oldest first. */
export async function planEntries(id: string): Promise<BbuiJournalEntry[]> {
  const { entries } = await readBbui<BbuiJournalPage>(`journal?plan=${id}`);
  return entries.reverse();
}

/**
 * Cancels the plans of BBUI on these nodes, a node set, or ends those that run: a new world leaves
 * them in BBUI, where they refuse the next one.
 */
export async function stopPlans(hosts: string): Promise<void> {
  const left = (await bbuiPlans()).filter((plan) => plan.hosts === hosts && isLivePlan(plan));
  for (const { id, state } of left) {
    const verb = state === 'running' ? 'end' : 'cancel';
    const res = await bbui(`plans/${id}/${verb}`, { reason: 'Left by a lab test' });
    // A plan that is ending already is refused with a 409.
    if (res.status !== 200 && res.status !== 409) {
      throw new Error(`${verb} of plan ${id}: ${res.status} ${await res.text()}`);
    }
  }
}
