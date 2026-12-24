// The DataSource of a live site. It reads Alertmanager, Prometheus and the list of hosts; what the
// other sources give is empty.
import type { Hidden } from '../app/hidden';
import { LOGIN_REFUSED, LoginRefused, type Session } from '../app/session';
import type { Config } from '../config';
import { createFeed } from '../data/feed';
import type { AlertRules } from '../data/hostOf';
import type { Board, InventoryHost, Snapshot } from '../data/model';
import {
  fromFederator,
  fromGpuInventory,
  fromRuleAlerts,
  fromRules,
  fromWire,
  type Refresh,
} from '../data/normalize';
import { NO_PARTS, type Part } from '../data/normalize/parts';
import type { Actions, DataSource, StoreActions } from '../data/source';
import type { Clock } from './clock';
import { createGate } from './gate';
import type { Http } from './http';
import { createPoller, type Poller } from './poller';
import { createQueries } from './queries';
import { ALERTMANAGER_PERIOD_MS, PROMETHEUS_PERIOD_MS, readsOf, type Read } from './reads';
import { share } from './share';
import { createArrivals } from './arrivals';

const READ_ONLY = 'BBUI only reads this site';
const refuse = (): never => {
  throw new Error(READ_ONLY);
};
const refuseWrite = () => Promise.reject(new Error(READ_ONLY));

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

const STORE: StoreActions = {
  addNote: refuseWrite,
  recordAction: refuseWrite,
  claim: refuseWrite,
  release: refuseWrite,
  markRead: refuseWrite,
  reportFirstSeen: refuseWrite,
  plan: refuseWrite,
  cancelPlan: refuseWrite,
  endPlan: refuseWrite,
  addLogbookEntry: refuseWrite,
  linkSilence: refuseWrite,
};

const notConnected = () => Promise.reject(new Error('Not connected yet'));

// In seconds. Nothing reads Loki yet, and its tile has no age.
const REFRESH: Refresh = {
  alertmanager: ALERTMANAGER_PERIOD_MS / 1000,
  prometheus: PROMETHEUS_PERIOD_MS / 1000,
  loki: 30,
};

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
 * hidden for long.
 */
const TICK_MS = 1_000;
const PUBLISH_MS = 5_000;
/** Ticks further apart than this: the machine slept, or the browser held the page still. */
const ASLEEP_MS = 30_000;
/**
 * How many questions of the pages are out at once, the read of the alert rules being one of them.
 * Over HTTP/1.1 a browser keeps six connections to a site: while Prometheus hangs, the snapshot's
 * two reads of it can hold two more, and one is left for Alertmanager.
 */
const AT_ONCE = 3;

/** On a copy: a listener that leaves and comes back meanwhile would be called without end. */
function tell(listeners: ReadonlySet<() => void>) {
  for (const listener of [...listeners]) if (listeners.has(listener)) listener();
}

/**
 * The live site as a DataSource. It reads while someone listens, and Alertmanager alone while the
 * tab is hidden: the notifications come from there. The alert rules have their own listeners, and
 * are read for them alone. A refused login ends everything, until the page loads anew.
 */
export function createLiveSource({
  basePath,
  config,
  session,
  http,
  clock,
  now,
  hidden,
}: {
  basePath: string;
  /** Read once, here. */
  config: Config;
  session: Session;
  http: Http;
  /** The browser's own: it holds the waits. */
  clock: Clock;
  /** The site's time: it dates the snapshot and the answers. */
  now(): number;
  hidden: Hidden;
}): DataSource {
  const rules: AlertRules = {
    labels: config.hosts.labels,
    bmcName: config.hosts.bmcName,
    ignore: config.alerts.ignore,
    clusterWide: config.alerts.clusterWide,
  };
  /** Aborted by the refusal of the login, whoever found it. */
  const over = new AbortController();
  // An answer came, or a failure, since the last snapshot.
  let changed = false;
  const poll = <T>({ name, url, periodMs, check }: Read<T>): Poller<T> =>
    createPoller({
      read: (signal) => http.json(name, url, check, signal),
      periodMs,
      clock,
      now,
      changed: answered,
    });
  const reads = readsOf(basePath, rules);
  const hosts = poll(reads.hosts);
  const alerts = poll(reads.alerts);
  const silences = poll(reads.silences);
  const prometheusAlerts = poll(reads.prometheusAlerts);
  const gpus = poll(reads.gpus);
  const always = [alerts, silences];
  const whileShown = [hosts, prometheusAlerts, gpus];
  const gate = createGate(AT_ONCE);
  // Apart from the snapshot: the pages that do not show the rules do not pay for them.
  const rulesListeners = new Set<() => void>();
  const alertRules = createPoller({
    read: async (signal) => {
      const { name, url, check } = reads.alertRules;
      const answer = await gate(signal, () => http.json(name, url, check, signal));
      return fromRules(answer, rules.ignore);
    },
    periodMs: reads.alertRules.periodMs,
    clock,
    now,
    changed: () => tell(rulesListeners),
  });
  const pollers: Poller<unknown>[] = [...always, ...whileShown, alertRules];

  /** The hosts of the federator, with the GPUs Prometheus has for them once it has answered. */
  function inventoryPart(): Part<readonly InventoryHost[]> {
    const part = hosts.part();
    if (part.data === null) return part;
    const list = fromFederator(part.data);
    const { data } = gpus.part();
    if (data === null) return { ...part, data: list };
    const models = fromGpuInventory(data, rules, new Set(list.map((h) => h.name)));
    return { ...part, data: list.map((h) => ({ ...h, gpus: models.get(h.name) ?? [] })) };
  }

  const feed = createFeed(FEED_CAPS);
  const arrivals = createArrivals(rules);
  function build(): Snapshot {
    const at = now();
    const inventory = inventoryPart();
    const known = inventory.data && new Set(inventory.data.map((h) => h.name));
    const prometheus = prometheusAlerts.part();
    const { pending, unreached } = arrivals(prometheus, alerts.part(), known, at);
    const parts = {
      ...NO_PARTS,
      inventory,
      alerts: alerts.part(),
      silences: silences.part(),
      pending,
    };
    // From the answer as it came: `pending` is what the list of alerts shows of it.
    const ruleAlerts = prometheus.data ? fromRuleAlerts(prometheus.data, rules, known) : [];
    const read = fromWire(parts, at, REFRESH, rules);
    return feed.observe({ ...read, ruleAlerts, unreached, board: NO_BOARD });
  }

  let snapshot = build();
  let published = clock.now();
  const listeners = new Set<() => void>();
  function publish() {
    changed = false;
    published = clock.now();
    snapshot = share(snapshot, build());
    tell(listeners);
  }

  // Either way: the browser's clock can be set back.
  const sincePublished = () => Math.abs(clock.now() - published);

  function answered() {
    changed = true;
    // Too soon after the last one, it is left to the tick.
    if (listeners.size > 0 && sincePublished() >= TICK_MS) publish();
  }

  let lastTick = 0;
  /** Stops the ticks and the watch of the tab; null while nothing runs. */
  let halt: (() => void) | null = null;

  function stop() {
    halt?.();
    halt = null;
    for (const poller of pollers) poller.stop();
  }

  /** The reads that someone waits for, as the tab is now. */
  function wanted(): Poller<unknown>[] {
    const shown = !hidden.now();
    return [
      ...(listeners.size > 0 ? always : []),
      ...(listeners.size > 0 && shown ? whileShown : []),
      ...(rulesListeners.size > 0 && shown ? [alertRules] : []),
    ];
  }

  function stopUnwanted() {
    const kept = wanted();
    for (const poller of pollers) if (!kept.includes(poller)) poller.stop();
  }

  function tick() {
    // Here and not when the last listener leaves: React lets go of a source and takes it again at
    // once, and the reads would start twice.
    if (listeners.size + rulesListeners.size === 0) {
      stop();
      return;
    }
    stopUnwanted();
    const at = clock.now();
    const slept = Math.abs(at - lastTick) > ASLEEP_MS;
    lastTick = at;
    if (slept) for (const poller of pollers) poller.refresh();
    if (listeners.size === 0) return;
    const since = sincePublished();
    // The next tick would be too late.
    const due = since > PUBLISH_MS - TICK_MS;
    if (since >= TICK_MS && (changed || due || feed.due(now()))) publish();
  }

  function tabChanged() {
    stopUnwanted();
    if (hidden.now()) return;
    // Everything is read now: the next tick has no sleep to make up for.
    lastTick = clock.now();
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
      lastTick = clock.now();
      const stopTicks = clock.every(TICK_MS, tick);
      const unwatch = hidden.subscribe(tabChanged);
      halt = () => {
        stopTicks();
        unwatch();
      };
    }
    for (const poller of wanted()) poller.start();
  }

  const refused = () => {
    if (!session.refused() || over.signal.aborted) return;
    over.abort(new LoginRefused(LOGIN_REFUSED.title));
    stop();
  };
  session.subscribe(refused);
  refused();

  const hasHost = (name: string) => {
    const { data } = hosts.part();
    return data === null || data.hosts.some(({ host }) => host === name);
  };

  return {
    can: { actions: false, silences: false, store: false, routing: false },
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    hostDetail: () => null,
    queryLogs: notConnected,
    tailLogs: () => () => {},
    ...createQueries({ http, basePath, config, signal: over.signal, gate, hasHost }),
    rules: {
      subscribe(listener) {
        rulesListeners.add(listener);
        start();
        return () => rulesListeners.delete(listener);
      },
      get: alertRules.part,
      refresh: alertRules.refresh,
    },
    queryJournal: notConnected,
    queryThread: notConnected,
    queryProbeGroups: notConnected,
    setTimeZone: () => {},
    act: ACT,
    store: STORE,
  };
}
