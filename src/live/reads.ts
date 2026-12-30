// What the live source reads again and again: where, how often, and what an answer must hold.
import type { AlertRules } from '../data/hostOf';
import type { PackId } from '../data/model';
import type { GpuMetric, RangeMetric } from '../data/range';
import {
  fromAmAlerts,
  fromFederator,
  fromGpuInventory,
  fromPromAlerts,
  fromPromFiring,
  fromRuleAlerts,
  fromRules,
  fromSilences,
  fromSupervisionConfig,
  fromSupervisionGroups,
  fromSupervisionProbes,
  fromSupervisionHost,
} from '../data/normalize';
import { appendConsole, NO_CONSOLE } from '../data/normalize/console';
import { addressesOf } from '../data/normalize/federator';
import { fromPackJobs } from '../data/normalize/jobs';
import { NO_PARTS } from '../data/normalize/parts';
import { fromSlurmHosts } from '../data/normalize/slurmNodes';
import { fromSlurmrestd } from '../data/normalize/slurmrestd';
import { failuresOf, fromSummaries, packTile, powerOf, slurmOf } from '../data/normalize/summaries';
import { fromSupervisionEvents } from '../data/normalize/supervision';
import { GPU_INVENTORY } from '../data/promql';
import { DEFAULT_GROUP_PREFIXES } from '../data/racks';
import { SOURCE_NAMES } from '../data/sourceNames';
import type {
  AmAlertV2,
  AmSilenceV2,
  FederatorHost,
  FederatorHosts,
  OperationConsole,
  PackJob,
  PromAlertsResponse,
  PromQueryResponse,
  PromRulesResponse,
  SlurmHosts,
  SlurmrestdJobs,
  SummaryV1,
  SupervisionEvents,
  SupervisionGroups,
  SupervisionProbes,
  SupervisionHostConfig,
  SupervisionHostDetail,
  SupervisionHosts,
} from '../data/wire';
import { isConsole, listAt, objectAt, readable, resultOf, summaryOf } from './checks';
import type { PackServer } from './packs';

export type Read<T> = {
  /** As the sentence of a failure starts. */
  name: string;
  url: string;
  periodMs: number;
  check(body: unknown): body is T;
};

export const ALERTMANAGER_PERIOD_MS = 10_000;
export const PROMETHEUS_PERIOD_MS = 15_000;
/** What a BMC gives, over IPMI or Redfish: about once a minute. */
const BMC_PERIOD_MS = 60_000;
/**
 * How often the charts ask for each metric. A site that collects less often is asked too often, and
 * its curves are the same: the step of a query does not depend on this.
 */
export const CHART_PERIOD_MS: Record<RangeMetric | GpuMetric, number> = {
  cpu: PROMETHEUS_PERIOD_MS,
  memory: PROMETHEUS_PERIOD_MS,
  temperature: PROMETHEUS_PERIOD_MS,
  powerW: BMC_PERIOD_MS,
  clusterPowerW: BMC_PERIOD_MS,
  cpuAllocRatio: PROMETHEUS_PERIOD_MS,
  gpuAllocRatio: PROMETHEUS_PERIOD_MS,
  jobsRunning: PROMETHEUS_PERIOD_MS,
  jobsPending: PROMETHEUS_PERIOD_MS,
  gpuTemperature: PROMETHEUS_PERIOD_MS,
  gpuMemoryTemperature: PROMETHEUS_PERIOD_MS,
  gpuUtilization: PROMETHEUS_PERIOD_MS,
  gpuMemoryUsed: PROMETHEUS_PERIOD_MS,
  // Of dcgm-exporter, not of the BMC.
  gpuPowerW: PROMETHEUS_PERIOD_MS,
  gpuSmClock: PROMETHEUS_PERIOD_MS,
};
/** The machines of a site and their GPUs hardly change. */
const INVENTORY_PERIOD_MS = 600_000;
/** A rule changes when the site is configured. */
const RULES_PERIOD_MS = 60_000;
const PACK_PERIOD_MS = 30_000;
/** BBUI's server asks slurmrestd once for every reader. */
const SLURMRESTD_PERIOD_MS = 30_000;
/**
 * Supervision reads the events of every host again for each answer. Its summary, which says what
 * fails, has this list read at once when it changes.
 */
const SUPERVISION_HOSTS_PERIOD_MS = 120_000;

/** `GET /webui/<pack>/api/jobs`, of Operation and of Slurm. */
export type JobList = { jobs: PackJob[] };

/** A route of one host: hosts.ts and console.ts say how often it is read. */
export type HostRoute<T> = Pick<Read<T>, 'name' | 'check'> & {
  server: PackServer;
  url(host: string): string;
};

/** What the routes of a host answer, each under the part of `HostDetail.reads` it fills. */
export type HostAnswers = {
  supervision: SupervisionHostDetail;
  events: SupervisionEvents;
  config: SupervisionHostConfig;
  inventory: FederatorHost;
};

export type Reads = {
  hosts: Read<FederatorHosts>;
  summaries: Record<PackId, Read<SummaryV1>>;
  supervisionHosts: Read<SupervisionHosts>;
  slurmHosts: Read<SlurmHosts>;
  operationJobs: Read<JobList>;
  slurmJobs: Read<JobList>;
  /** Slurm's own, where `slurmJobs` are the actions of the pack. */
  batchJobs: Read<SlurmrestdJobs>;
  /** Asked by a page: its period is how long an answer is kept. */
  probeGroups: Read<SupervisionGroups>;
  probeScripts: Read<SupervisionProbes>;
  alerts: Read<AmAlertV2[]>;
  silences: Read<AmSilenceV2[]>;
  prometheusAlerts: Read<PromAlertsResponse>;
  gpus: Read<PromQueryResponse>;
  alertRules: Read<PromRulesResponse>;
  hostRoutes: { [R in keyof HostAnswers]: HostRoute<HostAnswers[R]> };
  console: HostRoute<OperationConsole>;
};

const nameOf = (pack: PackId) => SOURCE_NAMES.find(({ id }) => id === pack)!.name;

/** Where a server beside BBUI, not under it, has its routes. */
const apiOf = (server: PackServer) => `/webui/${server}/api/`;

const hostUrl = (server: PackServer, rest: string) => (host: string) =>
  `${apiOf(server)}hosts/${encodeURIComponent(host)}${rest}`;

/** All that `fromWire` reads in a summary. */
function trySummary(pack: PackId, summary: SummaryV1) {
  const part = { data: summary, at: 0, failure: null };
  fromSummaries({ ...NO_PARTS.summaries, [pack]: part }, 0);
  packTile(part, []);
  for (const { text } of Object.values(summary.hosts)) {
    powerOf(text);
    slurmOf(text);
    failuresOf(text);
  }
}

/** The names of a list that a pack may not give; throws on anything else. */
function textsOf(list: string[] | undefined): string[] {
  if (list === undefined) return [];
  if (Array.isArray(list) && list.every((name) => typeof name === 'string')) return list;
  throw new Error(`Not a list of names: ${JSON.stringify(list)}`);
}

const summaryRead = (pack: PackId): Read<SummaryV1> => ({
  name: nameOf(pack),
  url: `${apiOf(pack)}summary`,
  periodMs: PACK_PERIOD_MS,
  check: readable(summaryOf(pack), (s: SummaryV1) => trySummary(pack, s)),
});

const jobsRead = (pack: 'operation' | 'slurm'): Read<JobList> => ({
  name: nameOf(pack),
  url: `${apiOf(pack)}jobs`,
  periodMs: PACK_PERIOD_MS,
  check: readable(listAt('jobs'), ({ jobs }: JobList) =>
    fromPackJobs({ supervision: [], operation: [], slurm: [], [pack]: jobs })
  ),
});

const FEDERATOR = "The cluster's host list";

export function readsOf(basePath: string, rules: AlertRules): Reads {
  const alertmanager = `${basePath}relay/alertmanager/api/v2/`;
  const prometheus = `${basePath}relay/prometheus/api/v1/`;
  return {
    hosts: {
      name: FEDERATOR,
      url: `${apiOf('cluster')}hosts`,
      periodMs: INVENTORY_PERIOD_MS,
      check: readable(listAt('hosts'), (a: FederatorHosts) =>
        fromFederator(a, DEFAULT_GROUP_PREFIXES)
      ),
    },
    summaries: {
      supervision: summaryRead('supervision'),
      operation: summaryRead('operation'),
      slurm: summaryRead('slurm'),
    },
    supervisionHosts: {
      name: nameOf('supervision'),
      url: `${apiOf('supervision')}hosts`,
      periodMs: SUPERVISION_HOSTS_PERIOD_MS,
      // It has no normalizer of its own: this is what `fromWire` reads of a host.
      check: readable(listAt('hosts'), ({ hosts }: SupervisionHosts) =>
        hosts.map(({ host, latched, failed, not_checked }) => ({
          host,
          latched,
          failed: [...failed],
          notChecked: textsOf(not_checked),
        }))
      ),
    },
    slurmHosts: {
      name: nameOf('slurm'),
      url: `${apiOf('slurm')}hosts`,
      periodMs: PACK_PERIOD_MS,
      check: readable(listAt('hosts'), (a: SlurmHosts) => fromSlurmHosts(a, null)),
    },
    operationJobs: jobsRead('operation'),
    slurmJobs: jobsRead('slurm'),
    batchJobs: {
      name: 'slurmrestd',
      url: `${basePath}relay/slurmrestd/jobs`,
      periodMs: SLURMRESTD_PERIOD_MS,
      check: readable(listAt('jobs'), fromSlurmrestd),
    },
    probeGroups: {
      name: nameOf('supervision'),
      url: `${apiOf('supervision')}groups`,
      periodMs: INVENTORY_PERIOD_MS,
      check: readable(listAt('groups'), fromSupervisionGroups),
    },
    probeScripts: {
      name: nameOf('supervision'),
      url: `${apiOf('supervision')}probes`,
      periodMs: INVENTORY_PERIOD_MS,
      check: readable(listAt('probes'), fromSupervisionProbes),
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
    alertRules: {
      name: 'Prometheus',
      // A Prometheus that does not know `exclude_alerts` sends the alerts too: nothing reads them.
      url: `${prometheus}rules?type=alert&exclude_alerts=true`,
      periodMs: RULES_PERIOD_MS,
      check: readable(listAt('data', 'groups'), (r: PromRulesResponse) =>
        fromRules(r, rules.ignore)
      ),
    },
    hostRoutes: {
      supervision: {
        name: nameOf('supervision'),
        server: 'supervision',
        url: hostUrl('supervision', ''),
        check: readable(objectAt('summary'), (d: SupervisionHostDetail) =>
          fromSupervisionHost(d, null)
        ),
      },
      events: {
        name: nameOf('supervision'),
        server: 'supervision',
        url: hostUrl('supervision', '/events'),
        check: readable(listAt('events'), (e: SupervisionEvents) =>
          fromSupervisionEvents({ host: e })
        ),
      },
      config: {
        name: nameOf('supervision'),
        server: 'supervision',
        url: hostUrl('supervision', '/config'),
        check: readable(objectAt('probes'), fromSupervisionConfig),
      },
      inventory: {
        name: FEDERATOR,
        server: 'cluster',
        url: hostUrl('cluster', ''),
        check: readable(listAt('network_interfaces'), (h: FederatorHost) =>
          addressesOf(h.network_interfaces)
        ),
      },
    },
    console: {
      name: nameOf('operation'),
      server: 'operation',
      url: hostUrl('operation', '/console'),
      check: readable(isConsole, (a: OperationConsole) => appendConsole(NO_CONSOLE, a)),
    },
  };
}
