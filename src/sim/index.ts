// The POC's DataSource: the simulated world, driven by the real clock, read through the real
// wire formats and normalizers.
import { createFeed } from '../data/feed';
import { compileLogQuery } from '../data/logQuery';
import type { LogLine, Snapshot } from '../data/model';
import {
  fromBbuiHost,
  fromBbuiJournal,
  fromPromRange,
  fromSupervisionHost,
  fromWire,
} from '../data/normalize';
import { runAction, runEnvOf } from '../data/runAction';
import type { DataSource, Identity } from '../data/source';
import { expireSilence, silence } from './alerts';
import { addLogbookEntry, addNote, claim, recordAction, release } from './bbui';
import { INVENTORY } from './inventory';
import { serialize } from './serialize';
import { bbuiHost, journalPage } from './serialize/bbui';
import { rangeMatrix } from './serialize/metrics';
import { supervisionHost } from './serialize/supervision';
import { consoleOf, power } from './operation';
import { queryLines, tailLines } from './query';
import { createDirector, type Director } from './director';
import { drain, resume } from './slurm-actions';
import { STEPS } from './steps';
import { ack, maintStart, maintStop, probe } from './supervision';
import { advance, createWorld, nextDue, tick, type SimLog, type World } from './world';

const TICK_MS = 1000;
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
  // Who is logged in, as the Director's setIdentity says: the world is replaced by a reset, this is not.
  let identity: Identity = { role: 'operator' };
  const listeners = new Set<() => void>();
  // The alert events and the notifications are made from the snapshots, not by the world.
  let feed = createFeed(world.caps);
  const snapshotOf = (w: World): Snapshot =>
    feed.observe(fromWire(serialize(w, w.now), INVENTORY, w.now, TICK_MS / 1000));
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
    silence: (matchers, hours, user) => done(silence(world, matchers, hours, user)),
    expireSilence: (id) => {
      expireSilence(world, id);
      publish();
    },
  };

  const store: DataSource['store'] = {
    addNote: (hosts, text, user) => done(addNote(world, hosts, text, user).id),
    claim(host, user) {
      claim(world, host, user);
      publish();
    },
    release(host, user) {
      release(world, host, user);
      publish();
    },
    recordAction: (record, user) => done(recordAction(world, record, user).id),
    addLogbookEntry: (host, entry, user) => done(addLogbookEntry(world, host, entry, user).id),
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
      if (who.role === identity.role) return;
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
    // An action changes the world at once: the snapshot follows without waiting for the tick.
    act,
    store,
  };
  return source;
}
