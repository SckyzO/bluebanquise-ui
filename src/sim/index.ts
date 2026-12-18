// The POC's DataSource: the simulated world, driven by the real clock, read through the real
// wire formats and normalizers.
import { startOfDay } from '../data/day';
import { createFeed } from '../data/feed';
import { compileLogQuery } from '../data/logQuery';
import type { Board, LogLine, Snapshot } from '../data/model';
import {
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiThread,
  fromPromRange,
  fromSupervisionHost,
  fromWire,
} from '../data/normalize';
import { runAction, runEnvOf } from '../data/runAction';
import type { DataSource, Identity } from '../data/source';
import { expireSilence, silence } from './alerts';
import {
  addLogbookEntry,
  addNote,
  claimHosts,
  linkSilence,
  markRead,
  recordAction,
  releaseHosts,
  reportFirstSeen,
} from './bbui';
import { INVENTORY } from './inventory';
import { serialize } from './serialize';
import { bbuiHost, boardOf, journalPage, threadOf } from './serialize/bbui';
import { rangeMatrix } from './serialize/metrics';
import { supervisionHost } from './serialize/supervision';
import { consoleOf, power } from './operation';
import { cancelPlan, createPlan, endPlan } from './planner';
import { queryLines, tailLines } from './query';
import { createDirector, type Director } from './director';
import { drain, resume } from './slurm-actions';
import { STEPS } from './steps';
import { ack, maintStart, maintStop, probe } from './supervision';
import { advance, createWorld, nextDue, tick, type SimLog, type World } from './world';

const TICK_MS = 1000;
// The board's windows (Back today, since the last visit) slide with the clock: with no write, it is
// read again once a minute.
const BOARD_EVERY_MS = 60_000;
// Ticks replayed at most after a sleep: a background tab runs its timers about once a minute, so a
// minute is replayed tick by tick. A longer gap (no listener, a laptop asleep) jumps the clock.
const MAX_CATCH_UP = 60;
const BY_NAME = new Map(INVENTORY.map((h) => [h.name, h]));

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
  // The alert events and the notifications are made from the snapshots, not by the world.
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
      kept = { world: w, key, board: fromBbuiBoard(boardOf(w, identity, today)) };
    }
    return kept.board;
  }
  const snapshotOf = (w: World): Snapshot =>
    feed.observe({
      ...fromWire(serialize(w, w.now), INVENTORY, w.now, TICK_MS / 1000),
      board: boardFor(w),
    });
  let snapshot = snapshotOf(world);
  let interval: ReturnType<typeof setInterval> | undefined;
  let pump: ReturnType<typeof setTimeout> | undefined;
  // World time of the last tick: ticks are exactly TICK_MS apart in world time, whenever the real
  // timers fire.
  let lastTick = world.now;

  // Runs every tick due by `now`, at most MAX_CATCH_UP of them. Past that, the clock jumps to
  // `now`: the timers scheduled in the gap still run, in order, but the ticks of the gap do not,
  // and the next tick comes TICK_MS after `now`.
  function catchUp(now: number) {
    for (let n = 0; lastTick + TICK_MS <= now; n++) {
      if (n === MAX_CATCH_UP) {
        advance(world, now);
        lastTick = now;
        return;
      }
      lastTick += TICK_MS;
      tick(world, lastTick, STEPS);
    }
  }

  // The Loki tails follow the buffer by arrival, not by time: lines are not in time order (a
  // scenario dates a line at the world clock, the tick generator back over the last second).
  // `last` is the newest line the tail has been through, undefined for an empty buffer.
  const tails = new Set<{
    matches: (l: LogLine) => boolean;
    onLines: (lines: LogLine[]) => void;
    last: SimLog | undefined;
  }>();
  // The lines that came after `last`: all of the buffer when `last` was evicted from it.
  const arrivedAfter = (last: SimLog | undefined) =>
    world.logs.slice(world.logs.lastIndexOf(last as SimLog) + 1);
  const groupOf = () => new Map(snapshot.hosts.map((h) => [h.name, h.group]));

  function publish() {
    snapshot = snapshotOf(world);
    for (const listener of listeners) listener();
    for (const tail of tails) {
      const fresh = arrivedAfter(tail.last);
      if (fresh.length === 0) continue;
      tail.last = fresh.at(-1);
      const lines = tailLines(fresh, tail.matches);
      if (lines.length > 0) tail.onLines(lines);
    }
    arm();
  }

  // Work scheduled between two ticks (a drain step every 160 ms…) runs when it is due.
  function arm() {
    clearTimeout(pump);
    pump = undefined;
    const due = nextDue(world);
    if (interval === undefined || due === null) return;
    pump = setTimeout(
      () => {
        pump = undefined;
        const now = Date.now();
        catchUp(now);
        advance(world, now);
        publish();
      },
      Math.max(0, due - Date.now())
    );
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
      catchUp(Date.now());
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

  const store: DataSource['store'] = {
    addNote: (hosts, text, user) => done(addNote(world, hosts, text, user).id),
    claim(hosts, user, takeOver) {
      const taken = claimHosts(world, hosts, user, takeOver);
      // Nothing taken wrote nothing.
      if (taken.length > 0) publish();
      return taken;
    },
    release(hosts, user) {
      releaseHosts(world, hosts, user);
      publish();
    },
    markRead(user) {
      const at = markRead(world, user);
      publish();
      return at;
    },
    reportFirstSeen(at, keys) {
      // The store answers a viewer 403, as for the journal: the keys carry Slurm reasons.
      if (identity.role === 'viewer') return;
      const revision = world.bbui.revision;
      reportFirstSeen(world, at, keys);
      // A key kept as it was changes nothing the board shows.
      if (world.bbui.revision !== revision) publish();
    },
    recordAction: (record, user) => done(recordAction(world, record, user).id),
    plan: (input, user) => done(createPlan(world, input, user).id),
    cancelPlan(id, reason, user) {
      cancelPlan(world, id, reason, user);
      publish();
    },
    endPlan(id, reason, user) {
      endPlan(world, id, reason, user);
      publish();
    },
    addLogbookEntry: (host, entry, user) => done(addLogbookEntry(world, host, entry, user).id),
    // The board shows no link: nothing to publish.
    linkSilence: (silenceId, hosts) => linkSilence(world, silenceId, hosts),
  };

  // The Director is built before the source object, so `run` reads it once it exists.
  const director = createDirector({
    world: () => world,
    // Only the id: the Director's hosts and texts are fixed, so the journal never refuses its write.
    run: (request, user) => runAction(runEnvOf(source), request, user).id,
    store,
    publish,
    rebuild() {
      world = createWorld(Date.now());
      feed = createFeed(world.caps);
      lastTick = world.now;
      for (const tail of tails) tail.last = world.logs.at(-1);
    },
    identify(who) {
      if (who.user === identity.user && who.role === identity.role) return;
      identity = who;
      publish();
    },
  });

  const source: SimulatorSource = {
    director,
    subscribe(listener) {
      listeners.add(listener);
      if (interval === undefined) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size + tails.size === 0) stop();
      };
    },
    getSnapshot: () => snapshot,
    hostDetail(name) {
      const inventory = BY_NAME.get(name);
      const host = snapshot.hosts.find((h) => h.name === name);
      return inventory === undefined || host === undefined
        ? null
        : {
            host,
            inventory,
            supervision: fromSupervisionHost(supervisionHost(world, name), inventory.probes),
            console: consoleOf(world, name),
            store: fromBbuiHost(bbuiHost(world, name)),
          };
    },
    queryLogs: (q) => Promise.resolve(queryLines(world.logs, q, groupOf(), world.now)),
    tailLogs(q, onLines) {
      const tail = {
        matches: compileLogQuery(q, groupOf()),
        onLines,
        last: world.logs.at(-1),
      };
      tails.add(tail);
      if (interval === undefined) start();
      return () => {
        tails.delete(tail);
        if (listeners.size + tails.size === 0) stop();
      };
    },
    // An unknown host rejects, as Prometheus would answer an error, rather than throwing here.
    queryRange: (q) => new Promise((resolve) => resolve(fromPromRange(rangeMatrix(world, q))[0])),
    // The store answers a viewer 403: the journal holds free text.
    queryJournal: (q) =>
      identity.role === 'viewer'
        ? Promise.reject(new Error('The journal holds notes and reasons: operators only.'))
        : Promise.resolve(fromBbuiJournal(journalPage(world.bbui.entries, q))),
    // The thread reads the journal's text: a viewer is refused the same way.
    queryThread: (hosts, since) =>
      identity.role === 'viewer'
        ? Promise.reject(new Error('The thread holds notes and reasons: operators only.'))
        : Promise.resolve(fromBbuiThread(threadOf(world.bbui.entries, hosts, since))),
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
