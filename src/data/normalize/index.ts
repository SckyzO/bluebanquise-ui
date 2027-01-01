// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import type { ActionJob, Host, OtherPass, PackId, SourceTile, Snapshot } from '../model';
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
import { createKeep, type Keep } from './keep';
import {
  fromAlertsDay,
  fromPromRange,
  fromServicesDay,
  fromStorageFree,
  fromStorageUsed,
} from './metrics';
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
  fromProbeTest,
  fromSupervisionProbes,
  fromSupervisionHost,
} from './supervision';

export {
  fromAlertsDay,
  fromStorageFree,
  fromStorageUsed,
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
  fromServicesDay,
  fromSilences,
  fromSupervisionConfig,
  fromSupervisionGroups,
  fromProbeTest,
  fromSupervisionProbes,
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
 * What a tool says, from its reads: as old as the oldest that answered, with the failure that holds
 * and began first.
 */
function toolTile(reads: Part<unknown>[], refresh: number): SourceTile {
  const answered = reads.flatMap((r) => r.at ?? []);
  return {
    text: '',
    asOf: answered.length === 0 ? 0 : Math.min(...answered),
    refresh,
    failure: firstFailure(reads),
  };
}

// Before the inventory answers, and where nobody looks for lost alerts: always these two lists.
const NO_HOSTS: Snapshot['inventory'] = [];
const NONE_LOST: Snapshot['unreached'] = [];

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
 * The hosts whose pass in the list is not the one of the summary: the two are read one after the other,
 * and a pass may run in between. Under a maintenance, the summary does not date its pass.
 */
function otherPassesOf(
  summary: SummaryV1 | null,
  list: SupervisionHosts | null
): Snapshot['otherPasses'] {
  const passes = new Map<string, OtherPass>();
  for (const { host, last_probe, failed } of list?.hosts ?? []) {
    const said = summary?.hosts[host];
    if ((said?.state !== 'ok' && said?.state !== 'error') || last_probe === null) continue;
    // The summary counts in seconds.
    const listedAt = Math.floor(Date.parse(last_probe) / 1000);
    if (Number.isNaN(listedAt) || listedAt === said.as_of) continue;
    passes.set(host, { failed, isOlder: listedAt < said.as_of });
  }
  return passes;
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
 * How many of the times of a pack's data are too old at `at`. For the same data, the same count
 * means that the same hosts are: the oldest are the first to be.
 */
function oldAt(pack: PackId, data: SummaryV1 | null, at: number, keep: Keep): number {
  if (data === null) return 0;
  const times = keep(`times of ${pack}`, [data], () => [
    ...new Set(Object.values(data.hosts).map((h) => h.as_of)),
  ]);
  return times.filter((asOf) => isStale(asOf * 1000, data.refresh, at)).length;
}

/** The hosts of the inventory, with what the packs say of each. `leftOut` does not count in `fed`. */
function hostsOf(
  { inventory, summaries, supervisionHosts, slurmHosts }: WireParts,
  {
    actions,
    leftOut,
    isUnprobed,
  }: { actions: ActionJob[]; leftOut: PackId[]; isUnprobed: boolean },
  now: number,
  slurmTimeZone: string | null,
  judgedAt: ReadonlyMap<PackId, number> | undefined
): Host[] {
  const { supervision, operation, slurm } = summaries;
  const states = fromSummaries(summaries, now, judgedAt);
  const slurmNodes = read(slurmHosts, (a) => fromSlurmHosts(a, slurmTimeZone), new Map());
  const slurmChanges = slurmChangesOf(actions);
  const probed = new Map(supervisionHosts.data?.hosts.map((h) => [h.host, h]));
  const unprobed: Host['packs'] = isUnprobed ? { supervision: 'unknown' } : {};
  return (inventory.data ?? []).map((h) => {
    const packs = { ...unprobed, ...states.get(h.name) };
    const inList = probed.get(h.name);
    const { failed, latched } = errorsOf(supervision.data?.hosts[h.name], inList);
    const counted = Object.entries(packs).filter(([pack]) => !leftOut.includes(pack as PackId));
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
 * `keep` is the memory of a source that reads often: the lists that thousands of hosts make long are
 * then made again only when what they come from has changed, the age of the packs' data included. A
 * browser that changes its own time zone meanwhile is seen at the next answer only.
 */
export function fromWire(
  given: WireParts,
  now: number,
  refresh: Refresh,
  rules: AlertRules = DEFAULT_ALERT_RULES,
  slurmTimeZone: string | null = null,
  judgedAt?: ReadonlyMap<PackId, number>,
  keep: Keep = createKeep()
): Omit<Snapshot, 'board'> {
  const parts = installedOnly(given);
  const { packJobs } = parts;
  const { supervision, operation, slurm } = parts.summaries;
  const actions = keep(
    'actions',
    [packJobs.supervision.data, packJobs.operation.data, packJobs.slurm.data],
    () =>
      fromPackJobs({
        supervision: packJobs.supervision.data ?? [],
        operation: packJobs.operation.data ?? [],
        slurm: packJobs.slurm.data ?? [],
      })
  );
  // Until it answers, nothing says that a host is OK. The other packs do not have every host.
  const isUnprobed = supervision.data === null && !isAbsent(supervision);
  const packIds = Object.keys(parts.summaries) as PackId[];
  const leftOut = packIds.filter((p) => isLeftOut(p, parts.summaries[p]));
  const old = packIds.map((p) => oldAt(p, parts.summaries[p].data, judgedAt?.get(p) ?? now, keep));
  const inventory = parts.inventory.data;
  const hosts = keep(
    'hosts',
    [
      inventory,
      supervision.data,
      operation.data,
      slurm.data,
      parts.supervisionHosts.data,
      parts.slurmHosts.data,
      slurmTimeZone,
      actions,
      isUnprobed,
      leftOut.join(),
      ...old,
    ],
    () => hostsOf(parts, { actions, leftOut, isUnprobed }, now, slurmTimeZone, judgedAt)
  );

  const known = keep('known', [inventory], () =>
    inventory === null ? null : new Map(inventory.map((h) => [h.name, h]))
  );
  const am = read(parts.alerts, (a) => fromAmAlerts(a, rules, known), []);
  const pending = read(parts.pending, (r) => fromPromAlerts(r, rules, known), []);
  const audit = read(parts.audit, ({ lines }) => fromAudit(lines, new Set(known?.keys())), []);
  return {
    now,
    hosts,
    otherPasses: keep('other passes', [supervision.data, parts.supervisionHosts.data], () =>
      otherPassesOf(supervision.data, parts.supervisionHosts.data)
    ),
    inventory: inventory ?? NO_HOSTS,
    sources: {
      supervision: packTile(supervision, [parts.supervisionHosts], judgedAt?.get('supervision')),
      operation: packTile(operation, [packJobs.operation], judgedAt?.get('operation')),
      slurm: packTile(slurm, [parts.slurmHosts, packJobs.slurm], judgedAt?.get('slurm')),
      alertmanager: toolTile([parts.alerts, parts.silences], refresh.alertmanager),
      prometheus: toolTile([parts.pending], refresh.prometheus),
      loki: toolTile([parts.audit], refresh.loki),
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
    bbui: null,
    silences: read(parts.silences, fromSilences, []),
    jobs: keep('jobs', [parts.jobs.data], () =>
      read(parts.jobs, fromSlurmrestd, { running: [], pending: [] })
    ),
    jobCounts: slurm.data === null ? null : jobCountsOf(slurm.data.cluster.text),
    events: [...read(parts.supervisionEvents, fromSupervisionEvents, []), ...audit].sort(byNewest),
    actions,
    // Client-side: the feed adds them (data/feed.ts).
    notifications: [],
  };
}
