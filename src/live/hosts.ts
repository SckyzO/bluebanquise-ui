// The routes of one host, which no list gives: read while a page shows the host, for as long as it
// does.
import { LoginRefused } from '../app/session';
import type { HostDetail } from '../data/model';
import { fromSupervisionConfig, fromSupervisionHost } from '../data/normalize';
import { isSilence, stateOf, type Part } from '../data/normalize/parts';
import { fromSupervisionEvents } from '../data/normalize/supervision';
import { ReadError } from '../data/readError';
import type { FederatorInterface } from '../data/wire';
import type { Clock } from './clock';
import type { Http } from './http';
import { ABSENT_MS, type PackServer } from './packs';
import { createTally, RETRY_MS, type Tally } from './poller';
import type { HostAnswers, HostRoute, Reads } from './reads';

type Depth = 'page' | 'maintenance';
type Route = keyof HostAnswers;

/** How many hosts in maintenance are read, the first by name: each takes two requests. */
export const MAINTENANCE_MAX = 100;
/** How long the answers of a host that nobody watches any more are kept: a reader comes back. */
const KEPT_MS = 300_000;

/** How often each route is read. The configuration and the interfaces hardly change. */
const PERIODS: Record<Depth, Partial<Record<Route, number>>> = {
  page: { supervision: 30_000, events: 30_000, config: 600_000, inventory: 600_000 },
  maintenance: { supervision: 300_000, events: 300_000 },
};
const ROUTES = Object.keys(PERIODS.page) as Route[];
const periodsOf = (depth: Depth) => Object.entries(PERIODS[depth]) as [Route, number][];

/** What the routes of a host give of its detail. */
export type OwnParts = Pick<HostDetail, 'supervision' | 'events' | 'reads'> & {
  /** The network interfaces of the host, null until the federator has given them. */
  interfaces: FederatorInterface[] | null;
};

/** One route of one host. */
type One<T = unknown> = {
  tally: Tally<T>;
  /** When its last question ended, on the browser's clock; null before the first. */
  endedAt: number | null;
  /** How long to wait since then, null for the period of its depth. */
  waitMs: number | null;
  /** Whether the wait costs the reader something: nothing brings the read forward. */
  held: boolean;
  /** Whether the wait is its own: its last question to leave hung, or had its login refused. */
  hung: boolean;
  /** Whether to read at once, whatever is left of the wait. */
  soon: boolean;
  /** Whether the last question had an answer. */
  good: boolean;
};

type Entry = {
  routes: { [R in Route]: One<HostAnswers[R]> };
  /** What the lists said of the host when it was last asked; empty until they have. */
  signature: string;
  /** Since when nobody watches it, on the browser's clock. */
  leftAt: number | null;
  /** What `detail` gives, null when it has to be made again. */
  parts: OwnParts | null;
};

/**
 * How long after a failure a route is asked again, null for its period. A silence soon, and a 404
 * that a second one has to confirm, which leaves the part as it was. A refusal is an answer: a
 * hundred hosts that the pack does not have would else be asked twice a minute.
 */
const retryMs = ({ failure }: Part<unknown>): number | null =>
  failure === null || isSilence(failure.kind) ? RETRY_MS : null;

/** A route that is due. */
type Due = { host: string; route: Route; depth: Depth; periodMs: number; one: One };

/**
 * The one to ask first. One that hung goes last, whoever watches it: the hosts of its route wait
 * with it each time (packs.ts), and would never be asked. Then the page goes first.
 */
function isBefore(a: Due, b: Due): boolean {
  if (a.one.hung !== b.one.hung) return b.one.hung;
  if (a.depth !== b.depth) return a.depth === 'page';
  return (a.one.endedAt ?? -Infinity) < (b.one.endedAt ?? -Infinity);
}

const NOTHING: OwnParts = {
  supervision: null,
  events: [],
  interfaces: null,
  reads: {
    supervision: { asOf: null, failure: null },
    events: { asOf: null, failure: null },
    config: { asOf: null, failure: null },
    inventory: { asOf: null, failure: null },
  },
};

/** The last answer of a route, unless the pack says now that it has none for this host. */
const given = <T>({ data, failure }: Part<T>): T | null =>
  failure?.kind === 'absent' ? null : data;

function ownParts(host: string, { routes }: Entry): OwnParts {
  const supervision = given(routes.supervision.tally.part());
  const events = given(routes.events.tally.part());
  const config = given(routes.config.tally.part());
  return {
    supervision:
      supervision && fromSupervisionHost(supervision, config && fromSupervisionConfig(config)),
    events: events === null ? [] : fromSupervisionEvents({ [host]: events }),
    interfaces: given(routes.inventory.tally.part())?.network_interfaces ?? null,
    reads: {
      supervision: stateOf(routes.supervision.tally.part()),
      events: stateOf(routes.events.tally.part()),
      config: stateOf(routes.config.tally.part()),
      inventory: stateOf(routes.inventory.tally.part()),
    },
  };
}

/**
 * Reads the hosts that pages watch, one request at a time over all their routes: the reads of the
 * lists take their turn between two. The hosts of a page go before those in maintenance, then the
 * one read the longest ago. A host watched twice is read once, as often as the page asks. A page
 * that comes back, or watches one host more, asks again only for what is due.
 */
export function createHosts({
  routes,
  packs,
  clock,
  now,
  changed,
  ready,
  signature,
}: {
  routes: Reads['hostRoutes'];
  packs(server: PackServer): Http;
  /** The browser's own, which holds the waits. */
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /** Called after each answer and each failure. */
  changed(): void;
  /** Whether this server may be asked about this host. */
  ready(server: PackServer, host: string): boolean;
  /**
   * What `api/hosts` and the summary say of a host in maintenance: it is read again when that
   * changes. Empty while they have not said it all.
   */
  signature(host: string): string;
}): {
  /** Reads these hosts from the next `start` on, until the returned function is called. */
  watch(names: readonly string[], depth: Depth): () => void;
  /** The same object until the next answer or failure of the host. */
  detail(host: string): OwnParts;
  /** Runs, and reads everything at once. Already running, looks again at what there is to read. */
  start(): void;
  /** Stops the read in flight too, which is not a failure. */
  stop(): void;
  /** Reads everything now rather than at the end of its period. */
  refresh(): void;
  /** Drops what this server said of every host. */
  drop(server: PackServer): void;
} {
  // Once and not per host: each remembers the hangs of its route (packs.ts).
  const from: Record<Route, Http> = {
    supervision: packs(routes.supervision.server),
    events: packs(routes.events.server),
    config: packs(routes.config.server),
    inventory: packs(routes.inventory.server),
  };
  const watches = new Set<{ names: readonly string[]; depth: Depth }>();
  /** The hosts to read, those of a page first. */
  let watched = new Map<string, Depth>();
  const entries = new Map<string, Entry>();
  let state: 'stopped' | 'running' | 'over' = 'stopped';
  let reading: { host: string; one: One; server: PackServer; request: AbortController } | null =
    null;
  let cancelNext = () => {};
  /** When a site was last found to have no `/config`, on the browser's clock. */
  let noConfigAt: number | null = null;

  const newOne = <T>(): One<T> => ({
    tally: createTally<T>({ clock, now, confirmAbsent: true }),
    endedAt: null,
    waitMs: null,
    held: false,
    hung: false,
    soon: false,
    good: false,
  });

  function entryOf(host: string): Entry {
    let entry = entries.get(host);
    if (entry === undefined) {
      entry = {
        routes: {
          supervision: newOne(),
          events: newOne(),
          config: newOne(),
          inventory: newOne(),
        },
        signature: '',
        leftAt: null,
        parts: null,
      };
      entries.set(host, entry);
    }
    return entry;
  }

  // Either way: the browser's clock can be set back.
  const isLost = ({ leftAt }: Entry) =>
    leftAt !== null && Math.abs(clock.now() - leftAt) >= KEPT_MS;

  // A clock that went back must not stretch a wait by as much: it counts from here.
  const begun = (at: number) => Math.min(at, clock.now());

  /** What is left of its wait, in ms. */
  function leftMs(one: One, periodMs: number): number {
    if (one.endedAt === null || (one.soon && !one.held)) return 0;
    one.endedAt = begun(one.endedAt);
    return Math.max(0, one.endedAt + (one.waitMs ?? periodMs) - clock.now());
  }

  function leftWithoutConfig(): number {
    if (noConfigAt === null) return 0;
    noConfigAt = begun(noConfigAt);
    const ms = noConfigAt + ABSENT_MS - clock.now();
    if (ms > 0) return ms;
    noConfigAt = null;
    return 0;
  }

  /** What is left before this route of this host may be asked, null when something else comes first. */
  function dueIn(host: string, own: Entry['routes'], route: Route, periodMs: number) {
    if (!ready(routes[route].server, host)) return null;
    const ms = leftMs(own[route], periodMs);
    if (route !== 'config') return ms;
    // Its 404 says that the site has no such route only when the pack has just answered for this
    // host.
    const { supervision } = own;
    const known = supervision.good && leftMs(supervision, PERIODS.page.supervision!) > 0;
    return known ? Math.max(ms, leftWithoutConfig()) : null;
  }

  /** Reads a host in maintenance again when the lists say something else than when it was asked. */
  function compare(host: string, entry: Entry) {
    const said = signature(host);
    if (said === '' || said === entry.signature) return;
    if (entry.signature !== '') {
      for (const [route] of periodsOf('maintenance')) entry.routes[route].soon = true;
    }
    entry.signature = said;
  }

  function next() {
    cancelNext();
    if (state !== 'running' || reading !== null) return;
    let soonestMs = Infinity;
    let first: Due | null = null;
    for (const [host, depth] of watched) {
      const entry = entryOf(host);
      if (depth === 'maintenance') compare(host, entry);
      for (const [route, periodMs] of periodsOf(depth)) {
        const ms = dueIn(host, entry.routes, route, periodMs);
        if (ms === null) continue;
        soonestMs = Math.min(soonestMs, ms);
        if (ms > 0) continue;
        const due = { host, route, depth, periodMs, one: entry.routes[route] as One };
        if (first === null || isBefore(due, first)) first = due;
      }
    }
    if (first !== null) void ask(first);
    else if (soonestMs < Infinity) cancelNext = clock.after(soonestMs, next);
  }

  async function ask({ host, route, periodMs, one }: Due): Promise<void> {
    const { name, server, url, check }: HostRoute<unknown> = routes[route];
    const request = new AbortController();
    reading = { host, one, server, request };
    one.soon = false;
    const entry = entryOf(host);
    if (route === 'supervision') entry.signature = signature(host) || entry.signature;
    const leftAt = clock.now();
    const dueAt = one.endedAt === null ? leftAt : one.endedAt + (one.waitMs ?? periodMs);
    let failed: { error: unknown } | null = null;
    let data: unknown;
    try {
      data = await from[route].json(name, url(host), check, request.signal);
    } catch (error) {
      failed = { error };
    }
    if (request.signal.aborted) return;
    reading = null;
    if (failed?.error instanceof LoginRefused) {
      state = 'over';
      return;
    }
    one.endedAt = clock.now();
    one.good = failed === null;
    if (failed === null) {
      one.tally.answered(data);
      one.held = false;
      one.hung = false;
      one.waitMs = null;
    } else {
      const { error } = failed;
      const leastMs = one.tally.failed(error, { leftAt, dueAt });
      one.held = leastMs !== null;
      if (!(error instanceof ReadError && error.unasked)) one.hung = one.held;
      one.waitMs = leastMs ?? retryMs(one.tally.part());
    }
    if (route === 'config' && one.tally.part().failure?.kind === 'absent') {
      noConfigAt = clock.now();
    }
    entry.parts = null;
    changed();
    next();
  }

  /** Nothing is learnt: a host that comes back is asked again at once. */
  function giveUp() {
    if (reading === null) return;
    reading.one.soon = true;
    reading.request.abort();
    reading = null;
  }

  /** Everything is due, but what is being read. */
  function hurry() {
    for (const { routes: own } of entries.values()) {
      for (const route of ROUTES) if (own[route] !== reading?.one) own[route].soon = true;
    }
  }

  function toWatch(): Map<string, Depth> {
    const namesAt = (at: Depth) =>
      new Set([...watches].flatMap(({ names, depth }) => (depth === at ? names : [])));
    const hosts = new Map<string, Depth>([...namesAt('page')].map((host) => [host, 'page']));
    for (const host of [...namesAt('maintenance')].sort().slice(0, MAINTENANCE_MAX)) {
      if (!hosts.has(host)) hosts.set(host, 'maintenance');
    }
    return hosts;
  }

  let looking = false;
  /**
   * Once the watchers of the moment have all spoken: React lets go of a list of hosts before it
   * takes the next one, and the hosts of both would be given up, then read again.
   */
  function watchersChanged() {
    if (looking) return;
    looking = true;
    void Promise.resolve().then(() => {
      looking = false;
      for (const [host, entry] of entries) if (isLost(entry)) entries.delete(host);
      const before = watched;
      watched = toWatch();
      for (const host of watched.keys()) entryOf(host).leftAt = null;
      for (const host of before.keys()) {
        if (!watched.has(host)) entryOf(host).leftAt = clock.now();
      }
      // The next host does not wait behind one that nobody looks at.
      if (reading !== null && !watched.has(reading.host)) giveUp();
      next();
    });
  }

  return {
    watch(names, depth) {
      const one = { names, depth };
      watches.add(one);
      watchersChanged();
      return () => {
        if (watches.delete(one)) watchersChanged();
      };
    },
    detail(host) {
      const entry = entries.get(host);
      if (entry === undefined || isLost(entry)) return NOTHING;
      entry.parts ??= ownParts(host, entry);
      return entry.parts;
    },
    start() {
      if (state === 'over') return;
      if (state === 'stopped') hurry();
      state = 'running';
      next();
    },
    stop() {
      if (state !== 'running') return;
      state = 'stopped';
      cancelNext();
      giveUp();
    },
    refresh() {
      hurry();
      next();
    },
    drop(server) {
      if (reading?.server === server) giveUp();
      for (const entry of entries.values()) {
        for (const route of ROUTES) {
          if (routes[route].server !== server) continue;
          entry.routes[route].tally.forget();
          entry.routes[route].soon = true;
          entry.routes[route].good = false;
          entry.parts = null;
        }
      }
    },
  };
}
