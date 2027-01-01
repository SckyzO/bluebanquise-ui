// The routes of one host, which no list gives: read while a page shows the host, for as long as it
// does.
import { LoginRefused } from '../app/session';
import type { HostDetail, ReadState } from '../data/model';
import { fromSupervisionConfig, fromSupervisionHost } from '../data/normalize';
import { holds, isSilence, stateOf, type Part } from '../data/normalize/parts';
import { fromSupervisionEvents } from '../data/normalize/supervision';
import { MAINTENANCE_MAX } from '../data/production';
import { ReadError } from '../data/readError';
import type { FederatorInterface } from '../data/wire';
import type { Clock } from './clock';
import type { HttpReader } from './http';
import { ABSENT_MS, ABSENT_ONCE_MS, type PackServer } from './packs';
import { createTally, RETRY_MS, type Tally } from './poller';
import type { HostAnswers, HostRoute, Reads } from './reads';

/**
 * Why a host is read: a page shows it, the window of the services lists those that run there, or Now
 * lists it, in maintenance or in error.
 */
type Depth = 'page' | 'services' | 'maintenance' | 'error';
type Route = keyof HostAnswers;

/** How long the answers of a host that nobody watches any more are kept: a reader comes back. */
const KEPT_MS = 300_000;
/** How long after a recovery of a server the next one brings no host of Now forward. */
const RETRIED_MS = 300_000;

/** How often each route is read. The configuration and the interfaces hardly change. */
const PERIODS: Record<Depth, Partial<Record<Route, number>>> = {
  page: { supervision: 30_000, events: 30_000, config: 600_000, inventory: 600_000 },
  // The events are for Now, which may list the same host.
  services: { supervision: 30_000, events: 300_000 },
  // Sooner when the lists say something else of the host. A maintenance that ends and another that
  // starts between two reads of the summary cannot be seen: who and why are then the old ones.
  maintenance: { supervision: 300_000, events: 300_000 },
  // For when its checks failed: the lists say the rest.
  error: { events: 300_000 },
};
const routesAt = (depth: Depth) => Object.keys(PERIODS[depth]) as Route[];

/** What the routes of a host give of its detail. */
export type OwnParts = Pick<HostDetail, 'supervision' | 'events'> & {
  reads: Record<Route, ReadState>;
  /** The network interfaces of the host, null until the federator has given them. */
  interfaces: FederatorInterface[] | null;
};

/** One route of one host. */
type One<T = unknown> = {
  tally: Tally<T>;
  /** When its last question ended, on the browser's clock; null before the first. */
  endedAt: number | null;
  /** How long since then it must be left alone, whatever happens; null when it need not be. */
  heldMs: number | null;
  /** Whether the wait is its own: its last question to leave hung, or had its login refused. */
  hung: boolean;
  /** Whether to read at once, whatever is left of the wait. */
  soon: boolean;
  /** Whether the last question had an answer. */
  good: boolean;
};

/** What the lists say of a host: its state in the summary, its checks in `api/hosts`. */
type Said = { state?: string; checks?: string };

type Entry = {
  routes: { [R in Route]: One<HostAnswers[R]> };
  /** What the lists said of the host last, each part empty until they have. */
  said: Said;
  /**
   * What they said anew that no answer of the host has followed yet, null for nothing: whether it
   * was its state. Another object at each change.
   */
  news: { state: boolean } | null;
  /** Since when nobody watches it, on the browser's clock. */
  leftAt: number | null;
  /** Since when it is watched. */
  watchedAt: number;
  /** What `detail` gives, null when it has to be made again. */
  parts: OwnParts | null;
};

/**
 * How long a route waits after its last question. A page asks again soon after any failure. A host
 * of Now does until the failure counts: a hundred of them would else press a pack that is in
 * trouble, or that does not have them.
 */
function waitMs({ good, heldMs, tally }: One, route: Route, depth: Depth): number {
  if (heldMs !== null) return heldMs;
  const periodMs = PERIODS[depth][route]!;
  const soon = !good && (depth === 'page' || !holds(tally.part().failure));
  return soon ? Math.min(periodMs, RETRY_MS) : periodMs;
}

/** A route that is due. */
type Due = { host: string; route: Route; depth: Depth; one: One };

/**
 * The one to ask first. One that hung goes last, whoever watches it: the hosts of its route wait
 * with it each time (packs.ts), and would never be asked. Then the page goes first.
 */
function isBefore(a: Due, b: Due): boolean {
  if (a.one.hung !== b.one.hung) return b.one.hung;
  if ((a.depth === 'page') !== (b.depth === 'page')) return a.depth === 'page';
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
 * lists take their turn between two. The hosts of a page go before those of Now, then the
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
  said,
}: {
  routes: Reads['hostRoutes'];
  packs(server: PackServer): HttpReader;
  /** The browser's own, which holds the waits. */
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /** Called after each answer and each failure. */
  changed(): void;
  /** Whether this server may be asked about this host. */
  ready(server: PackServer, host: string): boolean;
  /** A host of Now is read again when this changes. A part is left out until it is known. */
  said(host: string): Said;
}): {
  /** Reads these hosts from the next `start` on, until the returned function is called. */
  watch(names: readonly string[], depth: Depth): () => void;
  /** The same object until the next answer or failure of the host. */
  detail(host: string): OwnParts;
  /**
   * Whether nothing is asked, nor due, of the hosts of the pages. Those of Now do not count: there
   * can be a hundred of them, read one after the other.
   */
  pagesAreRead(): boolean;
  /**
   * Runs, and reads at once the hosts of a page: those of Now keep their wait. Already
   * running, looks again at what there is to read.
   */
  start(): void;
  /** Stops the read in flight too, which is not a failure. */
  stop(): void;
  /** Reads the hosts of a page now rather than at the end of the period. */
  refresh(): void;
  /**
   * Reads at once what this server was silent about: it answers again. The hosts of Now once
   * in 5 minutes at most: a server that comes and goes is not asked for them each time.
   */
  retry(server: PackServer): void;
  /** Drops what this server said of every host. */
  drop(server: PackServer): void;
} {
  // Once and not per host: each remembers the hangs of its route (packs.ts).
  const from: Record<Route, HttpReader> = {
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
  /**
   * Since when the loop asks without a pause, on the browser's clock; null while nothing is due.
   */
  let busySince: number | null = null;
  /**
   * The last 404 of `/config`: the host it was for, and how many in a row, whatever the hosts. One
   * may come from Apache while it reloads, so the hour begins at the second, as for the groups
   * (queries.ts).
   */
  let noConfig: { host: string; at: number; count: number } | null = null;
  /** When the recovery of a server last brought hosts of Now forward. */
  const retriedAt = new Map<PackServer, number>();

  const newOne = <T>(): One<T> => ({
    tally: createTally<T>({ clock, now, confirmAbsent: true }),
    endedAt: null,
    heldMs: null,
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
        said: {},
        news: null,
        leftAt: null,
        watchedAt: clock.now(),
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
  function leftMs(one: One, route: Route, depth: Depth): number {
    if (one.endedAt === null || (one.soon && one.heldMs === null)) return 0;
    one.endedAt = begun(one.endedAt);
    return Math.max(0, one.endedAt + waitMs(one, route, depth) - clock.now());
  }

  function leftWithoutConfig(): number {
    if (noConfig === null) return 0;
    noConfig.at = begun(noConfig.at);
    const ms = noConfig.count === 1 ? ABSENT_ONCE_MS : ABSENT_MS;
    return Math.max(0, noConfig.at + ms - clock.now());
  }

  /**
   * What is left before this route of this host may be asked, null when something else comes first.
   */
  function dueIn(host: string, own: Entry['routes'], route: Route, depth: Depth) {
    if (!ready(routes[route].server, host)) return null;
    const ms = leftMs(own[route], route, depth);
    if (route !== 'config') return ms;
    // Its 404 says that the site has no such route only when the pack has just answered for this
    // host.
    const { supervision } = own;
    const known = supervision.good && leftMs(supervision, 'supervision', depth) > 0;
    return known ? Math.max(ms, leftWithoutConfig()) : null;
  }

  /**
   * Has a host read again, once Now watches it, when the lists say something else
   * than before. In another state, what was read of it is dropped: it may be of the maintenance
   * before. Whether something was. Not while a page shows the host, which reads it often enough.
   */
  function heed(host: string, entry: Entry): boolean {
    const { news } = entry;
    if (news === null || watched.get(host) === 'page') return false;
    entry.news = null;
    for (const route of routesAt('maintenance')) entry.routes[route].soon = true;
    if (!news.state) return false;
    entry.routes.supervision.tally.forget();
    entry.parts = null;
    return true;
  }

  /** Notes what the lists say anew of a host. */
  function compare(host: string, entry: Entry) {
    const before = entry.said;
    entry.said = { ...before, ...said(host) };
    const isNew = (part: keyof Said) =>
      before[part] !== undefined && before[part] !== entry.said[part];
    if (isNew('state')) entry.news = { state: true };
    else if (isNew('checks')) entry.news = { state: entry.news?.state ?? false };
    heed(host, entry);
  }

  function next() {
    cancelNext();
    if (state !== 'running') return;
    // Those that nobody watches too: a maintenance can end, and another start, before one does.
    for (const [host, entry] of entries) compare(host, entry);
    if (reading !== null) return;
    let soonestMs = Infinity;
    let first: Due | null = null;
    for (const [host, depth] of watched) {
      const entry = entryOf(host);
      for (const route of routesAt(depth)) {
        const ms = dueIn(host, entry.routes, route, depth);
        if (ms === null) continue;
        soonestMs = Math.min(soonestMs, ms);
        if (ms > 0) continue;
        const due = { host, route, depth, one: entry.routes[route] as One };
        if (first === null || isBefore(due, first)) first = due;
      }
    }
    if (first !== null) {
      busySince ??= clock.now();
      void ask(first);
      return;
    }
    busySince = null;
    if (soonestMs < Infinity) cancelNext = clock.after(soonestMs, next);
  }

  /**
   * How long a route was due with nobody asking: the tab was hidden, the machine slept, or no page
   * watched the host. Its turn behind the others does not count.
   */
  function idleMs({ route, depth, one }: Due, { watchedAt }: Entry): number {
    if (one.endedAt === null) return 0;
    const askedFrom = Math.max(begun(busySince ?? clock.now()), begun(watchedAt));
    return Math.max(0, askedFrom - one.endedAt - waitMs(one, route, depth));
  }

  /** What an answer, or a failure, says of the site's `/config`. */
  function noteConfig(host: string, route: Route, absent: boolean) {
    if (route === 'config') {
      noConfig = absent ? { host, at: clock.now(), count: (noConfig?.count ?? 0) + 1 } : null;
    } else if (route === 'supervision' && absent && noConfig?.host === host) {
      // The 404 was of the host.
      noConfig = null;
    }
  }

  async function ask(due: Due): Promise<void> {
    const { host, route, one } = due;
    const { name, server, url, check }: HostRoute<unknown> = routes[route];
    const request = new AbortController();
    reading = { host, one, server, request };
    one.soon = false;
    const entry = entryOf(host);
    const { news } = entry;
    const leftAt = clock.now();
    const dueAt = leftAt - idleMs(due, entry);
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
    const error = failed?.error instanceof ReadError ? failed.error : null;
    noteConfig(host, route, error?.kind === 'absent');
    if (failed === null) {
      one.tally.answered(data);
      one.heldMs = null;
      // Not what was said since the question: the answer may be of before.
      if (route === 'supervision' && entry.news === news) entry.news = null;
    } else {
      one.heldMs = one.tally.failed(failed.error, { leftAt, dueAt });
    }
    if (!error?.unasked) one.hung = one.heldMs !== null;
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

  /** Makes a route due, unless it is being read: it would be asked twice. */
  function bringForward(one: One) {
    if (one !== reading?.one) one.soon = true;
  }

  /**
   * The hosts of a page are due. Not those of Now: a hundred of them would be read at each
   * return to the tab. Until now, nobody asked.
   */
  function hurry() {
    busySince = null;
    for (const [host, depth] of watched) {
      if (depth === 'page') Object.values(entryOf(host).routes).forEach(bringForward);
    }
  }

  function wasRetried(server: PackServer): boolean {
    const at = retriedAt.get(server);
    // Either way: the browser's clock can be set back.
    return at !== undefined && Math.abs(clock.now() - at) < RETRIED_MS;
  }

  function toWatch(): Map<string, Depth> {
    const namesAt = (at: Depth) =>
      new Set([...watches].flatMap(({ names, depth }) => (depth === at ? names : [])));
    const hosts = new Map<string, Depth>(
      (['services', 'page'] as const).flatMap((depth) =>
        [...namesAt(depth)].map((host) => [host, depth] as const)
      )
    );
    // Those in maintenance first: without its detail, Now cannot say who started one and why.
    const ofNow = (['maintenance', 'error'] as const).flatMap((depth) =>
      [...namesAt(depth)].sort().map((host) => ({ host, depth }))
    );
    for (const { host, depth } of ofNow.slice(0, MAINTENANCE_MAX)) {
      if (!hosts.has(host)) hosts.set(host, depth);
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
      for (const host of watched.keys()) {
        const entry = entryOf(host);
        if (entry.leftAt === null) continue;
        entry.leftAt = null;
        entry.watchedAt = clock.now();
      }
      for (const host of before.keys()) {
        if (!watched.has(host)) entryOf(host).leftAt = clock.now();
      }
      // The next host does not wait behind one that nobody looks at.
      if (reading !== null && !watched.has(reading.host)) giveUp();
      const dropped = [...entries].filter(([host, entry]) => heed(host, entry)).length > 0;
      next();
      // The page that comes next was drawn before this, and would keep it until the next answer.
      if (dropped) changed();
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
    pagesAreRead() {
      if (state !== 'running') return true;
      return [...watched].every(([host, depth]) => {
        if (depth !== 'page') return true;
        if (reading?.host === host) return false;
        const { routes: own } = entryOf(host);
        return routesAt(depth).every((route) => dueIn(host, own, route, depth) !== 0);
      });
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
    retry(server) {
      const tooSoon = wasRetried(server);
      for (const [host, { routes: own }] of entries) {
        const depth = watched.get(host);
        const onPage = depth === 'page';
        if (tooSoon && !onPage) continue;
        for (const route of routesAt('page')) {
          const { failure } = own[route].tally.part();
          if (routes[route].server !== server || failure === null) continue;
          if (!isSilence(failure.kind)) continue;
          bringForward(own[route]);
          if (depth !== undefined && !onPage && route in PERIODS[depth])
            retriedAt.set(server, clock.now());
        }
      }
    },
    drop(server) {
      if (reading?.server === server) giveUp();
      if (server === routes.config.server) noConfig = null;
      for (const entry of entries.values()) {
        for (const route of routesAt('page')) {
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
