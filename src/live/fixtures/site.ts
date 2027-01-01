// Test helpers: a live site whose answers a test changes as it goes, and the source that reads it.
// The answers were taken from the lab once, but the rules, which are the demo's, and what
// Supervision says of one host, which is the real pack's (lab/packs/recorded/supervision.real.json).
import { supervisionProbes } from '../../sim/serialize/supervision';
import { vi } from 'vitest';
import { auditLine, type AuditFields } from '../../../server/auth/audit';
import { blockageOf, type Blockage } from '../../app/blockage';
import type { OptionalTool } from '../../app/mode';
import type { Me, Session } from '../../app/session';
import { LIVE_DEFAULTS } from '../../config';
import lokiLines from '../../data/fixtures/loki-query-range.json';
import jobs from '../../data/fixtures/slurmrestd-jobs.json';
import type { PackId, Snapshot } from '../../data/model';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PackState,
  PromAlertsResponse,
  SlurmHosts,
  SummaryV1,
  SupervisionHostDetail,
  SupervisionHosts,
} from '../../data/wire';
import { rulesAnswer } from '../../sim/rules';
import { createBbuiWatch } from '../bbui';
import { browserClock, createServerClock, type Clock } from '../clock';
import { createHttp, type LoginState } from '../http';
import { createLiveSource } from '../index';
import { createWrites } from '../writes';
import alerts from './alerts.json';
import { deepFreeze } from './freeze';
import gpuInventory from './gpu-inventory.json';
import hostConfig from './host-config.json';
import hostEvents from './host-events.json';
import hostFederator from './host-federator.json';
import hostSupervision from './host-supervision.json';
import hosts from './hosts.json';
import operationConsole from './operation-console.json';
import operationJobs from './operation-jobs.json';
import operationSummary from './operation-summary.json';
import promAlerts from './prom-alerts.json';
import silences from './silences.json';
import slurmHosts from './slurm-hosts.json';
import slurmJobs from './slurm-jobs.json';
import slurmSummary from './slurm-summary.json';
import { API, standInStore } from './store';
import probeGroups from './supervision-groups.json';
import supervisionHosts from './supervision-hosts.json';
import supervisionSummary from './supervision-summary.json';

// A JSON import types each label as optional.
const [someAlert] = alerts as unknown as [AmAlertV2];
const someAnswer = promAlerts as unknown as PromAlertsResponse;

export const RELAY = '/webui/bbui/relay/';
export const HOSTS = '/webui/cluster/api/hosts';
export const ALERTS = `${RELAY}alertmanager/api/v2/alerts`;
export const SILENCES = `${RELAY}alertmanager/api/v2/silences`;
export const PENDING = `${RELAY}prometheus/api/v1/alerts`;
export const RULES = `${RELAY}prometheus/api/v1/rules`;
export const QUERY = `${RELAY}prometheus/api/v1/query`;
export const RANGE = `${RELAY}prometheus/api/v1/query_range`;
export const LOG_LINES = `${RELAY}loki/loki/api/v1/query_range`;
/** How a test names the question about the packs' actions, which has the path of `LOG_LINES`. */
export const AUDIT_LINES = `${LOG_LINES}#audit`;
export const LOG_UNITS = `${RELAY}loki/loki/api/v1/label/app/values`;
/** Slurm's own jobs, where `SLURM_JOBS` are those of the pack. */
export const BATCH_JOBS = `${RELAY}slurmrestd/jobs`;

const summaryUrl = (pack: PackId) => `/webui/${pack}/api/summary`;
export const SUMMARIES: Record<PackId, string> = {
  supervision: summaryUrl('supervision'),
  operation: summaryUrl('operation'),
  slurm: summaryUrl('slurm'),
};
export const SUPERVISION_HOSTS = '/webui/supervision/api/hosts';
export const OPERATION_JOBS = '/webui/operation/api/jobs';
export const SLURM_HOSTS = '/webui/slurm/api/hosts';
export const SLURM_JOBS = '/webui/slurm/api/jobs';
export const PROBE_GROUPS = '/webui/supervision/api/groups';
export const PROBE_SCRIPTS = '/webui/supervision/api/probes';

/** The routes of one host. */
export const routesOf = (host: string) => ({
  detail: `${SUPERVISION_HOSTS}/${host}`,
  events: `${SUPERVISION_HOSTS}/${host}/events`,
  config: `${SUPERVISION_HOSTS}/${host}/config`,
  federator: `${HOSTS}/${host}`,
  console: `/webui/operation/api/hosts/${host}/console`,
});

/** An answer of BBUI, dated by the server's own clock. */
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      Date: new Date(Date.now()).toUTCString(),
      'Content-Security-Policy': "default-src 'self'",
    },
  });

export type Answer = (
  query: URLSearchParams,
  signal: AbortSignal,
  /** What the site itself would answer; `liveSite` gives it. */
  given?: () => Response
) => Response | Promise<Response>;

/** A request that never answers: only its signal ends it. */
export const hang: Answer = (_, signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });
export const refuse: Answer = () => json({ error: 'Log in' }, 401);
export const down: Answer = () => json({ error: 'The tool does not answer' }, 502);
/** No network, or no Apache: the browser gets nothing. */
export const cut: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
/** What Apache answers in the place of a BBUI, or a pack, that is stopped. */
export const stopped: Answer = () =>
  new Response('<!DOCTYPE HTML><title>503 Service Unavailable</title>', { status: 503 });
/** What Apache answers for a pack, or a route of one, that the site does not have. */
export const absent: Answer = () =>
  new Response('<!DOCTYPE HTML><title>404 Not Found</title>', { status: 404 });

const PACK_SUMMARIES = {
  supervision: supervisionSummary,
  operation: operationSummary,
  slurm: slurmSummary,
} as Record<PackId, SummaryV1>;
/** When the packs gave these answers, in seconds. An old one makes its hosts unknown. */
const TAKEN = Date.parse('2026-12-23T10:00:00Z') / 1000;
/** The answer as the pack would give it now. */
const dated = <T extends { as_of: number }>(answer: T): T => ({
  ...answer,
  as_of: answer.as_of + Math.floor(Date.now() / 1000) - TAKEN,
});

/** The summary of a pack as of now, where it says this of these hosts; null for one it loses. */
export function summaryNow(
  pack: PackId,
  changes: Record<string, { state: PackState; text: string } | null> = {}
): SummaryV1 {
  const summary = dated(PACK_SUMMARIES[pack]);
  const hosts = Object.entries(summary.hosts).flatMap(([name, host]) => {
    const change = changes[name];
    return change === null ? [] : [[name, dated({ ...host, ...change })] as const];
  });
  return { ...summary, hosts: Object.fromEntries(hosts) };
}

/** Supervision's list, where it says this of these hosts. */
export const supervisionList = (
  changes: Record<string, Partial<SupervisionHosts['hosts'][number]>> = {}
): SupervisionHosts => {
  const list = supervisionHosts as SupervisionHosts;
  return { ...list, hosts: list.hosts.map((h) => ({ ...h, ...changes[h.host] })) };
};

/** What Supervision says of this host, in maintenance by `by` or in error. */
export function hostDetail(host: string, by?: string): SupervisionHostDetail {
  const text = JSON.stringify(hostSupervision).replaceAll('c017', host);
  const detail = JSON.parse(text) as SupervisionHostDetail;
  if (by === undefined) return detail;
  const since = '2026-12-23T09:30:00+00:00';
  return { ...detail, maintenance: { active: true, since, by, reason: 'why' } };
}

/** The answer of a route of any host of the packs, undefined for another path. */
function hostAnswer(path: string): Answer | undefined {
  const host = /\/hosts\/([^/]+)/.exec(path)?.[1];
  if (host === undefined || path.startsWith(API)) return undefined;
  const { detail, events, config, federator, console } = routesOf(host);
  const bodies: Record<string, unknown> = {
    [detail]: hostDetail(host),
    [events]: hostEvents,
    [config]: { ...hostConfig, host },
    [federator]: { ...hostFederator, host },
    [console]: operationConsole,
  };
  return () => json(bodies[path]);
}

/** Slurm's nodes, as of now. */
function slurmList(): SlurmHosts {
  const list = dated(slurmHosts as SlurmHosts & { as_of: number });
  return { ...list, hosts: list.hosts.map(dated) };
}

type Labels = Record<string, string>;

/** An alert as Alertmanager gives it, on the shape of the lab's first. */
export const amAlert = (alertname: string, labels: Labels): AmAlertV2 => ({
  ...someAlert,
  fingerprint: JSON.stringify([alertname, labels]),
  labels: { alertname, severity: 'critical', ...labels },
});

type Named = [alertname: string, labels: Labels];
const answerWith =
  (state: 'pending' | 'firing') =>
  (...list: Named[]): PromAlertsResponse => ({
    status: 'success',
    data: {
      alerts: list.map(([alertname, labels]) => ({
        ...someAnswer.data.alerts[0]!,
        state,
        labels: { alertname, severity: 'critical', ...labels },
      })),
    },
  });
/** An answer of Prometheus with these alerts firing. */
export const firing = answerWith('firing');
/** The same with these alerts pending. */
export const pending = answerWith('pending');
/** One answer with the alerts of both. */
export const together = (a: PromAlertsResponse, b: PromAlertsResponse): PromAlertsResponse => ({
  ...a,
  data: { alerts: [...a.data.alerts, ...b.data.alerts] },
});

/** What Loki answers for these actions of the packs, each `at` its time in ms. */
export const auditAnswer = (
  ...actions: (Pick<AuditFields, 'pack' | 'action' | 'hosts'> &
    Partial<AuditFields> & { at: number })[]
): LokiQueryResponse => ({
  status: 'success',
  data: {
    resultType: 'streams',
    result: actions.map(({ at, ...fields }) => ({
      stream: { app: `bluebanquise-${fields.pack}-api`, host: 'mg1' },
      values: [
        [
          `${at}000000`,
          auditLine({ user: 'jdoe', result: 'ok', job: '', message: 'done', ...fields }),
        ],
      ],
    })),
  },
});

/**
 * The site and its source, which reads nothing before someone listens. It answers for any host on
 * the routes of one (`routesOf`) and has BBUI's own `store`, unless `answers` says otherwise. `asked`
 * is every request, in order, without the parameters of a query, and `requests` the same with the
 * time of each and all that is out then. `clock` holds the waits and the ticks of the source, and
 * `tools` is what the site has set up of the optional ones.
 */
export function liveSite(
  config = LIVE_DEFAULTS,
  clock: Clock = browserClock,
  store = standInStore(),
  tools: ReadonlySet<OptionalTool> = new Set(),
  plans = false
) {
  const answers: Record<string, Answer> = {
    [HOSTS]: () => json(hosts),
    [ALERTS]: () => json(alerts),
    [SILENCES]: () => json(silences),
    [PENDING]: () => json(promAlerts),
    [QUERY]: () => json(gpuInventory),
    [RULES]: () => json(rulesAnswer()),
    [LOG_LINES]: () => json(lokiLines),
    [AUDIT_LINES]: () => json(auditAnswer()),
    [LOG_UNITS]: () => json({ status: 'success', data: ['sshd', 'kernel'] }),
    [BATCH_JOBS]: () => json(jobs),
    [SUMMARIES.supervision]: () => json(summaryNow('supervision')),
    [SUMMARIES.operation]: () => json(summaryNow('operation')),
    [SUMMARIES.slurm]: () => json(summaryNow('slurm')),
    [SUPERVISION_HOSTS]: () => json(supervisionList()),
    [OPERATION_JOBS]: () => json(operationJobs),
    [SLURM_HOSTS]: () => json(slurmList()),
    [SLURM_JOBS]: () => json(slurmJobs),
    [PROBE_GROUPS]: () => json(probeGroups),
    [PROBE_SCRIPTS]: () => json(supervisionProbes()),
  };
  const asked: string[] = [];
  const requests: { path: string; method: string; at: number; out: string[] }[] = [];
  let out: string[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const [to, query] = url.split('?') as [string, string | undefined];
    const path = to === LOG_LINES && query?.includes('AUDIT') ? AUDIT_LINES : to;
    asked.push(path);
    out = [...out, path];
    const { method = 'GET' } = init;
    requests.push({ path, method, at: Date.now(), out });
    const params = new URLSearchParams(query);
    const given = () => store.answer(me, { method, path, query: params, init })!;
    try {
      const answer = answers[path] ?? hostAnswer(path) ?? given;
      return await answer(params, init.signal!, given);
    } finally {
      const i = out.indexOf(path);
      out = out.filter((_, at) => at !== i);
    }
  });

  let me: Me = { user: 'akim', role: 'viewer' };
  let refused = false;
  let blocked: Blockage | null = null;
  const sessionListeners = new Set<() => void>();
  let login: () => Promise<LoginState> = () => Promise.resolve('accepted');
  let asking: Promise<LoginState> | null = null;
  let ask = () => {};
  const session: Session = {
    get: () => me,
    refused: () => refused,
    subscribe(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    refuse() {
      refused = true;
      for (const listener of sessionListeners) listener();
    },
    blocked: () => blocked,
    block(sentence, seconds) {
      blocked = blockageOf(sentence, seconds);
      for (const listener of sessionListeners) listener();
    },
    // One question at a time, as the session.
    check() {
      if (asking === null) {
        const mine = new Promise<LoginState>((resolve) => (ask = () => void login().then(resolve)));
        ask();
        asking = mine.finally(() => (asking = null));
      }
      return asking;
    },
    askAgain() {
      if (asking !== null) ask();
    },
  };

  let isHidden = false;
  const tabListeners = new Set<() => void>();
  const hidden = {
    now: () => isHidden,
    subscribe(listener: () => void) {
      tabListeners.add(listener);
      return () => tabListeners.delete(listener);
    },
  };

  const time = createServerClock(clock);
  const bbui = createBbuiWatch({ clock, now: time.now });
  const basePath = '/webui/bbui/';
  const http = createHttp({
    fetch: fetch as unknown as typeof globalThis.fetch,
    clock,
    basePath,
    heard: time.heard,
    bbui,
    login: session,
  });
  const live = createLiveSource({
    basePath,
    config,
    session,
    http: { ...http, writes: createWrites({ send: http.send, clock }) },
    bbui,
    clock,
    now: time.now,
    hidden,
    tools,
    plans,
  });
  // The source keeps what it gives: a page or a card that writes in it fails here.
  const source = { ...live, getSnapshot: () => deepFreeze(live.getSnapshot()) };
  return {
    source,
    store,
    answers,
    asked,
    requests,
    /** Every request with its parameters. */
    urls: () => fetch.mock.calls.map(([url]) => url),
    session,
    /** Who is logged in from now on. */
    become(next: Me) {
      me = next;
      for (const listener of sessionListeners) listener();
    },
    /** BBUI checks logins again, after `session.block`. */
    unblock() {
      blocked = null;
      for (const listener of sessionListeners) listener();
    },
    /** What `/me` answers from now on. */
    login: (next: () => Promise<LoginState>) => (login = next),
    watchedTab: () => tabListeners.size > 0,
    hide(next: boolean) {
      isHidden = next;
      for (const listener of tabListeners) listener();
    },
  };
}

/** A site someone looks at, with `first` among its first answers. `snapshots` is each new one. */
export function opened(first: Record<string, Answer> = {}, site = liveSite()) {
  Object.assign(site.answers, first);
  const snapshots: Snapshot[] = [];
  const leave = site.source.subscribe(() => snapshots.push(site.source.getSnapshot()));
  return { ...site, snapshots, leave, snapshot: site.source.getSnapshot };
}
