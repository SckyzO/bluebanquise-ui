// The DataSource of a live site. It reads the packs, Alertmanager, Prometheus, the list of hosts,
// Loki, slurmrestd and BBUI's own store, the one it writes to.
import { ASLEEP_MS, type Hidden } from '../app/hidden';
import type { OptionalTool } from '../app/mode';
import { LOGIN_REFUSED, LoginRefused, type Session } from '../app/session';
import type { Config } from '../config';
import { createFeed } from '../data/feed';
import type { AlertRules } from '../data/hostOf';
import { hostsOfIn } from '../data/logql';
import type { Board, HostRead, InventoryHost, PackId, ReadState, Snapshot } from '../data/model';
import {
  fromFederator,
  fromGpuInventory,
  fromRuleAlerts,
  fromRules,
  fromSupervisionGroups,
  fromSupervisionProbes,
  fromWire,
  type Refresh,
} from '../data/normalize';
import { createKeep } from '../data/normalize/keep';
import { addressesOf } from '../data/normalize/federator';
import { holds, isSilence, NO_PARTS, stateOf, type Part } from '../data/normalize/parts';
import { isAbsent } from '../data/normalize/summaries';
import { noDataText, STORE_NAME, waitingForHosts } from '../data/noData';
import { isSilent } from '../data/packs';
import type { GroupPrefixes } from '../data/racks';
import { ReadError } from '../data/readError';
import type { Actions, DataSource } from '../data/source';
import type { PackJob, SummaryV1 } from '../data/wire';
import { asOperator } from './asOperator';
import type { BbuiWatch } from './bbui';
import type { Clock } from './clock';
import { createConsoles } from './console';
import { createGate, type Gate } from './gate';
import { createHosts, type OwnParts } from './hosts';
import { READ_TIMEOUT_MS, type HttpReader } from './http';
import { withLatched } from './latched';
import { AUDIT_PERIOD_MS, createLoki } from './loki';
import { createPacks, hostsChanged, nodesSilent } from './packs';
import { createPoller, type Poller } from './poller';
import { createProposed, createQueries } from './queries';
import {
  ALERTMANAGER_PERIOD_MS,
  PROMETHEUS_PERIOD_MS,
  readsOf,
  type JobList,
  type Read,
} from './reads';
import { createRecords } from './records';
import { share } from './share';
import { createLiveStore, READ_ONLY } from './store';
import { createArrivals } from './arrivals';
import type { HttpWithWrites } from './writes';

const refuse = (): never => {
  throw new Error(READ_ONLY);
};

const ACT: Actions = {
  ack: refuse,
  maintStart: refuse,
  maintStop: refuse,
  probe: refuse,
  drain: refuse,
  resume: refuse,
  power: refuse,
  silence: refuse,
  expireSilence: refuse,
};

// In seconds.
const REFRESH: Refresh = {
  alertmanager: ALERTMANAGER_PERIOD_MS / 1000,
  prometheus: PROMETHEUS_PERIOD_MS / 1000,
  loki: AUDIT_PERIOD_MS / 1000,
};

/** Before the first answer of the store, which `reads.board` tells from a board with nothing. */
const NO_BOARD: Board = {
  revision: 0,
  claims: [],
  claimByHost: new Map(),
  plans: [],
  me: { user: '', lastVisit: null },
  lastUpdates: new Map(),
  back: [],
  sinceLastVisit: { notes: 0, maintenances: 0 },
  firstSeen: new Map(),
};

// As many as the demo keeps.
const FEED_CAPS = { events: 400, notifications: 40 };

/**
 * A snapshot comes out with an answer or a failure, or on a tick: at most once a second, and at
 * least every 5 s. The ticks alone would not do: a browser slows them to one a minute in a tab
 * hidden for long. Some do not wait for that second: at the end of a write, when a page opens on a
 * host whose newest entry alone was read, when a role that reads less comes, and when the reads that
 * began together are all in. The last two come beside the others, which go on as if they had not.
 */
const TICK_MS = 1_000;
const PUBLISH_MS = 5_000;
/**
 * How many requests to Prometheus are out at once: the questions of the pages and every read of it
 * that is repeated. Over HTTP/1.1 a browser keeps six connections to a site. The packs and the
 * federator have two (packs.ts), and one is left: the alerts and the silences of Alertmanager,
 * which leave together, BBUI's own `/me` and the reads of its store, one at a time (store.ts), take
 * turns on it. The writes, the reads that follow one and the first-seen reports go around that queue
 * of the store: they are few, and short. On a site with Loki or slurmrestd, those two share one of
 * Prometheus' three: the packs' actions and Slurm's jobs take it before the log queries that wait.
 */
const AT_ONCE = 3;

const PACKS = ['supervision', 'operation', 'slurm'] as const satisfies readonly PackId[];

const jobsOf = (part: Part<JobList>): Part<PackJob[]> =>
  part.data === null ? part : { ...part, data: part.data.jobs };

/** What the store has of a host. */
type OwnRecord = ReturnType<ReturnType<typeof createRecords>['detail']>;

/** What `compute` makes of the last answer of a read, once per answer; null before the first. */
function ofAnswer<T, R>(poller: Poller<T>, compute: (data: T) => R): () => R | null {
  let last: { data: T; made: R } | null = null;
  return () => {
    const { data } = poller.part();
    if (data === null) return null;
    if (last?.data !== data) last = { data, made: compute(data) };
    return last.made;
  };
}

/**
 * Finds an item of a list by its name, the first one that has it. The names are listed once, and
 * again when `list` gives another one: a page asks for hundreds of hosts out of thousands.
 */
function firstByName<T extends { name: string }>(list: () => readonly T[]) {
  let last: { list: readonly T[]; byName: Map<string, T> } | null = null;
  return (name: string): T | undefined => {
    const items = list();
    if (last?.list !== items) {
      const byName = new Map<string, T>();
      for (const item of items) if (!byName.has(item.name)) byName.set(item.name, item);
      last = { list: items, byName };
    }
    return last.byName.get(name);
  };
}

/** On a copy: a listener that leaves and comes back meanwhile would be called without end. */
function tell(listeners: ReadonlySet<() => void>) {
  for (const listener of [...listeners]) if (listeners.has(listener)) listener();
}

/**
 * The live site as a DataSource. It reads while someone listens, and Alertmanager alone while the
 * tab is hidden: the notifications come from there. The alert rules have their own listeners, and
 * are read for them alone. The packs' actions are read from Loki, and Slurm's jobs from slurmrestd,
 * for an operator, on a site that has the tool. The lists of a pack are read once its summary has
 * answered, and only for a role that may read them, and so are the routes of a host and its console,
 * while a page watches them. The board of BBUI's store is read for every role, and what the store
 * keeps of the hosts watched is read again when the board says that something was written. A refused
 * login ends everything, until the page loads anew.
 */
export function createLiveSource({
  basePath,
  config,
  session,
  http,
  bbui,
  clock,
  now,
  hidden,
  tools,
  plans,
}: {
  basePath: string;
  /** Read once, here. */
  config: Config;
  session: Session;
  http: HttpWithWrites;
  /** Whether BBUI itself answers, as `http` tells it. */
  bbui: Pick<BbuiWatch, 'outage' | 'mayBeOut' | 'onReturn'>;
  /** The browser's own: it holds the waits. */
  clock: Clock;
  /** The site's time: it dates the snapshot and the answers. */
  now(): number;
  hidden: Hidden;
  /** The optional tools that the site has set up. */
  tools: ReadonlySet<OptionalTool>;
  /** Whether the server runs the planned maintenances. */
  plans: boolean;
}): DataSource {
  const rules: AlertRules = {
    labels: config.hosts.labels,
    bmcName: config.hosts.bmcName,
    ignore: config.alerts.ignore,
    clusterWide: config.alerts.clusterWide,
  };
  const prefixes: GroupPrefixes = {
    rack: config.hosts.rackPrefix,
    island: config.hosts.islandPrefix,
  };
  /** Aborted by the refusal of the login, whoever found it. */
  const over = new AbortController();
  // An answer came, or a failure, since the last snapshot.
  let changed = false;
  /**
   * The reads that begin together, when a page opens, a tab shows again, the machine wakes, a login
   * is no longer held back or the role changes: since when, on the browser's clock, and those that
   * have answered or failed. null once they all have, or once a second has passed.
   */
  let round: { at: number; heard: Set<Poller<unknown>> } | null = null;
  const poll = <T>(
    { name, url, periodMs, check }: Read<T>,
    from: HttpReader,
    { confirmAbsent = false, changed = answered } = {}
  ): Poller<T> => {
    const poller = createPoller({
      read: (signal) => from.json(name, url, check, signal),
      periodMs,
      clock,
      now,
      confirmAbsent,
      changed() {
        round?.heard.add(poller);
        changed();
      },
    });
    return poller;
  };
  const reads = readsOf(basePath, rules);
  const gate = createGate(tools.size > 0 ? AT_ONCE - 1 : AT_ONCE, { together: true });
  /**
   * The connection of Loki and slurmrestd: one of them down says nothing of the other. The jobs and
   * the packs' actions can each pass once before a log query that waits.
   */
  const sharedGate = createGate(1, { together: false, passes: 2 });
  // Before the charts that wait, or the log queries: a page of them would hold the alerts back, or
  // the jobs.
  const aheadIn = (line: Gate): HttpReader => ({
    json: (name, url, check, signal) =>
      line(signal, () => http.json(name, url, check, signal), { first: true }),
  });
  const fromPrometheus = aheadIn(gate);
  const packs = createPacks({ http, clock });
  const hosts = poll(reads.hosts, packs('cluster', { first: true }));
  const alerts = poll(reads.alerts, http);
  const silences = poll(reads.silences, http);
  const prometheusAlerts = poll(reads.prometheusAlerts, fromPrometheus);
  const gpus = poll(reads.gpus, fromPrometheus);

  /** How many times the summary of each pack was asked: which question an answer is to. */
  const questions: Record<PackId, number> = { supervision: 0, operation: 0, slurm: 0 };
  function pollSummary(pack: PackId) {
    const from = packs(pack, { first: true });
    const counted: HttpReader = {
      json(name, url, check, signal) {
        questions[pack] += 1;
        return from.json(name, url, check, signal);
      },
    };
    const changed = () => summaryRead(pack);
    return poll(reads.summaries[pack], counted, { confirmAbsent: true, changed });
  }
  const pollList = <T>(pack: PackId, read: Read<T>) =>
    poll(read, packs(pack), { confirmAbsent: true });
  const summaries: Record<PackId, Poller<SummaryV1>> = {
    supervision: pollSummary('supervision'),
    operation: pollSummary('operation'),
    slurm: pollSummary('slurm'),
  };
  const supervisionHosts = pollList('supervision', reads.supervisionHosts);
  const operationJobs = pollList('operation', reads.operationJobs);
  const slurmHosts = pollList('slurm', reads.slurmHosts);
  const slurmJobs = pollList('slurm', reads.slurmJobs);
  /** What each pack gives beside its summary, all of the operator level. */
  const lists: Record<PackId, Poller<unknown>[]> = {
    supervision: [supervisionHosts],
    operation: [operationJobs],
    slurm: [slurmHosts, slurmJobs],
  };
  const allLists = PACKS.flatMap((pack) => lists[pack]);

  const store = createLiveStore({
    http,
    clock,
    now,
    changed() {
      round?.heard.add(store.board);
      const { data, failure } = store.board.part();
      if (data !== null && failure === null) void records.boardRead(data.revision);
      answered();
    },
    dependents: readRecords,
    publish() {
      if (over.signal.aborted) return;
      // The write can end just after a sleep, before the tick.
      awake();
      publish();
    },
  });

  const always = [alerts, silences];
  const whileShown = [
    store.board,
    hosts,
    prometheusAlerts,
    gpus,
    ...PACKS.map((pack) => summaries[pack]),
  ];
  // Apart from the snapshot: the pages that do not show the rules do not pay for them.
  const rulesListeners = new Set<() => void>();
  const alertRules = createPoller({
    read: async (signal) => {
      const { name, url, check } = reads.alertRules;
      const answer = await fromPrometheus.json(name, url, check, signal);
      return fromRules(answer, rules.ignore);
    },
    periodMs: reads.alertRules.periodMs,
    clock,
    now,
    changed: () => tell(rulesListeners),
  });
  /** What the packs did, from their audit. */
  const audit = createPoller({
    read: (signal) => loki.audit(signal),
    periodMs: AUDIT_PERIOD_MS,
    clock,
    now,
    changed() {
      round?.heard.add(audit);
      answered();
    },
  });
  /** Slurm's own jobs: `slurmJobs` are the actions of its pack. */
  const batchJobs = poll(reads.batchJobs, aheadIn(sharedGate));
  const pollers: Poller<unknown>[] = [
    ...always,
    ...whileShown,
    ...allLists,
    batchJobs,
    audit,
    alertRules,
  ];

  /** The watchers of hosts and the readers of consoles: the source runs for them too. */
  const followers = new Set<object>();
  const knownHosts = ofAnswer(hosts, (list) => new Set(list.hosts.map(({ host }) => host)));
  const hasHost = (name: string) => knownHosts()?.has(name) ?? true;
  const probed = ofAnswer(supervisionHosts, (list) => new Map(list.hosts.map((h) => [h.host, h])));
  const hostReads = createHosts({
    routes: reads.hostRoutes,
    packs,
    clock,
    now,
    changed: answered,
    ready: (server, host) => (server === 'cluster' || isThere(server)) && hasHost(host),
    said(host) {
      const state = given.supervision.data?.hosts[host]?.state;
      const listed = probed()?.get(host);
      return {
        ...(state && { state }),
        ...(listed && {
          checks: JSON.stringify([listed.latched, listed.failed, listed.not_checked]),
        }),
      };
    },
  });
  const consoles = createConsoles({
    route: reads.console,
    http: packs('operation'),
    // Not before the list has answered: the reader of an unknown host must hear nothing.
    isKnown: (host) => knownHosts()?.has(host) ?? false,
    clock,
    now,
  });
  const records = createRecords({
    store,
    clock,
    now,
    mayOperate: () => operates,
    hasHost,
    changed: answered,
  });
  /** The hosts of each page that shows one. */
  const pages = new Set<readonly string[]>();
  const isOnPage = (name: string) => [...pages].some((names) => names.includes(name));

  /**
   * The summary of each pack, as the snapshot reads it. Once a 404 has said that a pack is not
   * installed, it stays so while nothing answers in its place: a proxy that hiccups does not make a
   * pack.
   */
  const given: Record<PackId, Part<SummaryV1>> = { ...NO_PARTS.summaries };

  /**
   * `at` is the site's time when a hidden tab or a machine that slept stopped the reads, for the
   * packs that answered until then: their hosts are judged at that time, not at `now`, until the
   * summary answers or is silent. Else they would all be gray on return, for the second the packs
   * take, or until the network of a laptop is back. `question` is the last one asked before the
   * last pause: its answer or its silence says nothing of the time since. `shownMs` is how long the
   * tab has been shown since, in all: a look too short for an answer or a failure must not keep the
   * states for ever.
   */
  const keptStates = new Map<PackId, { at: number; question: number; shownMs: number }>();

  /** Stops these reads, and drops what they gave: it must not come back as fresh. */
  function drop(gone: Poller<unknown>[]) {
    for (const poller of gone) {
      poller.stop();
      poller.forget();
    }
  }

  /** After each answer and each failure of a summary. */
  function summaryRead(pack: PackId) {
    // First: after a sleep it asks the next question.
    const question = questions[pack];
    awake();
    const before = given[pack];
    const part = summaries[pack].part();
    const { data, failure } = part;
    const kept = keptStates.get(pack);
    if (kept) {
      const since = question - kept.question;
      // A failure keeps the data it had, and so does a lone 404: other data is an answer.
      const isAnswer = data !== before.data;
      const isRefusal = failure !== null && (!isSilence(failure.kind) || failure.refusedLogin);
      const isOver = isAnswer ? since > 0 : isSilent(part) && (since > 1 || isRefusal);
      if (isOver) keptStates.delete(pack);
      else if (isAnswer) summaries[pack].refresh();
    }
    if (isAbsent(before) && failure?.kind === 'down' && !failure.refusedLogin) return;
    given[pack] = part;
    if (isAbsent(part)) {
      drop(lists[pack]);
      hostReads.drop(pack);
      if (pack === 'operation') consoles.drop();
      // It goes on: a pack installed later appears by itself.
      summaries[pack].forget();
    } else {
      // The lists of a pack that has just answered. The others run.
      for (const poller of wanted()) poller.start();
      // One failure of the summary is enough: a host may have met two in the same outage.
      if (failure === null && before.failure !== null) hostReads.retry(pack);
      // Its list, read less often, would contradict it until then. It is not read here while it
      // waits for its turn: the pack answers one read at a time, so it leaves after this one.
      if (pack === 'supervision' && before.data && data && hostsChanged(before.data, data)) {
        supervisionHosts.refresh();
      }
      // Its jobs say whether the node was just resumed: until they are read, it shows as down.
      if (pack === 'slurm' && before.data && data && nodesSilent(before.data, data)) {
        slurmJobs.refresh();
      }
    }
    answered();
  }

  /** The memory of what is made here. It holds the very lists that the snapshot gives, not a copy. */
  const keep = createKeep(share);
  /** The memory of `fromWire`: apart, since both name what they keep. */
  const keepInWire = createKeep(share);
  /** The hosts of the federator, with the GPUs Prometheus has for them once it has answered. */
  function inventoryPart(): Part<readonly InventoryHost[]> {
    const part = shown(hosts);
    if (part.data === null) return part;
    const answer = part.data;
    const { data } = gpus.part();
    const list = keep('inventory', [answer, data], () => {
      const hosts = fromFederator(answer, prefixes);
      if (data === null) return hosts;
      const models = fromGpuInventory(data, rules, new Set(hosts.map((h) => h.name)));
      return hosts.map((h) => ({ ...h, gpus: models.get(h.name) ?? [] }));
    });
    return { ...part, data: list };
  }

  const feed = createFeed(FEED_CAPS);
  const arrivals = createArrivals(rules);
  /** The reads whose failure the pages were last told of, or told that nobody knows. */
  const told = new Map<Poller<unknown>, 'known' | 'unsure'>();
  /**
   * A read as the pages see it. A failure of BBUI itself does not count until BBUI answers another
   * read, or is said to be silent: for a few seconds, it would blame the service. What the pages
   * were told before stays.
   */
  function shown<T>(poller: Poller<T>, part = poller.part()): Part<T> {
    const { failure } = part;
    if (failure?.unsure) told.set(poller, 'unsure');
    else if (!holds(failure)) told.delete(poller);
    else if (!poller.isLost() || !bbui.mayBeOut()) told.set(poller, 'known');
    else if (told.get(poller) !== 'known') {
      const early = told.has(poller) ? { unsure: true as const } : { count: 1 };
      return { ...part, failure: { ...failure, ...early } };
    }
    return part;
  }

  function build(): Snapshot {
    const at = now();
    const inventory = inventoryPart();
    const { data: list } = inventory;
    const known = keep('known', [list], () => list && new Map(list.map((h) => [h.name, h])));
    const prometheus = shown(prometheusAlerts);
    const { pending, unreached } = arrivals(prometheus, alerts.part(), known, at);
    const board = shown(store.board);
    const parts = {
      ...NO_PARTS,
      inventory,
      summaries: {
        supervision: shown(summaries.supervision, given.supervision),
        operation: shown(summaries.operation, given.operation),
        slurm: shown(summaries.slurm, given.slurm),
      },
      supervisionHosts: shown(supervisionHosts),
      slurmHosts: shown(slurmHosts),
      packJobs: {
        ...NO_PARTS.packJobs,
        operation: jobsOf(shown(operationJobs)),
        slurm: jobsOf(shown(slurmJobs)),
      },
      alerts: shown(alerts),
      silences: shown(silences),
      pending,
      audit: shown(audit),
      jobs: shown(batchJobs),
      board: stateOf(board),
    };
    // From the answer as it came: `pending` is what the list of alerts shows of it.
    const ruleAlerts = prometheus.data ? fromRuleAlerts(prometheus.data, rules, known) : [];
    const judgedAt = new Map([...keptStates].map(([pack, { at }]) => [pack, at]));
    const read = fromWire(parts, at, REFRESH, rules, config.slurm.timeZone, judgedAt, keepInWire);
    return feed.observe({
      ...read,
      bbui: bbui.outage(),
      ruleAlerts,
      unreached,
      board: board.data ?? NO_BOARD,
    });
  }

  let snapshot = build();
  let published = clock.now();
  const hostNamed = firstByName(() => snapshot.hosts);
  const inventoryOf = firstByName(() => snapshot.inventory);
  /** Whether the list of the cluster's GPUs has answered, and has none for this host. */
  const hasNoGpu = (name: string) => inventoryOf(name)?.gpus?.length === 0;
  const listeners = new Set<() => void>();
  /** Makes a snapshot. One that is `beside` the others does not change when they come. */
  function publish({ beside = false } = {}) {
    if (!beside) {
      changed = false;
      published = clock.now();
    }
    const next = share(snapshot, build());
    // What is read of one host is not in it: its page looks again when the object is another.
    snapshot = next === snapshot ? { ...next } : next;
    tell(listeners);
  }

  // Either way: the browser's clock can be set back.
  const sincePublished = () => Math.abs(clock.now() - published);

  /** Begins a round of the reads `again`, and of those that the round of the moment waits for. */
  function beginRound(again: readonly Poller<unknown>[] = pollers) {
    const before = round;
    const isIn = (one: Poller<unknown>) =>
      !again.includes(one) && (before === null || before.heard.has(one));
    round = { at: clock.now(), heard: new Set(pollers.filter(isIn)) };
  }

  /**
   * Whether a round has just ended: nothing else is on its way for the pages, so there is nothing to
   * wait for. A read that takes longer than a second is as any other: the next tick shows the rest.
   */
  function roundEnds(): boolean {
    if (round === null) return false;
    const { at, heard } = round;
    const isLate = Math.abs(clock.now() - at) >= TICK_MS;
    // The lists of a pack join once its summary has answered. The rules are not in the snapshot.
    const isIn = (poller: Poller<unknown>) => heard.has(poller) || poller === alertRules;
    const isOver = wanted().every(isIn) && hostReads.pagesAreRead() && records.pagesAreRead();
    if (isLate || isOver) round = null;
    return isOver && !isLate;
  }

  function answered() {
    // The first answer after a sleep can come before the tick.
    awake();
    // A pack that has just answered, or that says something else of a host.
    runHostReads();
    changed = true;
    // Too soon after the last one, it is left to the tick.
    const ends = roundEnds();
    const isDue = sincePublished() >= TICK_MS;
    if (listeners.size > 0 && (isDue || ends)) publish({ beside: !isDue });
  }

  /** When the page last ran, on the browser's clock and in the site's time. */
  let lastRun = { at: 0, siteAt: 0 };
  /** Stops the ticks and the watch of the tab; null while nothing runs. */
  let halt: (() => void) | null = null;

  function stop() {
    halt?.();
    halt = null;
    for (const poller of pollers) poller.stop();
    hostReads.stop();
    consoles.stop();
    records.stop();
  }

  /** Whether a pack is installed, and has answered. */
  const isThere = (pack: PackId) => given[pack].data !== null && !isAbsent(given[pack]);

  /** Runs or stops the reads of the hosts watched, as the tab, the role and the packs are now. */
  function runHostReads() {
    if (over.signal.aborted || !operates || hidden.now()) {
      hostReads.stop();
      consoles.stop();
      return;
    }
    hostReads.start();
    if (isThere('operation')) consoles.start();
  }

  /**
   * The lists of the packs that have answered, Slurm's jobs and what the packs did, for a role that
   * may read them.
   */
  function operatorReads(): Poller<unknown>[] {
    if (!operates) return [];
    const ofPacks = PACKS.filter(isThere).flatMap((pack) => lists[pack]);
    return [
      ...ofPacks,
      ...(tools.has('slurmrestd') ? [batchJobs] : []),
      ...(tools.has('loki') ? [audit] : []),
    ];
  }

  /** The reads that someone waits for, as the tab and the role are now. */
  function wanted(): Poller<unknown>[] {
    const shown = !hidden.now();
    return [
      ...(listeners.size > 0 ? always : []),
      ...(listeners.size > 0 && shown ? [...whileShown, ...operatorReads()] : []),
      ...(rulesListeners.size > 0 && shown ? [alertRules] : []),
      // They say which hosts the site has, whether the pack has routes to ask, and when the store
      // has something new of a host, though nobody listens to the snapshot.
      ...(followers.size > 0 && shown
        ? [hosts, summaries.supervision, summaries.operation, store.board]
        : []),
    ];
  }

  function stopUnwanted() {
    const kept = wanted();
    for (const poller of pollers) if (!kept.includes(poller)) poller.stop();
    // The next board begins them again.
    if (!kept.includes(store.board)) records.stop();
  }

  /**
   * Reads what the store keeps of the hosts watched that is not of the last board, or that failed,
   * out of the queue. Not while the board is not read: they would go on without it.
   */
  async function readRecords() {
    const { data } = store.board.part();
    if (data === null || !wanted().includes(store.board)) return;
    await records.boardRead(data.revision, true);
  }

  /** For the packs whose summary was being asked when the page last ran. */
  function keepStates() {
    if (listeners.size === 0) return;
    for (const pack of PACKS) {
      const question = questions[pack];
      const kept = keptStates.get(pack);
      // One kept already keeps its first time, and one known to be silent turns gray with its age.
      if (kept) kept.question = question;
      else if (!isSilent(given[pack])) {
        keptStates.set(pack, { at: lastRun.siteAt, question, shownMs: 0 });
      }
    }
  }

  function runsNow() {
    lastRun = { at: clock.now(), siteAt: now() };
  }

  const sinceRun = () => Math.abs(clock.now() - lastRun.at);
  const hasSlept = () => sinceRun() > ASLEEP_MS;

  /**
   * In a tab shown since the page last ran: the states are kept for the time of one read, no more.
   */
  function countShown() {
    if (hasSlept()) return;
    for (const [pack, one] of keptStates) {
      one.shownMs += sinceRun();
      if (one.shownMs < READ_TIMEOUT_MS) continue;
      keptStates.delete(pack);
      changed = true;
    }
  }

  /** Notes that the page runs, and reads everything after a sleep. */
  function awake() {
    if (!hidden.now()) countShown();
    const slept = hasSlept();
    // Before the time moves on.
    if (slept) keepStates();
    runsNow();
    if (slept) readAll();
  }

  function readAll() {
    beginRound();
    for (const poller of pollers) poller.refresh();
    hostReads.refresh();
    consoles.refresh();
    void readRecords();
  }

  /**
   * BBUI answers again: what failed meanwhile was not of the services, which are all asked anew. So
   * are the questions in flight, which left while it did not answer and can take their whole time.
   */
  function bbuiReturned() {
    session.askAgain();
    // `given` may keep what was before a hiccup.
    const same = PACKS.filter((pack) => given[pack] === summaries[pack].part());
    for (const poller of pollers) poller.doubt();
    for (const pack of same) given[pack] = summaries[pack].part();
    changed = true;
    // Once the answer that tells it has come to its own read.
    clock.after(0, () => {
      if (over.signal.aborted || halt === null) return;
      beginRound();
      for (const poller of pollers) poller.retry();
      hostReads.refresh();
      consoles.refresh();
      void readRecords();
    });
  }
  bbui.onReturn(bbuiReturned);

  function tick() {
    // Here and not when the last listener leaves: React lets go of a source and takes it again at
    // once, and the reads would start twice.
    if (listeners.size + rulesListeners.size + followers.size === 0) {
      stop();
      return;
    }
    stopUnwanted();
    awake();
    if (listeners.size === 0) return;
    const since = sincePublished();
    // The next tick would be too late.
    const due = since > PUBLISH_MS - TICK_MS;
    if (since >= TICK_MS && (changed || due || feed.due(now()))) publish();
  }

  function tabChanged() {
    stopUnwanted();
    runHostReads();
    if (hidden.now()) {
      countShown();
      keepStates();
      return;
    }
    // Everything is read now: the next tick has no sleep to make up for.
    runsNow();
    beginRound();
    for (const poller of wanted()) poller.start();
    for (const poller of always) poller.refresh();
    // The charts are asked now too, up to the time of the snapshot, which can be of a minute ago,
    // or of before a sleep.
    if (listeners.size > 0 && sincePublished() >= TICK_MS) publish();
  }

  /** For a new listener. What already runs goes on. */
  function start() {
    if (over.signal.aborted) return;
    if (halt === null) {
      runsNow();
      beginRound();
      const stopTicks = clock.every(TICK_MS, tick);
      const unwatch = hidden.subscribe(tabChanged);
      halt = () => {
        stopTicks();
        unwatch();
      };
    }
    for (const poller of wanted()) poller.start();
    runHostReads();
  }

  /** For a new watcher; `leave` ends it. */
  function follow(leave: () => void): () => void {
    const follower = {};
    followers.add(follower);
    start();
    return () => {
      followers.delete(follower);
      leave();
    };
  }

  const mayOperate = () => session.get().role !== 'viewer';
  let operates = mayOperate();
  let { user } = session.get();
  let blocked = false;
  /** Aborted when the login is refused, and for as long as it is a viewer's. */
  let operator = new AbortController();
  if (!operates) operator.abort();

  function sessionChanged() {
    if (over.signal.aborted) return;
    if (session.refused()) {
      over.abort(new LoginRefused(LOGIN_REFUSED.title));
      // A viewer's is aborted already, and would not say why.
      if (operator.signal.aborted) operator = new AbortController();
      operator.abort(over.signal.reason);
      stop();
      return;
    }
    // Each read has failed since, and waits for its own time: a source would seem quiet until then.
    if (blocked && session.blocked() === null) readAll();
    blocked = session.blocked() !== null;
    const isOther = session.get().user !== user;
    ({ user } = session.get());
    if (mayOperate() === operates) {
      // The board says who reads it: whose claims are "Mine", and since which visit.
      if (isOther) void store.board.reread();
      return;
    }
    operates = !operates;
    if (operates) {
      operator = new AbortController();
      for (const poller of wanted()) poller.start();
    } else {
      operator.abort();
      drop([...allLists, batchJobs, audit]);
      for (const pack of PACKS) hostReads.drop(pack);
      hostReads.drop('cluster');
      consoles.drop();
    }
    // Either way: an operator has the texts, a viewer none, at the same revision. The read still sends
    // the tag of the last board, which has the role in it: no 304 brings the old texts back.
    records.drop();
    store.board.forget();
    void store.board.reread();
    // Alertmanager's silences too: the relay keeps their comment and their author from a viewer.
    silences.forget();
    void silences.reread();
    awake();
    runHostReads();
    changed = true;
    // At once for a viewer: what the role may not read leaves the screen. For an operator, at the
    // usual time.
    const isDue = sincePublished() >= TICK_MS;
    if (listeners.size > 0 && (isDue || !operates)) publish({ beside: !isDue });
    beginRound([...allLists, batchJobs, audit, store.board, silences]);
  }
  session.subscribe(sessionChanged);
  sessionChanged();

  const ofSupervision = { http: packs('supervision'), clock };
  const askProbeGroups = createProposed({
    ...ofSupervision,
    read: reads.probeGroups,
    from: fromSupervisionGroups,
  });
  const askProbeScripts = createProposed({
    ...ofSupervision,
    read: reads.probeScripts,
    from: fromSupervisionProbes,
  });
  /** One of the two, for an operator. */
  function proposed<T>(what: string, ask: (role: AbortSignal) => Promise<T>): Promise<T> {
    const { signal: role } = operator;
    return asOperator(role, what, async () => {
      const { failure } = given.supervision;
      // The routes of a pack that is not installed are not asked.
      if (failure?.kind === 'absent') throw new ReadError('absent', failure.message);
      // Not the signal of this call: the answer is kept for as long as the role lasts.
      return ask(role);
    });
  }

  /** The hosts, once read: before that, a group or a rack is not one with no host, which has no line. */
  const hostsRead = () => {
    const waiting = waitingForHosts(snapshot.reads);
    if (waiting !== null) throw new ReadError('down', noDataText(waiting));
    return snapshot.hosts;
  };
  const loki = createLoki({
    http,
    gate: sharedGate,
    clock,
    now,
    basePath,
    logs: config.logs,
    hostsOf: {
      group: (name) => hostsOfIn(hostsRead()).group(name),
      rack: (name) => hostsOfIn(hostsRead()).rack(name),
    },
    hidden,
    configured: tools.has('loki'),
    operator: () => operator.signal,
  });

  /**
   * Why a route of a host has given nothing. Supervision is not asked about a host before its
   * summary has answered: a refusal of the summary, or of the login, is one of the host's routes
   * too. The silence of the pack is not told here: a banner says it.
   */
  function whyNothing(own: ReadState): ReadState {
    const { asOf, failure } = snapshot.reads.supervisionSummary;
    if (own.asOf !== null || own.failure !== null || asOf !== null || failure === null) return own;
    const refuses = !isSilence(failure.kind) || failure.refusedLogin;
    return refuses && failure.kind !== 'absent' ? { asOf: null, failure } : own;
  }
  function readHost(name: string, own: OwnParts, record: OwnRecord): HostRead {
    if (snapshot.reads.inventory.asOf === null) return { status: 'loading' };
    const host = hostNamed(name);
    const inventory = inventoryOf(name);
    if (host === undefined || inventory === undefined) return null;
    const { interfaces, supervision, events, reads } = own;
    const { notes, logbook, read } = record;
    // The record has one too, but it is read later than the board.
    const claim = snapshot.board.claimByHost.get(name);
    return {
      status: 'ready',
      host: withLatched(host, own, snapshot.reads),
      inventory: interfaces === null ? inventory : { ...inventory, ...addressesOf(interfaces) },
      supervision,
      events,
      store: { notes, logbook, claim: claim ? { by: claim.by, since: claim.since } : null },
      reads: {
        ...reads,
        supervision: whyNothing(reads.supervision),
        events: whyNothing(reads.events),
        store: read,
      },
    };
  }
  /**
   * What was read of each host asked for in `of`: the same object until the next snapshot, or until
   * a route of the host, or the store about it, answers or fails.
   */
  let details = {
    of: snapshot,
    byName: new Map<string, { own: OwnParts; record: OwnRecord; read: HostRead }>(),
  };

  return {
    can: {
      actions: false,
      silences: false,
      plans,
      routing: false,
      silenceLinks: false,
      testProbe: false,
    },
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    hostDetail(name) {
      if (details.of !== snapshot) details = { of: snapshot, byName: new Map() };
      const own = hostReads.detail(name);
      const record = records.detail(name, isOnPage(name) ? 'page' : 'maintenance');
      let last = details.byName.get(name);
      if (last?.own !== own || last.record !== record) {
        last = { own, record, read: readHost(name, own, record) };
        details.byName.set(name, last);
      }
      return last.read;
    },
    watchHosts(names, depth) {
      const leaves = [hostReads.watch(names, depth), records.watch(names, depth)];
      const isPage = depth === 'page';
      // Its own object: two pages can show the same host.
      const page = [...names];
      if (isPage) pages.add(page);
      const leave = follow(() => {
        for (const end of leaves) end();
        // Now, which may come next, has other records than the page.
        if (pages.delete(page)) changed = true;
      });
      // Its page was drawn with the newest entry alone, which Now had read: not a second more.
      const isPart = (name: string) => records.detail(name, 'maintenance').read.asOf !== null;
      if (isPage && !over.signal.aborted && names.some(isPart)) publish();
      return leave;
    },
    tailConsole: (host, onChange) => follow(consoles.tail(host, onChange)),
    queryLogs: loki.query,
    countLogs: loki.count,
    queryLogUnits: loki.units,
    tailLogs: (q, on) => follow(loki.tail(q, on)),
    ...createQueries({ http, basePath, config, signal: over.signal, gate, hasHost, hasNoGpu }),
    rules: {
      subscribe(listener) {
        rulesListeners.add(listener);
        start();
        return () => rulesListeners.delete(listener);
      },
      get: alertRules.part,
      refresh: alertRules.refresh,
    },
    queryJournal: ({ signal: left, ...q }) =>
      asOperator(operator.signal, STORE_NAME, (signal) => store.journal(q, signal), left),
    queryThread: (names, since, left) =>
      asOperator(operator.signal, STORE_NAME, (signal) => store.thread(names, since, signal), left),
    queryPlanRunner: store.planRunner,
    queryProbeGroups: () => proposed("the groups' probes", askProbeGroups),
    queryProbeScripts: () => proposed('the probe scripts', askProbeScripts),
    testProbe: () => Promise.reject(new Error(READ_ONLY)),
    setTimeZone: store.setTimeZone,
    act: ACT,
    store: {
      ...store.actions,
      // Every open page reports, by itself: the server would refuse a viewer each time.
      async reportFirstSeen(at, keys, ended, heldOnly) {
        if (operates) await store.actions.reportFirstSeen(at, keys, ended, heldOnly);
      },
    },
  };
}
