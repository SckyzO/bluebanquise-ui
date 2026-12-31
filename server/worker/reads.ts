// What the worker reads every round, through the normalizer of the pages: what the packs say of the
// hosts, and the alerts on them.
import type { SiteRules } from '../../src/data/alertRules';
import type { Snapshot } from '../../src/data/model';
import { readNodeset } from '../../src/data/nodeset';
import { fromAmAlerts, fromPromAlerts, fromPromFiring, fromWire } from '../../src/data/normalize';
import { fromFederator } from '../../src/data/normalize/federator';
import { NO_PART, NO_PARTS, type Part, type WireParts } from '../../src/data/normalize/parts';
import { isSlurmNotRead } from '../../src/data/normalize/summaries';
import { isInstalled } from '../../src/data/packs';
import type {
  AmAlertV2,
  FederatorHosts,
  PackJob,
  PromAlertsResponse,
  SummaryV1,
  SupervisionHosts,
} from '../../src/data/wire';
import type { ClearFacts } from '../../src/store/claims';
import { errorCode } from '../relay/relay';
import { isHostList, slurmListOf } from '../store/inventory';
import type { Answer, PackClient, WorkerPack } from './packs';

/** How often the worker reads, s. */
const ROUND_S = 30;
const TOOL_TIMEOUT_MS = 10_000;
/** The 404 in a row that says that the site does without a pack which never answered. */
const ABSENT_AFTER = 2;

type Source = WorkerPack | 'alertmanager' | 'prometheus';
export const SOURCES: readonly Source[] = [
  'cluster',
  'supervision',
  'slurm',
  'alertmanager',
  'prometheus',
];

/** A round in which every source answered. */
export type Seen = {
  snapshot: Omit<Snapshot, 'board'>;
  /** When the round began, ms. */
  startedAt: number;
  /**
   * The hosts with an alert on them, silenced or not. Those that wait in Prometheus count: when it
   * has just restarted, an alert that fired for days waits again.
   */
  alerting: ReadonlySet<string>;
  /**
   * The time of the oldest of what the packs say of a host, ms. Supervision may have probed it long
   * before it failed, and Slurm's pack does not read Slurm again during a job. Supervision gives the
   * time of its answer for a host that it has never probed.
   */
  dataAt(host: string): number;
  /**
   * What Supervision and Slurm say of the hosts in error or in maintenance, in one text: it changes
   * with any of them.
   */
  unwell: string;
  /**
   * Reads the lists that only an operator may, and gives the snapshot with them: why Slurm holds a
   * node and since when, what a pass could not check, which error is latched behind another. They are
   * heavy for the packs. Null when Slurm's pack has read Slurm again since this round, and `silent`
   * when a list says nothing: why, in one line.
   */
  withLists(): Promise<Seen['snapshot'] | { silent: string } | null>;
};

/** Whether the site has a pack: `unknown` until it answers, or gives two 404s in a row. */
export type Presence = 'there' | 'absent' | 'unknown';
/** The packs that a plan acts on. */
export type PlanPack = 'supervision' | 'slurm';

export type Reads = {
  /** One round, null when a source did not answer. It never rejects. */
  read(): Promise<Seen | null>;
  /** The reads that gave nothing since the start, by source. */
  errors(): ReadonlyMap<Source, number>;
  /** What the rounds have found of a pack, whatever the other sources do. */
  pack(name: PlanPack): Presence;
  /** When Slurm's pack last answered a round, ms, though it could not read Slurm; null before. */
  slurmAnsweredAt(): number | null;
};

type Deps = {
  packs: PackClient;
  /** The addresses of the tools, with no slash at their end. */
  alertmanager: string;
  prometheus: string;
  fetch: typeof globalThis.fetch;
  rules: SiteRules;
  /** The time of day, ms. */
  now(): number;
  log(line: string): void;
  /** Gives up the calls under way. */
  stop: AbortSignal;
};

/** What a read gave: its answer, that the site has no such pack, or no answer. */
type Got<T> = { data: T } | 'absent' | null;

const NOT_JSON = 'it did not answer in JSON';
const NO_SENSE = 'the answer makes no sense';

const isRead = <T>(got: Got<T>): got is { data: T } => got !== null && got !== 'absent';

/** What the pages have for a pack that the site does without. */
const ABSENT: Part<never> = {
  data: null,
  at: null,
  failure: {
    kind: 'absent',
    message: 'The pack is not installed.',
    since: 0,
    count: 2,
    refusedLogin: false,
  },
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The summary of this pack: another one may answer at its address. */
const isSummaryOf =
  (name: WorkerPack) =>
  (body: unknown): body is SummaryV1 => {
    const answer = (body ?? {}) as Partial<SummaryV1>;
    const { contract, pack, hosts, refresh, as_of: asOf, cluster } = answer;
    if (contract !== 1 || pack !== name || !isObject(hosts)) return false;
    if (!isObject(cluster) || typeof cluster.text !== 'string') return false;
    if (typeof refresh !== 'number' || typeof asOf !== 'number') return false;
    return Object.values(hosts).every(
      (host) => isObject(host) && typeof host.text === 'string' && typeof host.as_of === 'number'
    );
  };

/** The pack's jobs, but for those on a node set that BBUI cannot read. */
const jobsIn = (body: unknown): PackJob[] | string => {
  const jobs = (body as { jobs?: PackJob[] } | null)?.jobs;
  if (!Array.isArray(jobs)) return NO_SENSE;
  return jobs.filter(({ hosts }) => !('error' in readNodeset(hosts ?? '')));
};

const unwellIn = (pack: PlanPack, got: { data: SummaryV1 } | 'absent'): string[] =>
  got === 'absent'
    ? []
    : Object.entries(got.data.hosts)
        .filter(([, { state }]) => state === 'error' || state === 'maintenance')
        .map(([host, { state, text }]) => `${pack} ${host} ${state} ${text}`);

export function createReads(deps: Deps): Reads {
  const { packs, alertmanager, prometheus, fetch, rules, now, log, stop } = deps;
  const errors = new Map<Source, number>();
  /** The sources that do not answer or are not there, which have their line. */
  const logged = new Map<Source, 'failed' | 'absent'>();
  /** The packs that have answered since the start. */
  const known = new Set<WorkerPack>();
  let slurmAnsweredAt: number | null = null;
  /** The 404s in a row of the others. */
  const missing = new Map<WorkerPack, number>();
  /** By pack that has answered, a question that only an operator may ask. */
  const forOperators = new Map<PlanPack, string>();

  function answered<T>(source: Source, data: T): { data: T } {
    if (logged.delete(source)) log(`the worker reads ${source} again`);
    return { data };
  }

  function failed(source: Source, failure: string): null {
    if (stop.aborted) return null;
    errors.set(source, (errors.get(source) ?? 0) + 1);
    // The client of the packs has a line for the account.
    if (logged.get(source) === 'failed' || failure === packs.fault()?.why) return null;
    logged.set(source, 'failed');
    log(`the worker cannot read ${source}: ${failure}`);
    return null;
  }

  /**
   * A site may do without a pack: one that has never answered is not installed at its second 404 in
   * a row, since Apache may give a lone one while it reloads. The 404 of a pack that has answered is
   * a failure: its nodes may still be out.
   */
  function notFound(pack: WorkerPack): Got<never> {
    const count = (missing.get(pack) ?? 0) + 1;
    missing.set(pack, count);
    if (count < ABSENT_AFTER) return null;
    if (logged.get(pack) !== 'absent' && !stop.aborted) {
      logged.set(pack, 'absent');
      log(`the worker takes ${pack} as not installed: it answers 404`);
    }
    return 'absent';
  }

  async function readPack<T>(
    pack: WorkerPack,
    path: string,
    isAnswer: (body: unknown) => body is T,
    /** Why an answer of the pack is of no use, null when it is. */
    faultOf: (body: T) => string | null = () => null
  ): Promise<Got<T>> {
    const answer: Answer<unknown> = await packs.get(pack, path);
    const isMissing = 'silent' in answer ? answer.notFound === true : answer.status === 404;
    // No site does without the federator.
    if (isMissing && pack !== 'cluster' && !known.has(pack)) return notFound(pack);
    missing.delete(pack);
    if ('silent' in answer) return failed(pack, answer.silent);
    if (answer.status !== 200) return failed(pack, `the packs answered ${answer.status}`);
    if (!isAnswer(answer.body)) return failed(pack, NO_SENSE);
    known.add(pack);
    if (pack === 'slurm') slurmAnsweredAt = now();
    const fault = faultOf(answer.body);
    return fault === null ? answered(pack, answer.body) : failed(pack, fault);
  }

  /** `check` throws on an answer that the normalizer cannot read. */
  async function readTool<T>(
    tool: 'alertmanager' | 'prometheus',
    url: string,
    check: (body: T) => unknown
  ): Promise<{ data: T } | null> {
    const timeout = AbortSignal.timeout(TOOL_TIMEOUT_MS);
    let body: T;
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.any([timeout, stop]),
      });
      if (response.status !== 200) {
        // Left unread, the body would hold its connection.
        response.body?.cancel().catch(() => {});
        return failed(tool, `it answered ${response.status}`);
      }
      body = (await response.json()) as T;
    } catch (error) {
      if (timeout.aborted) return failed(tool, `no answer in ${TOOL_TIMEOUT_MS / 1000} seconds`);
      if (error instanceof SyntaxError) return failed(tool, NOT_JSON);
      return failed(tool, `it does not answer: ${errorCode(error)}`);
    }
    try {
      check(body);
    } catch {
      return failed(tool, NO_SENSE);
    }
    return answered(tool, body);
  }

  /** A list of a pack. It counts in no failure of `failed`: the summary of the pack has answered. */
  async function readList<T>(
    pack: PlanPack,
    path: string,
    listIn: (body: unknown) => T | string
  ): Promise<{ data: T } | { silent: string }> {
    const answer = await packs.get<unknown>(pack, path);
    if ('silent' in answer) return { silent: `${pack}: ${answer.silent}` };
    const list =
      answer.status === 200 ? listIn(answer.body) : `the packs answered ${answer.status}`;
    return typeof list === 'string' ? { silent: `${pack}: ${list}` } : { data: list };
  }

  const inPrometheus = (body: PromAlertsResponse, hosts: Parameters<typeof fromPromAlerts>[2]) => [
    ...fromPromAlerts(body, rules, hosts),
    ...fromPromFiring(body, rules, hosts),
  ];

  return {
    errors: () => errors,
    slurmAnsweredAt: () => slurmAnsweredAt,
    pack: (name) =>
      known.has(name) ? 'there' : (missing.get(name) ?? 0) < ABSENT_AFTER ? 'unknown' : 'absent',
    async read() {
      const startedAt = now();
      const [cluster, supervision, slurm, alerts, waiting] = await Promise.all([
        readPack('cluster', 'api/hosts', (body): body is FederatorHosts => isHostList(body)),
        readPack('supervision', 'api/summary', isSummaryOf('supervision')),
        // It answers with the states it read last, which nobody vouches for any more.
        readPack('slurm', 'api/summary', isSummaryOf('slurm'), ({ cluster: { text } }) =>
          isSlurmNotRead(text) ? 'the pack does not read Slurm' : null
        ),
        readTool<AmAlertV2[]>('alertmanager', `${alertmanager}/api/v2/alerts`, (body) =>
          fromAmAlerts(body, rules, null)
        ),
        readTool<PromAlertsResponse>('prometheus', `${prometheus}/api/v1/alerts`, (body) =>
          inPrometheus(body, null)
        ),
        // For /status alone: a level too low shows there before a plan needs it. No claim does.
        ...[...forOperators].map(([pack, path]) => packs.get(pack, path)),
      ]);
      const firstOf = (got: Got<SummaryV1>) =>
        isRead(got) ? Object.keys(got.data.hosts)[0] : undefined;
      const [node, supervised] = [firstOf(slurm), firstOf(supervision)];
      if (node !== undefined) {
        forOperators.set('slurm', `api/jobs?host=${encodeURIComponent(node)}`);
      }
      if (supervised !== undefined) {
        forOperators.set('supervision', `api/hosts/${encodeURIComponent(supervised)}`);
      }
      if (cluster === null || cluster === 'absent') return null;
      if (supervision === null || slurm === null || alerts === null || waiting === null)
        return null;

      const partOf = <T>(got: { data: T } | 'absent'): Part<T> =>
        got === 'absent' ? ABSENT : { data: got.data, at: startedAt, failure: null };
      const { rackPrefix: rack, islandPrefix: island } = rules;
      const inventory = fromFederator(cluster.data, { rack, island });
      const parts: WireParts = {
        ...NO_PARTS,
        inventory: partOf({ data: inventory }),
        summaries: {
          ...NO_PARTS.summaries,
          supervision: partOf(supervision),
          slurm: partOf(slurm),
        },
        alerts: partOf(alerts),
      };
      const snapshotOf = (given: WireParts) =>
        fromWire(
          given,
          now(),
          // Only packs turn stale here, by the period in their summary.
          { alertmanager: ROUND_S, prometheus: ROUND_S, loki: ROUND_S },
          rules
        );

      async function withLists(): ReturnType<Seen['withLists']> {
        // A pack that the site does without has no list, which `fromWire` leaves out.
        const none = { data: null };
        // The first, since it says whether the others are of any use.
        const nodes = slurm === 'absent' ? none : await readList('slurm', 'api/hosts', slurmListOf);
        if ('silent' in nodes) return nodes;
        // The reason of a node that came back in between would be gone, or another one.
        const hasNodes = isRead(slurm) && Object.keys(slurm.data.hosts).length > 0;
        if (hasNodes && nodes.data?.as_of !== slurm.data.as_of) return null;
        const [probed, jobs] = await Promise.all([
          supervision === 'absent'
            ? none
            : readList('supervision', 'api/hosts', (body) =>
                isHostList(body) ? (body as unknown as SupervisionHosts) : NO_SENSE
              ),
          slurm === 'absent' ? none : readList('slurm', 'api/jobs', jobsIn),
        ]);
        if ('silent' in probed) return probed;
        if ('silent' in jobs) return jobs;
        const at = now();
        const listOf = <T>({ data }: { data: T | null }): Part<T> =>
          data === null ? NO_PART : { data, at, failure: null };
        try {
          return snapshotOf({
            ...parts,
            supervisionHosts: listOf(probed),
            slurmHosts: listOf(nodes),
            packJobs: { ...parts.packJobs, slurm: listOf(jobs) },
          });
        } catch {
          return { silent: NO_SENSE };
        }
      }

      const snapshot = snapshotOf(parts);
      const byName = new Map(inventory.map((host) => [host.name, host]));
      const holding = [...snapshot.alerts, ...inPrometheus(waiting.data, byName)];
      const said = [supervision, slurm].map((got) => (got === 'absent' ? {} : got.data.hosts));
      return {
        snapshot,
        startedAt,
        alerting: new Set(holding.flatMap(({ host }) => (host === null ? [] : [host]))),
        dataAt: (host) =>
          Math.min(startedAt, ...said.map((hosts) => (hosts[host]?.as_of ?? Infinity) * 1000)),
        unwell: [...unwellIn('supervision', supervision), ...unwellIn('slurm', slurm)]
          .sort()
          .join('\n'),
        withLists,
      };
    },
  };
}

/** The facts of `isClear` on a host, or null for one that the federator does not list. */
export function clearFactsOf({ snapshot, alerting }: Seen): (host: string) => ClearFacts | null {
  const { sources, reads } = snapshot;
  const hosts = new Map(snapshot.hosts.map((host) => [host.name, host]));
  const supervised = isInstalled(sources.supervision);
  // Until Slurm has listed its nodes, any host may be one.
  const slurmUnread = reads.slurmSummary.asOf === null && isInstalled(sources.slurm);

  function slurmOf(host: Snapshot['hosts'][number]): ClearFacts['slurm'] {
    if (slurmUnread || host.packs.slurm === 'unknown') return 'unknown';
    if (host.slurm === null) return null;
    return ['idle', 'mix', 'alloc'].includes(host.slurm) ? 'up' : 'out';
  }

  return (name) => {
    const host = hosts.get(name);
    if (host === undefined) return null;
    return {
      // One that Supervision has not heard of is one it does not vouch for.
      supervision: supervised ? (host.packs.supervision ?? 'unknown') : null,
      slurm: slurmOf(host),
      alerting: alerting.has(name),
    };
  };
}
