// The POC's DataSource: the simulated world, driven by the real clock, read through the real
// wire formats and normalizers.
import { startOfDay } from '../data/day';
import { createFeed } from '../data/feed';
import { DEFAULT_ALERT_RULES } from '../data/hostOf';
import { compileLogQuery, placesOf } from '../data/logQuery';
import type {
  AlertRule,
  Board,
  ConsoleRead,
  LogLine,
  ProbeConfig,
  ReadFailure,
  ReadState,
  Snapshot,
} from '../data/model';
import {
  fromAlertsDay,
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiThread,
  fromGpuNow,
  fromGpuRange,
  fromProbeTest,
  fromPromRange,
  fromRules,
  fromServicesDay,
  fromStorageFree,
  fromStorageUsed,
  fromSupervisionConfig,
  fromSupervisionGroups,
  fromSupervisionHost,
  fromSupervisionProbes,
  fromWire,
  type Refresh,
} from '../data/normalize';
import { fromAmAlerts, fromPromAlerts } from '../data/normalize/alerts';
import { appendConsole, NO_CONSOLE, type ConsoleText } from '../data/normalize/console';
import { fromPackJobs } from '../data/normalize/jobs';
import { partsOf, type Part } from '../data/normalize/parts';
import { ReadError } from '../data/readError';
import { runAction, runEnvOf } from '../data/runAction';
import { unsignedSilence } from '../data/silences';
import type { DataSource, Identity } from '../data/source';
import { countFailed, joinPoints, readTrial } from '../data/trial';
import type { OperationConsole, PromAlertsResponse } from '../data/wire';
import { readsText } from '../store/roles';
import { expireSilence, silence } from './alerts';
import { serialize } from './serialize';
import { amAlerts, promAlerts } from './serialize/alerts';
import { consoleWire } from './serialize/console';
import { gpuNow, gpuRangeMatrix } from './serialize/gpus';
import { packJobs } from './serialize/jobs';
import { alertsDayMatrix, rangeMatrix, servicesDayMatrix } from './serialize/metrics';
import { storageFreeVector, storageUsedMatrix } from './serialize/storage';
import {
  supervisionConfig,
  supervisionGroups,
  supervisionHost,
  supervisionProbes,
} from './serialize/supervision';
import { power } from './operation';
import { SAMPLE_MS } from './metrics';
import { startProbeTest } from './probeTest';
import { DemoQueryError, demoPast, demoVector } from './promEval';
import { countLines, queryLines, tailLines, unitsOf } from './query';
import { coveredSelectors, rulesAnswer } from './rules';
import { createDirector, type Director } from './director';
import { catchUp, pumpDelay, TICK_MS } from './drive';
import { endScenarioPlan, SCENARIOS, startScenarioPlan } from './scenarios';
import { drain, resume } from './slurm-actions';
import { simStore } from './store';
import { ack, maintStart, maintStop, probe } from './supervision';
import { advance, createWorld, DEFAULT_SEED, type SimLog, type World } from './world';

// The board's windows (Back today, since the last visit) slide with the clock: with no write, it is
// read again once a minute.
const BOARD_EVERY_MS = 60_000;
// The alert rules are read once a minute, as on a live site.
const RULES_EVERY_MS = 60_000;
// The tools are read at every tick.
const REFRESH: Refresh = {
  alertmanager: TICK_MS / 1000,
  prometheus: TICK_MS / 1000,
  loki: TICK_MS / 1000,
};
const PROMETHEUS_DOWN = 'Prometheus does not answer';
const GROUPS_FOR_OPERATORS = 'The groups hold the on-fail commands: operators only.';
const SCRIPTS_FOR_OPERATORS = 'The probe scripts are for operators only.';
const TESTS_FOR_OPERATORS = 'The test of a probe is for operators only.';

/** The simulator: a DataSource, and the Director that scripts its world (the DataSource has none). */
type SimulatorSource = DataSource & { director: Director };

/**
 * The simulator as a DataSource. It ticks once a second while someone listens, and stops, timers
 * included, when the last listener leaves. `first` is for tests that need to prepare a world; the
 * Director's reset replaces it by a new one from the same seed.
 */
export function createSimulatorSource(first: World = createWorld(Date.now())): SimulatorSource {
  let world = first;
  // Who is logged in, as the Director's setIdentity says: the world is replaced by a reset, this is
  // not. The demo's user until the Shell says who.
  let identity: Identity = { user: 'jdoe', role: 'operator' };
  // The zone of the Times preference, as setTimeZone says: undefined is the browser's own.
  let timeZone: string | undefined;
  const listeners = new Set<() => void>();
  // The alert events and the notifications are made from what a client reads, not by the world.
  let feed = createFeed(world.caps);
  // The board as a client keeps it behind the store's ETag (wire.ts, BbuiBoard): the revision,
  // today, the user, the role and the minute. Read again when one of them moves, the same object
  // until then.
  let kept: { world: World; key: string; board: Board } | null = null;
  function boardFor(w: World): Board {
    const today = startOfDay(w.now, timeZone);
    const { user, role } = identity;
    const key = `${w.bbui.revision}-${today}-${user}-${role}-${Math.floor(w.now / BOARD_EVERY_MS)}`;
    if (kept === null || kept.world !== w || kept.key !== key) {
      kept = { world: w, key, board: fromBbuiBoard(simStore(w, identity).board(today)) };
    }
    return kept.board;
  }
  // What the pages keep of a Prometheus that is stopped: its last answer and its failure, the same
  // object until it answers again. The other reads, and the alerts of the feed, follow the world.
  // A new world starts with a Prometheus that answers, which `changed` or `runTo` sees before it stops.
  let silent: { pending: PromAlertsResponse; failure: ReadFailure } | null = null;
  function silentOf(w: World) {
    const since = w.prometheusDownAt;
    if (since === null) return (silent = null);
    if (silent === null) {
      const failure: ReadFailure = {
        kind: 'down',
        message: PROMETHEUS_DOWN,
        since,
        count: 2,
        refusedLogin: false,
      };
      silent = { pending: promAlerts(w), failure };
    }
    // One that fires meanwhile comes from Alertmanager: it is not pending any more, now or later.
    const idOf = (labels: Record<string, string>) => JSON.stringify(labels);
    const firing = new Set(amAlerts(w, w.now).map((a) => idOf(a.labels)));
    const { status, data } = silent.pending;
    const alerts = data.alerts.filter((a) => a.state !== 'pending' || !firing.has(idOf(a.labels)));
    if (alerts.length < data.alerts.length) silent.pending = { status, data: { ...data, alerts } };
    return silent;
  }
  // What the feed judges the services by, with a stopped Prometheus asked in vain at every tick.
  function siteOf(
    { sources, reads, bbui }: Pick<Snapshot, 'sources' | 'reads' | 'bbui'>,
    now: number
  ): Pick<Snapshot, 'sources' | 'reads' | 'bbui'> {
    if (silent === null) return { sources, reads, bbui };
    const { failure } = silent;
    const count = failure.count + Math.floor((now - failure.since) / TICK_MS);
    const pending: ReadState = { asOf: failure.since, failure: { ...failure, count } };
    return { sources, reads: { ...reads, pending }, bbui };
  }
  function snapshotOf(w: World): Snapshot {
    const wire = serialize(w, w.now);
    // As the relay of a live site gives them.
    if (!readsText(identity.role)) wire.silences = wire.silences.map(unsignedSilence);
    const parts = partsOf(wire, w.site.inventory, w.now);
    const last = silentOf(w);
    const answered = { ...fromWire(parts, w.now, REFRESH), board: boardFor(w) };
    const seen = feed.observe(answered, siteOf(answered, w.now));
    if (last === null) return seen;
    const { pending: data, failure } = last;
    const pending = { data, at: failure.since, failure };
    const { sources, reads, alerts, ruleAlerts } = fromWire({ ...parts, pending }, w.now, REFRESH);
    return { ...seen, sources, reads, alerts, ruleAlerts };
  }
  // The last snapshot built. Building one goes through every host and every wire format, so a tick
  // that nobody reads builds none: publish says that the last one is stale, and the next read makes
  // the new one.
  let built = snapshotOf(world);
  let isStale = false;
  function current(): Snapshot {
    if (isStale) {
      built = snapshotOf(world);
      // After it: when the build fails, the next read tries again rather than give the old one.
      isStale = false;
    }
    return built;
  }
  // The world has changed. `tell` lets the listeners read it: when none does, the feed still notes
  // what this moment had, since its events and notifications come from the changes it sees.
  // A listener reads, or asks its questions: one that acted before anybody read would hide this
  // moment from the feed.
  function changed(tell?: () => void) {
    // What a stopped Prometheus said last is taken now, before its alerts change.
    silentOf(world);
    isStale = true;
    tell?.();
    if (isStale) noteUnread();
  }
  function noteUnread() {
    const read: ReadState = { asOf: world.now, failure: null };
    const { byName } = world.site;
    // The packs answer as they did in the last snapshot: the demo stops Prometheus alone.
    const { sources, reads: last, bbui } = built;
    const reads = { ...last, alerts: read, operationJobs: read, slurmJobs: read, pending: read };
    const site = siteOf({ sources, reads, bbui }, world.now);
    feed.note(
      {
        now: world.now,
        sources,
        reads,
        bbui,
        alerts: [
          // The rules and the hosts of `fromWire`: a moment nobody reads has the hosts of one read.
          ...fromAmAlerts(amAlerts(world, world.now), DEFAULT_ALERT_RULES, byName),
          ...fromPromAlerts(promAlerts(world), DEFAULT_ALERT_RULES, byName),
        ],
        actions: fromPackJobs(packJobs(world, true)),
      },
      site
    );
  }
  // The rules never change here: only the time of their answer does.
  const alertRules = fromRules(rulesAnswer());
  type RulesPart = Part<AlertRule[]> & { at: number };
  const rulesReadAt = (at: number): RulesPart => ({ data: alertRules, at, failure: null });
  let rulesPart = rulesReadAt(current().now);
  function readRules(isDue: boolean) {
    const failure = silentOf(world)?.failure ?? null;
    if (failure === null) {
      if (isDue || rulesPart.failure !== null) rulesPart = rulesReadAt(current().now);
    } else if (rulesPart.failure !== failure) {
      // A replay stops it at another time: the last answer is never after the stop.
      rulesPart = { ...rulesReadAt(Math.min(rulesPart.at, failure.since)), failure };
    }
  }
  // The probe configuration of each host asked for. It never changes in a world, and reading it
  // scans every host for each of its groups: a Reset cluster empties it.
  const configs = new Map<string, ProbeConfig>();
  function configOf(name: string): ProbeConfig {
    let config = configs.get(name);
    if (config === undefined) {
      config = fromSupervisionConfig(supervisionConfig(world, name));
      configs.set(name, config);
    }
    return config;
  }
  let interval: ReturnType<typeof setInterval> | undefined;
  let pump: ReturnType<typeof setTimeout> | undefined;
  // World time of the last tick: ticks are exactly TICK_MS apart in world time, whenever the real
  // timers fire.
  let lastTick = world.now;
  // The Director replays the run: the steps write to a world the screens must not see yet.
  let replaying = false;

  // The Loki tails follow the buffer by arrival, not by time: lines are not in time order (a
  // scenario dates a line at the world clock, the tick generator back over the last second).
  // `last` is the newest line the tail has been through, undefined for an empty buffer.
  const tails = new Set<{
    query: Parameters<DataSource['tailLogs']>[0];
    matches: (l: LogLine) => boolean;
    onLines: Parameters<DataSource['tailLogs']>[1]['onLines'];
    last: SimLog | undefined;
  }>();
  // The lines that came after `last`: all of the buffer when `last` was evicted from it.
  const arrivedAfter = (last: SimLog | undefined) =>
    world.logs.slice(world.logs.lastIndexOf(last as SimLog) + 1);
  const placeOf = () => placesOf(world.site.inventory);

  // The consoles followed, each read on from its last answer, as a client of the pack does. A new
  // world has another log: the answer then starts it again.
  type ConsoleTail = {
    host: string;
    onChange: (read: ConsoleRead) => void;
    last: OperationConsole | undefined;
    text: ConsoleText;
  };
  const consoles = new Set<ConsoleTail>();
  /** What ends each test of a probe under way before its result. */
  const tests = new Set<(why: unknown) => void>();
  function readOn(tail: ConsoleTail) {
    const followed = world.byName.get(tail.host);
    // Gone when the cluster has changed size: its console starts again if it comes back.
    if (followed === undefined) return;
    const answer = consoleWire(followed, tail.last);
    tail.last = answer;
    tail.text = appendConsole(tail.text, answer);
    tail.onChange({ lines: tail.text.lines, asOf: world.now, failure: null });
  }

  function publish() {
    if (replaying) return changed();
    changed(() => {
      for (const listener of listeners) listener();
    });
    for (const tail of tails) {
      const fresh = arrivedAfter(tail.last);
      if (fresh.length === 0) continue;
      tail.last = fresh.at(-1);
      const lines = tailLines(fresh, tail.matches);
      if (lines.length > 0) tail.onLines(lines, false);
    }
    for (const tail of consoles) readOn(tail);
    arm();
  }

  // A new world from the same seed, whose run started at `at`: of the same size unless told.
  function renew(at: number, size = world.site.size) {
    world = createWorld(at, DEFAULT_SEED, size);
    feed = createFeed(world.caps);
    configs.clear();
    lastTick = world.now;
    // The probes under way were to end on the clock of the world that is gone.
    for (const end of tests) end(new Error('The cluster was made again before the end.'));
  }

  // The tails go on from here: the lines before were not sent as they came.
  function skipTails() {
    for (const tail of tails) tail.last = world.logs.at(-1);
  }

  // Runs the world to `to` with nobody watching. The feed still reads each tick, as it does live:
  // the events and the notifications of a replay are those of the run. A timer due when the last
  // step ran waits, as it did then.
  function runTo(to: number) {
    // What a stopped Prometheus said last is taken before the alerts change.
    silentOf(world);
    while (lastTick + TICK_MS <= to) {
      lastTick = catchUp(world, lastTick, lastTick + TICK_MS);
      changed();
    }
    if (world.now < to) advance(world, to);
    changed();
  }

  // Work scheduled between two ticks (a drain step every 160 ms…) runs when it is due.
  function arm() {
    clearTimeout(pump);
    pump = undefined;
    const delay = pumpDelay(world, Date.now());
    if (interval === undefined || delay === null) return;
    pump = setTimeout(() => {
      pump = undefined;
      const now = Date.now();
      lastTick = catchUp(world, lastTick, now);
      advance(world, now);
      publish();
    }, delay);
  }

  function done(jobId: string): string {
    publish();
    return jobId;
  }

  // A Slurm request for a node a job holds is refused, but the pack writes its AUDIT line: the
  // snapshot shows it. A request refused before that changes nothing and publishes nothing.
  function refusable(run: () => string): string {
    const last = world.journal[0];
    try {
      return done(run());
    } catch (e) {
      if (world.journal[0] !== last) publish();
      throw e;
    }
  }

  function start() {
    interval = setInterval(() => {
      lastTick = catchUp(world, lastTick, Date.now());
      publish();
    }, TICK_MS);
    arm();
  }

  function stop() {
    clearInterval(interval);
    clearTimeout(pump);
    interval = undefined;
    pump = undefined;
  }

  function stopIfIdle() {
    if (listeners.size + tails.size + consoles.size + tests.size === 0) stop();
  }

  const act: DataSource['act'] = {
    ack: (hosts, reason, user) => done(ack(world, hosts, reason, user).id),
    maintStart: (hosts, reason, user) => done(maintStart(world, hosts, reason, user).id),
    maintStop: (hosts, reason, user) => done(maintStop(world, hosts, reason, user).id),
    probe: (hosts, user) => done(probe(world, hosts, user).id),
    drain: (hosts, reason, user) => refusable(() => drain(world, hosts, reason, user).id),
    resume: (hosts, user) => refusable(() => resume(world, hosts, user).id),
    power: (hosts, action, user) => refusable(() => power(world, hosts, action, user).id),
    silence: (s, user) => done(silence(world, s, user)),
    expireSilence: (id) => {
      expireSilence(world, id);
      publish();
    },
  };

  // The store of the world of the moment, as `user` writes to it. The page's gates say who may write,
  // not the store: the Director writes as named users whatever role the page shows, and a batch whose
  // user lost their role still notes what was not sent. A Reset cluster replaces the world, so none
  // is kept.
  const as = (user: string) => simStore(world, { user, role: 'operator' });

  // Each does its work in the call, and publishes: `async` turns what it gives, or throws, into a
  // promise.
  const store: DataSource['store'] = {
    addNote: async (hosts, text, user) => done(as(user).addNote(hosts, text)),
    async claim(hosts, user, takeOver) {
      const taken = as(user).claim(hosts, takeOver);
      // Nothing taken wrote nothing.
      if (taken.length > 0) publish();
      return taken;
    },
    async release(hosts, user) {
      as(user).release(hosts);
      publish();
    },
    async markRead(user) {
      const at = as(user).markRead();
      publish();
      return at;
    },
    async reportFirstSeen(at, keys, ended, heldOnly) {
      // A viewer's report changes nothing here; the store would refuse it.
      if (identity.role === 'viewer') return;
      const revision = world.bbui.revision;
      simStore(world, identity).reportFirstSeen(at, keys, ended, heldOnly);
      // A key kept as it was changes nothing the board shows.
      if (world.bbui.revision !== revision) publish();
    },
    recordAction: async (record, user) => done(as(user).recordAction(record)),
    plan: async (input, user) => done(as(user).plan(input)),
    async cancelPlan(id, reason, user) {
      as(user).cancelPlan(id, reason);
      publish();
    },
    async endPlan(id, reason, user) {
      as(user).endPlan(id, reason);
      publish();
    },
    async startPlan(id, user) {
      as(user).startPlan(id);
      publish();
    },
    addLogbookEntry: async (host, entry, user) => done(as(user).addLogbookEntry(host, entry)),
    // With the role the page shows, unlike the others: only an admin removes a text.
    async removeText(id, reason, user) {
      simStore(world, { user, role: identity.role }).removeText(id, reason);
      publish();
    },
    // The board shows no link: nothing to publish.
    linkSilence: async (silenceId, hosts) => as(identity.user).linkSilence(silenceId, hosts),
  };

  // The Director is built before the source object, so `run` reads it once it exists.
  const director = createDirector({
    scenarios: SCENARIOS,
    world: () => world,
    // Only the id: the Director's hosts and texts are fixed, so the journal never refuses its write.
    run: (request, user) => runAction(runEnvOf(source), request, user).id,
    // The store of the world, at once and with nothing published: the Director publishes after each
    // step.
    store: {
      claim: (hosts, user, takeOver) => as(user).claim(hosts, takeOver),
      addLogbookEntry: (host, entry, user) => as(user).addLogbookEntry(host, entry),
      plan: (input, user) => as(user).plan(input),
      planStarts: () => startScenarioPlan(world),
      planEnds: () => endScenarioPlan(world),
    },
    publish,
    rebuild() {
      renew(Date.now());
      skipTails();
    },
    resize(size) {
      renew(Date.now(), size);
      // The groups and the racks they ask for have other hosts.
      for (const tail of tails) tail.matches = compileLogQuery(tail.query, placeOf());
      skipTails();
      // The host of that name is another one: its console starts again.
      for (const tail of consoles) tail.last = undefined;
    },
    replay(ms, play) {
      renew(Date.now() - ms);
      const start = world.now;
      replaying = true;
      try {
        runTo(start);
        play((at) => runTo(start + at));
        runTo(start + ms);
      } finally {
        replaying = false;
      }
      skipTails();
    },
    identify(who) {
      if (who.user === identity.user && who.role === identity.role) return;
      identity = who;
      publish();
    },
  });

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (interval === undefined) start();
    return () => {
      listeners.delete(listener);
      stopIfIdle();
    };
  }

  // A question of a page to Prometheus. What `answer` throws rejects, as an error of Prometheus would.
  const askPrometheus = <T>(answer: () => T | Promise<T>): Promise<T> =>
    new Promise((resolve) => {
      if (world.prometheusDownAt !== null) throw new ReadError('down', PROMETHEUS_DOWN);
      resolve(answer());
    });
  // The same for a query that a reader typed: Prometheus says what is wrong with it.
  const askTyped = <T>(answer: () => T | Promise<T>): Promise<T> =>
    askPrometheus(answer).catch((error: unknown) => {
      throw error instanceof DemoQueryError ? new ReadError('rejected', error.message) : error;
    });
  const hostsNamed = (names: readonly string[]) =>
    names.flatMap((name) => world.byName.get(name) ?? []);
  /** Runs `work` a slice at a time, and lets the page draw and answer between two of them. */
  async function inSlices<T>(work: Generator<void, T>, signal?: AbortSignal): Promise<T> {
    for (;;) {
      signal?.throwIfAborted();
      const step = work.next();
      if (step.done) return step.value;
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  const source: SimulatorSource = {
    director,
    can: {
      actions: true,
      silences: true,
      plans: true,
      routing: true,
      silenceLinks: true,
      testProbe: true,
    },
    subscribe,
    getSnapshot: current,
    hostDetail(name) {
      const inventory = world.site.byName.get(name);
      const host = current().hosts.find((h) => h.name === name);
      if (inventory === undefined || host === undefined) return null;
      const read: ReadState = { asOf: world.now, failure: null };
      return {
        status: 'ready',
        host,
        inventory,
        supervision: fromSupervisionHost(supervisionHost(world, name, true), configOf(name)),
        events: current().events.filter((e) => e.host === name),
        store: fromBbuiHost(simStore(world, identity).host(name)),
        reads: { supervision: read, events: read, config: read, inventory: read, store: read },
      };
    },
    // Every host is read at every tick.
    watchHosts: () => () => {},
    queryLogs: (q) => Promise.resolve(queryLines(world.logs, q, placeOf(), world.now)),
    countLogs: (q) => Promise.resolve(countLines(world.logs, q, placeOf(), world.now)),
    queryLogUnits: () => Promise.resolve(unitsOf(world.logs)),
    tailLogs(q, { onLines }) {
      const tail = {
        query: q,
        matches: compileLogQuery(q, placeOf()),
        onLines,
        last: world.logs.at(-1),
      };
      tails.add(tail);
      if (interval === undefined) start();
      return () => {
        tails.delete(tail);
        stopIfIdle();
      };
    },
    tailConsole(host, onChange) {
      if (!world.site.byName.has(host)) return () => {};
      const tail: ConsoleTail = { host, onChange, last: undefined, text: NO_CONSOLE };
      consoles.add(tail);
      if (interval === undefined) start();
      readOn(tail);
      return () => {
        consoles.delete(tail);
        stopIfIdle();
      };
    },
    refreshMs: () => SAMPLE_MS,
    // Both reject for an unknown host, as queryRange does.
    queryGpuRange: (q) => askPrometheus(() => fromGpuRange(gpuRangeMatrix(world, q))),
    queryGpus: (q) => askPrometheus(() => fromGpuNow(gpuNow(world, q))),
    // An unknown host rejects, as Prometheus would answer an error, rather than throwing here.
    queryRange: (q) => askPrometheus(() => fromPromRange(rangeMatrix(world, q))[0]),
    rules: {
      // Told with the snapshot, as a listener of its own: the same one can listen to both.
      subscribe: (listener) => subscribe(() => listener()),
      get() {
        readRules(current().now - rulesPart.at >= RULES_EVERY_MS);
        return rulesPart;
      },
      refresh() {
        readRules(true);
        publish();
      },
    },
    queryCovered: (q) => askPrometheus(() => coveredSelectors(world, q)),
    queryAlertsDay: ({ end }) =>
      askPrometheus(() => fromAlertsDay(alertsDayMatrix(world, end), end)),
    queryServicesDay: ({ jobs, end }) =>
      askPrometheus(() => fromServicesDay(servicesDayMatrix(world, jobs, end), end)),
    queryStorageUsed: ({ end }) =>
      askPrometheus(() => fromStorageUsed(storageUsedMatrix(world, end), end)),
    queryStorageFree: ({ end }) =>
      askPrometheus(() => fromStorageFree(storageFreeVector(world, end))),
    queryTrial: ({ query, hosts, end }) =>
      askTyped(() => {
        const answer = demoVector(world, query, end, hostsNamed(hosts));
        return readTrial(answer, hosts, world.byName, DEFAULT_ALERT_RULES);
      }),
    queryTrialPast: ({ hosts, label, end, signal, ...q }) =>
      askTyped(async () => {
        const past = demoPast(world, q, end, hostsNamed(hosts));
        const { points, failed } = await inSlices(past, signal);
        return {
          points: joinPoints([points], q.side),
          failed: countFailed(failed, hosts, label),
        };
      }),
    // The store answers a viewer 403: the journal holds free text. Its refusal rejects.
    queryJournal: (q) =>
      new Promise((resolve) => resolve(fromBbuiJournal(simStore(world, identity).journal(q)))),
    // The thread reads the journal's text: a viewer is refused the same way.
    queryThread: (hosts, since) =>
      new Promise((resolve) =>
        resolve(fromBbuiThread(simStore(world, identity).thread(hosts, since)))
      ),
    // The world runs its plans itself.
    queryPlanRunner: () => Promise.resolve({ running: true, fault: null }),
    // The pack's route needs the operator level.
    queryProbeGroups: () =>
      new Promise((resolve) => {
        if (identity.role === 'viewer') throw new Error(GROUPS_FOR_OPERATORS);
        resolve(fromSupervisionGroups(supervisionGroups(world)));
      }),
    queryProbeScripts: () =>
      new Promise((resolve) => {
        if (identity.role === 'viewer') throw new Error(SCRIPTS_FOR_OPERATORS);
        resolve(fromSupervisionProbes(supervisionProbes()));
      }),
    testProbe: ({ host, probe, args, signal }) =>
      new Promise((resolve, reject) => {
        if (identity.role === 'viewer') throw new Error(TESTS_FOR_OPERATORS);
        signal?.throwIfAborted();
        const over = () => {
          tests.delete(end);
          signal?.removeEventListener('abort', leave);
          stopIfIdle();
        };
        const end = (why: unknown) => {
          reject(why as Error);
          over();
        };
        const leave = () => end(signal?.reason);
        startProbeTest(world, host, { probe, args }, (result) => {
          resolve(fromProbeTest(result));
          over();
        });
        tests.add(end);
        signal?.addEventListener('abort', leave);
        if (interval === undefined) start();
        else arm();
      }),
    setTimeZone(zone) {
      if (zone === timeZone) return;
      timeZone = zone;
      publish();
    },
    // An action changes the world at once: the snapshot follows without waiting for the tick.
    act,
    store,
  };
  return source;
}
