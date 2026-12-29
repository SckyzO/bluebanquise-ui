// What the worker reads every round, through the normalizer of the pages: what the packs say of the
// hosts, and the alerts on them.
import type { SiteRules } from '../../src/data/alertRules';
import type { Snapshot } from '../../src/data/model';
import { fromWire } from '../../src/data/normalize';
import { fromFederator } from '../../src/data/normalize/federator';
import { NO_PART, NO_PARTS, type Part } from '../../src/data/normalize/parts';
import { isInstalled } from '../../src/data/packs';
import { holdsClaim } from '../../src/data/production';
import type { AmAlertV2, FederatorHosts, SummaryV1 } from '../../src/data/wire';
import type { ClearFacts } from '../../src/store/claims';
import { errorCode } from '../relay/relay';
import { isHostList } from '../store/inventory';
import type { Answer, PackClient, WorkerPack } from './packs';

/** How often the worker reads, s. */
const ROUND_S = 30;
const ALERTMANAGER_TIMEOUT_MS = 10_000;

type Source = WorkerPack | 'alertmanager';
export const SOURCES: readonly Source[] = ['cluster', 'supervision', 'slurm', 'alertmanager'];

export type Seen = {
  snapshot: Omit<Snapshot, 'board'>;
  /** When the round began, ms. */
  startedAt: number;
  /** False when Alertmanager did not answer in this round. */
  alerts: boolean;
  /**
   * The time of what the packs say of a host, ms, null when they say nothing. A Slurm node has the
   * one of its own line: the pack does not read Slurm again during a job.
   */
  dataAt(host: string): number | null;
};

export type Reads = {
  /** One round. It never rejects. */
  read(): Promise<Seen>;
  /** The reads that gave nothing since the start, by source. */
  errors(): ReadonlyMap<Source, number>;
};

type Deps = {
  packs: PackClient;
  /** Alertmanager's address, with no slash at its end. */
  alertmanager: string;
  fetch: typeof globalThis.fetch;
  rules: SiteRules;
  /** The time of day, ms. */
  now(): number;
  log(line: string): void;
  /** Gives up the calls under way. */
  stop: AbortSignal;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function isSummary(body: unknown): body is SummaryV1 {
  const { hosts, refresh, as_of: asOf, cluster } = (body ?? {}) as Partial<SummaryV1>;
  if (!isObject(hosts) || !isObject(cluster)) return false;
  if (typeof refresh !== 'number' || typeof asOf !== 'number') return false;
  return Object.values(hosts).every(
    (host) => isObject(host) && typeof host.text === 'string' && typeof host.as_of === 'number'
  );
}

/** The last answer of a read. */
function createKept<T>(isAnswer: (body: unknown) => body is T) {
  let part: Part<T> = NO_PART;
  /** The 404s in a row. */
  let missing = 0;

  return {
    part: () => part,
    /** Notes an answer of the round that began at `at`, and gives why it is none, else null. */
    take(answer: Answer<unknown>, at: number): string | null {
      const isMissing = 'silent' in answer ? answer.notFound === true : answer.status === 404;
      missing = isMissing ? missing + 1 : 0;
      if ('silent' in answer) return answer.silent;
      if (answer.status !== 200) return `the packs answered ${answer.status}`;
      if (!isAnswer(answer.body)) return 'the answer makes no sense';
      part = { data: answer.body, at, failure: null };
      return null;
    },
    /**
     * For a summary, whether its pack is not installed. Apache may give a lone 404 while it
     * reloads, so that takes two in a row. What the pack said before is dropped.
     */
    checkAbsent(at: number): boolean {
      if (missing < 2) {
        if (missing === 0 && part.failure !== null) part = NO_PART;
        return missing > 0;
      }
      const message = 'The pack is not installed.';
      part = {
        data: null,
        at: null,
        failure: { kind: 'absent', message, since: at, count: 2, refusedLogin: false },
      };
      return true;
    },
  };
}

export function createReads(deps: Deps): Reads {
  const { packs, alertmanager, fetch, rules, now, log, stop } = deps;
  const inventory = createKept((body): body is FederatorHosts => isHostList(body));
  const summaries = { supervision: createKept(isSummary), slurm: createKept(isSummary) };
  let alerts: Part<AmAlertV2[]> = NO_PART;
  const errors = new Map<Source, number>();
  /** The sources whose failure has its line. */
  const logged = new Set<Source>();

  function note(source: Source, failure: string | null): void {
    if (stop.aborted) return;
    if (failure === null) {
      if (logged.delete(source)) log(`the worker reads ${source} again`);
      return;
    }
    errors.set(source, (errors.get(source) ?? 0) + 1);
    // The client of the packs has a line for the account.
    if (logged.has(source) || failure === packs.fault()) return;
    logged.add(source);
    log(`the worker cannot read ${source}: ${failure}`);
  }

  async function readInventory(at: number): Promise<void> {
    note('cluster', inventory.take(await packs.get('cluster', 'api/hosts'), at));
  }

  async function readSummary(pack: 'supervision' | 'slurm', at: number): Promise<void> {
    const kept = summaries[pack];
    const failure = kept.take(await packs.get(pack, 'api/summary'), at);
    // A site may do without the pack: its 404 is no failure.
    note(pack, kept.checkAbsent(at) ? null : failure);
  }

  /** The alerts, or why there are none. */
  async function askAlerts(): Promise<AmAlertV2[] | string> {
    const timeout = AbortSignal.timeout(ALERTMANAGER_TIMEOUT_MS);
    try {
      const response = await fetch(`${alertmanager}/api/v2/alerts`, {
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.any([timeout, stop]),
      });
      if (response.status !== 200) {
        // Left unread, the body would hold its connection.
        response.body?.cancel().catch(() => {});
        return `it answered ${response.status}`;
      }
      const body: unknown = await response.json();
      return Array.isArray(body) ? (body as AmAlertV2[]) : 'the answer makes no sense';
    } catch (error) {
      if (timeout.aborted) return `no answer in ${ALERTMANAGER_TIMEOUT_MS / 1000} seconds`;
      if (error instanceof SyntaxError) return 'it did not answer in JSON';
      return `it does not answer: ${errorCode(error)}`;
    }
  }

  async function readAlerts(at: number): Promise<boolean> {
    const answer = await askAlerts();
    const isAnswer = typeof answer !== 'string';
    if (isAnswer) alerts = { data: answer, at, failure: null };
    note('alertmanager', isAnswer ? null : answer);
    return isAnswer;
  }

  return {
    errors: () => errors,
    async read() {
      const startedAt = now();
      const [, , , answered] = await Promise.all([
        readInventory(startedAt),
        readSummary('supervision', startedAt),
        readSummary('slurm', startedAt),
        readAlerts(startedAt),
      ]);
      const hosts = inventory.part();
      const supervision = summaries.supervision.part();
      const slurm = summaries.slurm.part();
      const snapshot = fromWire(
        {
          ...NO_PARTS,
          inventory: hosts.data
            ? {
                ...hosts,
                data: fromFederator(hosts.data, {
                  rack: rules.rackPrefix,
                  island: rules.islandPrefix,
                }),
              }
            : NO_PART,
          summaries: { ...NO_PARTS.summaries, supervision, slurm },
          alerts,
        },
        now(),
        // Only packs turn stale here, by the period in their summary.
        { alertmanager: ROUND_S, prometheus: ROUND_S, loki: ROUND_S },
        rules
      );
      return {
        snapshot,
        startedAt,
        alerts: answered,
        dataAt(host) {
          const node = slurm.data?.hosts[host];
          const times = [
            ...(supervision.at === null ? [] : [supervision.at]),
            ...(node === undefined ? [] : [node.as_of * 1000]),
          ];
          return times.length === 0 ? null : Math.min(...times);
        },
      };
    },
  };
}

/** The facts of `isClear` on a host, or null for one that the federator does not list. */
export function clearFactsOf({ snapshot }: Seen): (host: string) => ClearFacts | null {
  const { sources, reads } = snapshot;
  const hosts = new Map(snapshot.hosts.map((host) => [host.name, host]));
  const alerting = new Set(snapshot.alerts.filter(holdsClaim).map(({ host }) => host));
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
