// What the live source reads again and again: where, how often, and what an answer must hold.
import type { AlertRules } from '../data/hostOf';
import {
  fromAmAlerts,
  fromFederator,
  fromGpuInventory,
  fromPromAlerts,
  fromPromFiring,
  fromRuleAlerts,
  fromSilences,
} from '../data/normalize';
import { GPU_INVENTORY } from '../data/promql';
import type {
  AmAlertV2,
  AmSilenceV2,
  FederatorHosts,
  PromAlertsResponse,
  PromQueryResponse,
} from '../data/wire';
import { listAt, readable, resultOf } from './checks';

export type Read<T> = {
  /** As the sentence of a failure starts. */
  name: string;
  url: string;
  periodMs: number;
  check(body: unknown): body is T;
};

export const ALERTMANAGER_PERIOD_MS = 10_000;
export const PROMETHEUS_PERIOD_MS = 15_000;
/** The machines of a site and their GPUs hardly change. */
const INVENTORY_PERIOD_MS = 600_000;

export type Reads = {
  hosts: Read<FederatorHosts>;
  alerts: Read<AmAlertV2[]>;
  silences: Read<AmSilenceV2[]>;
  prometheusAlerts: Read<PromAlertsResponse>;
  gpus: Read<PromQueryResponse>;
};

export function readsOf(basePath: string, rules: AlertRules): Reads {
  const alertmanager = `${basePath}relay/alertmanager/api/v2/`;
  const prometheus = `${basePath}relay/prometheus/api/v1/`;
  return {
    hosts: {
      name: "The cluster's host list",
      // The packs are beside BBUI, not under it.
      url: '/webui/cluster/api/hosts',
      periodMs: INVENTORY_PERIOD_MS,
      check: readable(listAt('hosts'), fromFederator),
    },
    alerts: {
      name: 'Alertmanager',
      url: `${alertmanager}alerts`,
      periodMs: ALERTMANAGER_PERIOD_MS,
      check: readable(listAt(), (a: AmAlertV2[]) => fromAmAlerts(a, rules, null)),
    },
    silences: {
      name: 'Alertmanager',
      url: `${alertmanager}silences`,
      periodMs: ALERTMANAGER_PERIOD_MS,
      check: readable(listAt(), fromSilences),
    },
    prometheusAlerts: {
      name: 'Prometheus',
      url: `${prometheus}alerts`,
      periodMs: PROMETHEUS_PERIOD_MS,
      check: readable(listAt('data', 'alerts'), (r: PromAlertsResponse) => [
        fromPromAlerts(r, rules, null),
        fromPromFiring(r, rules, null),
        fromRuleAlerts(r, rules, null),
      ]),
    },
    gpus: {
      name: 'Prometheus',
      url: `${prometheus}query?${new URLSearchParams({ query: GPU_INVENTORY })}`,
      periodMs: INVENTORY_PERIOD_MS,
      check: readable(resultOf('vector'), (r: PromQueryResponse) =>
        fromGpuInventory(r, rules, null)
      ),
    },
  };
}
