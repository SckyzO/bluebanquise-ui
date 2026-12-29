// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import { LOG_QUERY_LIMIT } from '../logQuery';
import type { ClusterEvent, Host, PackId, SourceTile, Snapshot } from '../model';
import { isLeftOut } from '../packs';
import { fedState, hasHiddenError, isStale } from '../rules';
import type { SummaryV1, SupervisionHosts } from '../wire';
import {
  fromAmAlerts,
  fromPromAlerts,
  fromPromFiring,
  fromRuleAlerts,
  fromSilences,
} from './alerts';
import { fromAudit } from './audit';
import { fromBbuiBoard, fromBbuiHost, fromBbuiJournal, fromBbuiThread } from './bbui';
import { fromFederator } from './federator';
import { fromGpuInventory, fromGpuNow, fromGpuRange } from './gpus';
import { fromPackJobs } from './jobs';
import { fromPromRange } from './metrics';
import { firstFailure, NO_PART, stateOf, type Part, type WireParts } from './parts';
import { fromRules } from './rules';
import { fromSlurmrestd } from './slurmrestd';
import { fromSlurmHosts, slurmChangesOf, slurmNodeOf } from './slurmNodes';
import {
  failuresOf,
  fromSummaries,
  isAbsent,
  isNeverProbed,
  jobCountsOf,
  packTile,
  powerOf,
} from './summaries';
import {
  byNewest,
  fromSupervisionConfig,
  fromSupervisionEvents,
  fromSupervisionGroups,
  fromSupervisionHost,
} from './supervision';

export {
  fromAmAlerts,
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiThread,
  fromFederator,
  fromGpuInventory,
  fromGpuNow,
  fromGpuRange,
  fromPromAlerts,
  fromPromFiring,
  fromPromRange,
  fromRuleAlerts,
  fromRules,
  fromSilences,
  fromSupervisionConfig,
  fromSupervisionGroups,
  fromSupervisionHost,
};

/**
 * The seconds between two reads of each tool. A pack gives its refresh period in its summary, a
 * tool gives none.
 */
export type Refresh = Record<'alertmanager' | 'prometheus' | 'loki', number>;

/** The last answer of a read, normalized, or `missing` when it never answered. */
function read<T, R>({ data }: Part<T>, normalize: (data: T) => R, missing: NoInfer<R>): R {
  return data === null ? missing : normalize(data);
}

/**
 * The tile of a tool, from its reads: as old as the oldest that answered, and unknown when one
 * never answered or has a failure that holds. The failure is the one that began first.
 */
function toolTile(reads: Part<unknown>[], text: string, refresh: number): SourceTile {
  const answered = reads.flatMap((r) => r.at ?? []);
  const failure = firstFailure(reads);
  return {
    state: failure === null && answered.length === reads.length ? 'ok' : 'unknown',
    text,
    version: null,
    asOf: answered.length === 0 ? 0 : Math.min(...answered),
    refresh,
    failure,
  };
}

// Before the inventory answers, and where nobody looks for lost alerts: always these two lists.
const NO_HOSTS: Snapshot['inventory'] = [];
const NONE_LOST: Snapshot['unreached'] = [];

const DAY_MS = 24 * 3_600_000;

/** What the packs wrote in the last 24 h. Some are left out when one answer could not hold them. */
function countOf(more: boolean, audit: ClusterEvent[], now: number): string {
  if (more) return `More than ${LOG_QUERY_LIMIT} pack events in 24 h`;
  const events = audit.filter((e) => e.ts >= now - DAY_MS).length;
  return `${events === 0 ? 'No' : events} pack event${events > 1 ? 's' : ''} in 24 h`;
}

const namesNoHost = ({ data }: Part<SummaryV1>) =>
  data !== null && Object.keys(data.hosts).length === 0;

/** The part of a read whose last answer says nothing. */
const unanswered = ({ failure }: Part<unknown>): Part<never> => ({ ...NO_PART, failure });

/**
 * The parts, without what a pack that is not installed gave before: its last lists would stay. The
 * nodes of a Slurm that its pack has not read yet are no answer either.
 */
function installedOnly(parts: WireParts): WireParts {
  const { summaries, packJobs, slurmHosts } = parts;
  const summary = (pack: PackId) =>
    isAbsent(summaries[pack]) ? unanswered(summaries[pack]) : summaries[pack];
  const list = <T>(pack: PackId, part: Part<T>): Part<T> =>
    isAbsent(summaries[pack]) ? NO_PART : part;
  return {
    ...parts,
    summaries: {
      supervision: summary('supervision'),
      operation: summary('operation'),
      slurm: summary('slurm'),
    },
    supervisionHosts: list('supervision', parts.supervisionHosts),
    supervisionEvents: list('supervision', parts.supervisionEvents),
    slurmHosts: list(
      'slurm',
      slurmHosts.data?.as_of === null ? unanswered(slurmHosts) : slurmHosts
    ),
    packJobs: {
      supervision: list('supervision', packJobs.supervision),
      operation: list('operation', packJobs.operation),
      slurm: list('slurm', packJobs.slurm),
    },
  };
}

type HostErrors = { failed: string[]; latched: boolean };
const NO_ERROR: HostErrors = { failed: [], latched: false };

/**
 * The checks that fail on a host and whether an error waits for an acknowledge. The summary, read
 * more often, says what fails now; the list, which a viewer has not, adds what its text cannot: an
 * error to acknowledge while a check fails, and all of it under a maintenance.
 */
function errorsOf(
  summary: SummaryV1['hosts'][string] | undefined,
  listed: SupervisionHosts['hosts'][number] | undefined
): HostErrors {
  if (summary?.state === 'maintenance') {
    return listed ? { failed: listed.failed, latched: listed.latched } : NO_ERROR;
  }
  if (summary?.state !== 'error') return NO_ERROR;
  const { failed, latched } = failuresOf(summary.text);
  return { failed, latched: latched || listed?.latched === true };
}

/**
 * Whether Supervision's last pass on a host could check none of its probes: it calls the host
 * unknown, on data that is not old at `at`.
 */
function isNoneChecked(
  data: SummaryV1 | null,
  listed: SupervisionHosts['hosts'][number] | undefined,
  at: number
): boolean {
  if (data === null || !listed?.not_checked?.length || listed.last_probe === null) return false;
  const host = data.hosts[listed.host];
  return host?.state === 'unknown' && !isStale(host.as_of * 1000, data.refresh, at);
}

/**
 * Everything the screens read, from the last answer of every read, but the board: the source reads
 * it apart, behind its ETag (`fromBbuiBoard`), and keeps the same one while it does not change. A
 * read that never answered gives an empty list. A pack or a tool then has an unknown tile with no
 * age and no count. `reads` tells the silence of the reads it holds from an answer with nothing in
 * it. Nothing here does so for Supervision's events. `rules` are the site's: which host an alert is
 * about, and which alerts it leaves out. `slurmTimeZone` is the zone of the Slurm server, null for
 * the browser's own. `judgedAt` is for the states of the hosts, and for what says that they are old:
 * the time a pack's data is judged at, when it is not `now` (live/index.ts).
 * `ruleAlerts` is all that `parts.pending` holds: a live site, which rewrites that part, gives its
 * own (live/index.ts).
 */
export function fromWire(
  given: WireParts,
  now: number,
  refresh: Refresh,
  rules: AlertRules = DEFAULT_ALERT_RULES,
  slurmTimeZone: string | null = null,
  judgedAt?: ReadonlyMap<PackId, number>
): Omit<Snapshot, 'board'> {
  const parts = installedOnly(given);
  const { packJobs } = parts;
  const { supervision, operation, slurm } = parts.summaries;
  const states = fromSummaries(parts.summaries, now, judgedAt);
  const slurmNodes = read(parts.slurmHosts, (a) => fromSlurmHosts(a, slurmTimeZone), new Map());
  const actions = fromPackJobs({
    supervision: packJobs.supervision.data ?? [],
    operation: packJobs.operation.data ?? [],
    slurm: packJobs.slurm.data ?? [],
  });
  const slurmChanges = slurmChangesOf(actions);
  const probed = new Map(parts.supervisionHosts.data?.hosts.map((h) => [h.host, h]));
  // Until it answers, nothing says that a host is OK. The other packs do not have every host.
  const unprobed: Host['packs'] =
    supervision.data === null && !isAbsent(supervision) ? { supervision: 'unknown' } : {};

  const leftOut = new Set<string>(
    (Object.keys(parts.summaries) as PackId[]).filter((p) => isLeftOut(p, parts.summaries[p]))
  );

  const inventory = parts.inventory.data;
  const hosts = (inventory ?? []).map((h) => {
    const packs = { ...unprobed, ...states.get(h.name) };
    const inList = probed.get(h.name);
    const { failed, latched } = errorsOf(supervision.data?.hosts[h.name], inList);
    const counted = Object.entries(packs).filter(([pack]) => !leftOut.has(pack));
    const values = counted.map(([, state]) => state);
    const fed = fedState(values);
    const listed = slurmNodes.get(h.name);
    return {
      name: h.name,
      group: h.group,
      rack: h.rack,
      rackGroup: h.rackGroup,
      island: h.island,
      hw: h.hw,
      os: h.os,
      packs,
      fed,
      hiddenError: hasHiddenError(fed, values, latched),
      latched,
      failed,
      notChecked: inList?.not_checked ?? [],
      noneChecked: isNoneChecked(supervision.data, inList, judgedAt?.get('supervision') ?? now),
      neverProbed: isNeverProbed(supervision.data?.hosts[h.name]?.text),
      power: powerOf(operation.data?.hosts[h.name]?.text),
      ...slurmNodeOf(h.name, slurm.data?.hosts[h.name], listed, slurmChanges),
      partitions: listed?.partitions ?? [],
    };
  });

  const known = inventory === null ? null : new Map(inventory.map((h) => [h.name, h]));
  const am = read(parts.alerts, (a) => fromAmAlerts(a, rules, known), []);
  const pending = read(parts.pending, (r) => fromPromAlerts(r, rules, known), []);
  const audit = read(parts.audit, ({ lines }) => fromAudit(lines, new Set(known?.keys())), []);
  // A tool that never answered has no count: zero would read as an answer.
  const count = (part: Part<unknown>, text: string) => (part.data === null ? '' : text);
  const firing = am.filter((a) => a.state === 'firing').length;
  return {
    now,
    hosts,
    inventory: inventory ?? NO_HOSTS,
    sources: {
      supervision: packTile(supervision, [parts.supervisionHosts], judgedAt?.get('supervision')),
      operation: packTile(operation, [packJobs.operation], judgedAt?.get('operation')),
      slurm: packTile(slurm, [parts.slurmHosts, packJobs.slurm], judgedAt?.get('slurm')),
      alertmanager: toolTile(
        [parts.alerts, parts.silences],
        count(parts.alerts, `${firing} firing`),
        refresh.alertmanager
      ),
      prometheus: toolTile(
        [parts.pending],
        count(parts.pending, `${pending.length} pending`),
        refresh.prometheus
      ),
      loki: toolTile(
        [parts.audit],
        read(parts.audit, ({ more }) => countOf(more, audit, now), ''),
        refresh.loki
      ),
    },
    reads: {
      inventory: stateOf(parts.inventory),
      alerts: stateOf(parts.alerts),
      silences: stateOf(parts.silences),
      pending: stateOf(parts.pending),
      jobs: stateOf(parts.jobs),
      supervisionSummary: stateOf(supervision),
      operationSummary: stateOf(operation),
      // A pack that has just started names no host until its worker has read Slurm: no answer about
      // the nodes yet. Slurm alone: nothing says the other packs do the same.
      slurmSummary: stateOf(namesNoHost(slurm) ? unanswered(slurm) : slurm),
      supervisionHosts: stateOf(parts.supervisionHosts),
      slurmHosts: stateOf(parts.slurmHosts),
      operationJobs: stateOf(packJobs.operation),
      slurmJobs: stateOf(packJobs.slurm),
      audit: stateOf(parts.audit),
      board: parts.board,
    },
    auditCut: read(parts.audit, ({ more }) => more, false),
    alerts: [...am, ...pending],
    ruleAlerts: read(parts.pending, (r) => fromRuleAlerts(r, rules, known), []),
    // It takes the time of each sight: the live source finds them (live/arrivals.ts).
    unreached: NONE_LOST,
    silences: read(parts.silences, fromSilences, []),
    jobs: read(parts.jobs, fromSlurmrestd, { running: [], pending: [] }),
    jobCounts: slurm.data === null ? null : jobCountsOf(slurm.data.cluster.text),
    events: [...read(parts.supervisionEvents, fromSupervisionEvents, []), ...audit].sort(byNewest),
    actions,
    // Client-side: the feed adds them (data/feed.ts).
    notifications: [],
  };
}
