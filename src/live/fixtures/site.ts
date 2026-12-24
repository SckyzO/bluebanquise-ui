// Test helpers: a live site whose answers a test changes as it goes, and the source that reads it.
// The answers were taken from the lab once, but the rules, which are the demo's.
import { vi } from 'vitest';
import type { Me, Session } from '../../app/session';
import { LIVE_DEFAULTS } from '../../config';
import type { AmAlertV2, PromAlertsResponse } from '../../data/wire';
import { rulesAnswer } from '../../sim/rules';
import { browserClock, createServerClock, type Clock } from '../clock';
import { createHttp, type LoginState } from '../http';
import { createLiveSource } from '../index';
import alerts from './alerts.json';
import gpuInventory from './gpu-inventory.json';
import hosts from './hosts.json';
import promAlerts from './prom-alerts.json';
import silences from './silences.json';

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

/** An answer of BBUI, dated by the server's own clock. */
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { Date: new Date(Date.now()).toUTCString() },
  });

export type Answer = (query: URLSearchParams, signal: AbortSignal) => Response | Promise<Response>;

/** A request that never answers: only its signal ends it. */
export const hang: Answer = (_, signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });
export const refuse: Answer = () => json({ error: 'Log in' }, 401);
export const down: Answer = () => json({ error: 'The tool does not answer' }, 502);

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

/**
 * The site and its source, which reads nothing before someone listens. `asked` is every request, in
 * order, without the parameters of a query. `clock` holds the waits and the ticks of the source.
 */
export function liveSite(config = LIVE_DEFAULTS, clock: Clock = browserClock) {
  const answers: Record<string, Answer> = {
    [HOSTS]: () => json(hosts),
    [ALERTS]: () => json(alerts),
    [SILENCES]: () => json(silences),
    [PENDING]: () => json(promAlerts),
    [QUERY]: () => json(gpuInventory),
    [RULES]: () => json(rulesAnswer()),
  };
  const asked: string[] = [];
  const fetch = vi.fn((url: string, init: RequestInit) => {
    const [path, query] = url.split('?') as [string, string | undefined];
    asked.push(path);
    return Promise.resolve(answers[path]!(new URLSearchParams(query), init.signal!));
  });

  const me: Me = { user: 'akim', role: 'viewer' };
  let refused = false;
  const sessionListeners = new Set<() => void>();
  let login: () => Promise<LoginState> = () => Promise.resolve('accepted');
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
    check: () => login(),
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
  const basePath = '/webui/bbui/';
  const source = createLiveSource({
    basePath,
    config,
    session,
    http: createHttp({
      fetch: fetch as unknown as typeof globalThis.fetch,
      clock,
      basePath,
      heard: time.heard,
      login: session,
    }),
    clock,
    now: time.now,
    hidden,
  });
  return {
    source,
    answers,
    asked,
    /** Every request with its parameters. */
    urls: () => fetch.mock.calls.map(([url]) => url),
    session,
    /** What `/me` answers from now on. */
    login: (next: () => Promise<LoginState>) => (login = next),
    watchedTab: () => tabListeners.size > 0,
    hide(next: boolean) {
      isHidden = next;
      for (const listener of tabListeners) listener();
    },
  };
}
