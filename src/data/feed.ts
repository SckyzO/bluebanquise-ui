// What the client makes of the snapshots it reads: the Firing and Resolved events and the
// notifications. Alertmanager and the packs tell neither, so the simulator and the phase-2
// adapters share this. Time is the time of the snapshot, so it is the same demo every time.
import { jobTitle } from './actionNames';
import { durationWords } from './age';
import { alertsHref } from './alertsHref';
import { joinNames } from './joinNames';
import { failedHosts, hasNoResult, tallyOf } from './jobResult';
import { createLasting, type AlertReads } from './lasting';
import { LOG_QUERY_LIMIT } from './logQuery';
import type {
  ActionJob,
  Alert,
  BbuiOutage,
  ClusterEvent,
  Notification,
  PackId,
  ReadFailure,
  ReadId,
  ServiceNews,
  Snapshot,
  SourceId,
} from './model';
import { fold } from './nodeset';
import { byNewest } from './normalize/supervision';
import { isSilence } from './normalize/parts';
import { isQuiet, lostOf, outagesOf, SERVICE_READS } from './outages';
import { SOURCE_NAMES } from './sourceNames';
import { alertKey, alertTransitions, identified } from './transitions';

/** Alertmanager `group_wait`: 30 s in the real configuration, shortened so a demo shows grouping. */
export const GROUP_WAIT_MS = 4000;

const TONES: Record<Alert['severity'], Notification['tone']> = {
  critical: 'err',
  warning: 'warn',
  info: 'brand',
};

const hostsOf = (alerts: Alert[]) => alerts.flatMap((a) => (a.host === null ? [] : [a.host]));

/** Where these alerts are: their hosts, then the `instance` of those that have none. */
function placesOf(alerts: Alert[]): string {
  const instances = alerts.flatMap((a) => (a.host === null ? (a.labels.instance ?? []) : []));
  const hosts = hostsOf(alerts);
  return [...(hosts.length > 0 ? [fold(hosts)] : []), ...[...new Set(instances)].sort()].join(', ');
}
const on = (places: string) => (places === '' ? '' : ` on ${places}`);

/** Alerts of the same name that fired within `GROUP_WAIT_MS` of the first one. */
interface Group {
  since: number;
  keys: Set<string>;
  /** Of the alerts with those keys: the host of an alert, so its key, can change during the wait. */
  fps: Set<string>;
}

/** How many nodes, then their names: the bell cuts the names, and has the whole list one click away. */
function jobBody(job: ActionJob): string {
  if (hasNoResult(job)) return tallyOf(job);
  const failed = failedHosts(job);
  if (job.hosts.length === 1) return failed.length === 0 ? job.hosts[0]! : `failed on ${failed[0]}`;
  return `${tallyOf(job)}: ${fold(failed.length === 0 ? job.hosts : failed)}`;
}

function jobNotification(id: string, now: number, job: ActionJob): Notification {
  const ok = job.state === 'success';
  return {
    id,
    ts: now,
    kind: 'job',
    tone: ok ? 'ok' : 'err',
    title: `${jobTitle(job)} ${ok ? 'done' : 'failed'}`,
    body: jobBody(job),
    job,
    service: null,
    count: 0,
    href: null,
  };
}

/**
 * How long after its last failure nobody knows whether a service is still down: it was not asked,
 * in a hidden tab, on a machine that slept or while BBUI gave no answer. A service that hangs is
 * asked again two minutes later, and the question can take 35 s.
 */
const UNASKED_MS = 180_000;

/** A service that has a line for its outage, until it answers. */
interface DownService {
  since: number;
  /** When a question to it was last seen to fail. */
  failedAt: number;
  /** Its reads that fell silent, each with its last failure, which each question that fails changes. */
  failures: Map<ReadId, string>;
}

const servicesTitle = ({ ids, state }: ServiceNews): string => {
  const names = joinNames(SOURCE_NAMES.filter(({ id }) => ids.includes(id)).map((s) => s.name));
  const isOne = ids.length === 1;
  if (state === 'back') return `${names} ${isOne ? 'answers' : 'answer'} again`;
  if (state === 'unreadable') return `${names} ${isOne ? 'gives' : 'give'} no answer BBUI can read`;
  return `${names} ${isOne ? 'does' : 'do'} not answer`;
};
const costOf = (ids: SourceId[]) => ids.map((id) => lostOf(id, true)).join(' ');

/** The longest of these outages, which end at `now`, and what was given meanwhile. */
function lengthOf(
  outages: Pick<DownService, 'since' | 'failedAt'>[],
  now: number,
  given = 'without an answer'
): string {
  const lengths = outages.map(({ since, failedAt }) => {
    const isKnown = now - failedAt <= UNASKED_MS;
    return { since, until: isKnown ? now : failedAt, isKnown };
  });
  const { since, until, isKnown } = lengths.reduce((a, b) =>
    b.until - b.since > a.until - a.since ? b : a
  );
  return `After ${isKnown ? '' : 'at least '}${durationWords(since, until)} ${given}.`;
}

/**
 * What a viewer gets of a notification: the alerts, BBUI itself and the services, without Loki,
 * which they never read. null for none of it: the result of a pack job is not part of the summaries.
 */
export function forViewer(n: Notification): Notification | null {
  if (n.service === null) return n.kind === 'job' ? null : n;
  const ids = n.service.ids.filter((id) => id !== 'loki');
  if (ids.length === n.service.ids.length) return n;
  if (ids.length === 0) return null;
  const service = { ...n.service, ids };
  const body = service.state === 'back' ? n.body : costOf(ids);
  return { ...n, service, title: servicesTitle(service), body };
}

/**
 * The transitions between two reads, where `ended` has the time each alert left (lasting.ts). It can
 * be known later than the answer of `at`: what has fired since then, the same alert or another of its
 * key, is new, though the one that left was still counted. Not one that `toldAt`, by key, says was
 * told of since it started.
 */
function transitionsOf(
  prev: Alert[],
  next: Alert[],
  ended: ReadonlyMap<string, number>,
  toldAt: ReadonlyMap<string, number>,
  at: number
): { fired: Alert[]; resolved: Alert[] } {
  const back = new Set(next.map((a) => a.fp));
  const hasLeft = ({ fp }: Alert) => ended.has(fp) && (ended.get(fp)! < at || back.has(fp));
  const left = prev.filter(hasLeft);
  if (left.length === 0) return alertTransitions(prev, next);
  const leftAt = new Map<string, number>();
  for (const a of left) {
    const key = alertKey(a);
    leftAt.set(key, Math.max(ended.get(a.fp)!, leftAt.get(key) ?? 0));
  }
  const stayed = prev.filter((a) => {
    const key = alertKey(a);
    const isKnown = a.since < (leftAt.get(key) ?? Infinity) || a.since <= (toldAt.get(key) ?? 0);
    return !hasLeft(a) && isKnown;
  });
  const { fired } = alertTransitions(stayed, next);
  const isNew = identified(fired);
  const { resolved } = alertTransitions(
    [...left, ...stayed],
    next.filter((a) => !isNew(a))
  );
  return { fired, resolved };
}

/** What the services are judged by. */
type Site = Pick<Snapshot, 'sources' | 'reads' | 'bbui'>;

/** The part of a snapshot the feed reads. */
type Observed = Pick<Snapshot, 'now' | 'actions'> & AlertReads & Site;

/** Since when a service does not answer a read; null when BBUI may be what does not. */
const silentSince = ({ since, toolSince }: ReadFailure): number | null =>
  toolSince === undefined ? since : toolSince;

/**
 * The feed of one source. `observe` takes each new snapshot, in order, and gives it back with the
 * alert events merged into `events` and the notifications; both are kept within `caps`. The audit
 * lines, a day of them, have a limit of their own, or an outage would push the actions out. `note`
 * takes one that nobody will see, of which only the part the feed reads is made. Both take what to
 * judge the services by, when the snapshot does not say it.
 */
export function createFeed(caps: { events: number; notifications: number }) {
  const lasting = createLasting();
  // The alerts of the last read, with those that still fire, null until their first answer.
  let prev: Alert[] | null = null;
  const alertEvents: ClusterEvent[] = [];
  const notifications: Notification[] = [];
  const groups = new Map<string, Group>();
  /** By key, the time of the Firing event of an alert, until it resolves. */
  const toldAt = new Map<string, number>();
  // By pack, from its first answer: the jobs that have ended and were notified, or were over then.
  const ended = new Map<PackId, Set<string>>();
  /** The services told of as down, and not yet as back. */
  const down = new Map<SourceId, DownService>();
  /** The outage of BBUI itself that was told of, as it was last. */
  let bbuiDown: BbuiOutage | null = null;
  let next = 1;

  const push = <T>(list: T[], item: T, cap: number) => {
    list.unshift(item);
    if (list.length > cap) list.length = cap;
  };

  /** One event for the alerts of a name that left at the same time, `ended`, and dated so. */
  function resolve(resolved: Alert[], ended: ReadonlyMap<string, number>, now: number) {
    const together = new Map<string, { name: string; ts: number; alerts: Alert[] }>();
    for (const a of resolved) {
      // Known later than it happened: a Firing event can have come in between.
      const ts = Math.max(ended.get(a.fp) ?? now, toldAt.get(alertKey(a)) ?? 0);
      toldAt.delete(alertKey(a));
      const key = `${ts}|${a.name}`;
      const one = together.get(key) ?? { name: a.name, ts, alerts: [] };
      one.alerts.push(a);
      together.set(key, one);
    }
    for (const { name, ts, alerts } of together.values()) {
      const hosts = hostsOf(alerts);
      push(
        alertEvents,
        {
          id: `alertmanager/${next++}`,
          ts,
          host: hosts.length === 1 ? hosts[0] : null,
          src: 'alertmanager',
          kind: 'Resolved',
          text: `${name} resolved${on(placesOf(alerts))}`,
          user: 'alertmanager',
        },
        caps.events
      );
    }
  }

  // The group wait ends: one event and one notification for the alerts of the group still firing.
  function flush(name: string, group: Group, alerts: Alert[], now: number) {
    const firing = alerts.filter(
      (a) => a.name === name && a.state === 'firing' && group.fps.has(a.fp)
    );
    if (firing.length === 0) return;
    const [a] = firing;
    const places = placesOf(firing);
    const many = firing.length > 1;
    const label = firing.every((b) => b.labels.rack === a.labels.rack) ? a.labels.rack : undefined;
    for (const one of firing) toldAt.set(alertKey(one), now);
    push(
      alertEvents,
      {
        id: `alertmanager/${next++}`,
        ts: now,
        host: !many && a.host !== null ? a.host : null,
        src: 'alertmanager',
        kind: 'Firing',
        text: many
          ? `${name} × ${firing.length}${on(places)}, one notification`
          : `${name}${a.host === null ? on(places) : ''}${a.summary !== '' ? `: ${a.summary}` : ''}`,
        user: 'alertmanager',
      },
      caps.events
    );
    push(
      notifications,
      {
        id: `notification/${next++}`,
        ts: now,
        kind: 'alert',
        tone: TONES[a.severity],
        title: many ? `${name}: ${firing.length} alerts, one notification` : `${name} firing`,
        body: many
          ? `Grouped by Alertmanager${label !== undefined ? ` (rack="${label}")` : ''}${places !== '' ? `: ${places}` : ''}`
          : a.summary,
        job: null,
        service: null,
        count: firing.length,
        href: alertsHref(firing, {
          q: name,
          ...(a.rack !== undefined && firing.every((b) => b.rack === a.rack) && { rack: a.rack }),
        }),
      },
      caps.notifications
    );
  }

  function noteAlerts(read: Observed, now: number) {
    const { alerts, ended, old } = lasting(read);
    // The alerts of the first answer fired before it: no event, no notification. Nor for the old
    // ones, which a restart of Alertmanager kept out of it.
    if (prev !== null) {
      // One told of, then held as inhibited while its inhibitor is awaited: its end is told too.
      const asTold = (a: Alert): Alert =>
        ended.has(a.fp) && toldAt.has(alertKey(a)) ? { ...a, state: 'firing' } : a;
      const { fired, resolved } = transitionsOf(
        [...prev.map(asTold), ...alerts.filter((a) => old.has(a.fp))],
        alerts,
        ended,
        toldAt,
        read.reads.alerts.asOf!
      );
      resolve(resolved, ended, now);
      for (const a of fired) {
        const group = groups.get(a.name) ?? { since: now, keys: new Set(), fps: new Set() };
        group.keys.add(alertKey(a));
        groups.set(a.name, group);
      }
      // Several alerts can share a key: the group keeps the fingerprint of each.
      for (const a of alerts) {
        const group = groups.get(a.name);
        if (a.state === 'firing' && group?.keys.has(alertKey(a))) group.fps.add(a.fp);
      }
    }
    prev = alerts;
    for (const [name, group] of groups) {
      if (group.since + GROUP_WAIT_MS > now) continue;
      groups.delete(name);
      flush(name, group, alerts, now);
    }
  }

  /** `answered`: the packs whose list of jobs has answered. */
  function noteJobs(jobs: ActionJob[], answered: PackId[], now: number) {
    const over = jobs.filter((j) => j.state !== 'running');
    for (const job of over) {
      const before = ended.get(job.pack);
      // The jobs over at the first answer of their pack ended before it: no notification.
      if (before === undefined || before.has(job.id)) continue;
      push(notifications, jobNotification(`notification/${next++}`, now, job), caps.notifications);
    }
    // Only the jobs the snapshot still lists need to be remembered.
    for (const pack of answered) {
      ended.set(pack, new Set(over.filter((j) => j.pack === pack).map((j) => j.id)));
    }
  }

  function pushServices(service: ServiceNews, body: string, now: number) {
    const notification: Notification = {
      id: `notification/${next++}`,
      ts: now,
      kind: 'service',
      tone: service.state === 'back' ? 'ok' : 'err',
      title: servicesTitle(service),
      body,
      job: null,
      service,
      count: 0,
      href: '/',
    };
    push(notifications, notification, caps.notifications);
  }

  /**
   * Whether a service told of as down answers again: one of the reads that fell silent does, and none
   * is still silent. One that refuses since is there, but a refusal alone ends nothing. null once the
   * role has dropped them all: there is nothing more to say.
   */
  function isBack({ failures }: DownService, reads: Site['reads']): boolean | null {
    const left = [...failures.keys()]
      .map((read) => reads[read])
      .filter(({ asOf, failure }) => asOf !== null || failure !== null);
    if (left.length === 0) return null;
    const isSilent = left.some(({ failure }) => failure !== null && isSilence(failure.kind));
    return !isSilent && left.some(({ failure }) => failure === null);
  }

  /** A service told of as down, with the reads of it that are silent now. */
  function stillDown(before: DownService, silent: ReadId[], reads: Site['reads'], now: number) {
    const textOf = (read: ReadId) => `${reads[read].failure!.since} ${reads[read].failure!.count}`;
    const failed = silent.filter((read) => before.failures.get(read) !== textOf(read));
    if (failed.length === 0) return before;
    // After a time when nobody asked, a read dates its failure anew (live/poller.ts), each its own.
    const anew = Math.min(...failed.map((read) => silentSince(reads[read].failure!)!));
    return {
      since: now - before.failedAt > UNASKED_MS ? anew : before.since,
      failedAt: now,
      failures: new Map([...before.failures, ...failed.map((r) => [r, textOf(r)] as const)]),
    };
  }

  /**
   * One line for the services that fall silent together, and one for those that answer again: the
   * banner's rule (outages.ts), and only of the reads that have answered once. A service that refuses
   * answers, and has the banner alone, as has one whose silence may be of BBUI.
   */
  function noteServices({ sources, reads }: Omit<Site, 'bbui'>, now: number) {
    const outages = new Map(outagesOf({ sources, reads }).map((outage) => [outage.id, outage]));
    const silent: SourceId[] = [];
    let isUnreadable = false;
    const back = new Map<SourceId, DownService>();
    for (const { id } of SOURCE_NAMES) {
      const before = down.get(id);
      const ends = before === undefined ? false : isBack(before, reads);
      if (ends !== false) down.delete(id);
      if (before !== undefined && ends === true) back.set(id, before);
      const outage = outages.get(id);
      if (outage === undefined || outage.answers) continue;
      const quiet = SERVICE_READS[id].filter((read) => {
        const { asOf, failure } = reads[read];
        if (asOf === null || failure === null) return false;
        return isQuiet(failure) && silentSince(failure) !== null;
      });
      if (quiet.length === 0) continue;
      const told = down.get(id);
      if (told === undefined) {
        silent.push(id);
        isUnreadable ||= quiet.some((read) => reads[read].failure!.kind === 'unreadable');
      }
      // With no failure yet, so that the first ones date it.
      const start = { since: Infinity, failedAt: -Infinity, failures: new Map<ReadId, string>() };
      down.set(id, stillDown(told ?? start, quiet, reads, now));
    }
    if (back.size > 0) {
      const body = lengthOf([...back.values()], now);
      pushServices({ ids: [...back.keys()], state: 'back' }, body, now);
    }
    if (silent.length > 0) {
      const state = isUnreadable ? 'unreadable' : 'silent';
      pushServices({ ids: silent, state }, costOf(silent), now);
    }
  }

  /**
   * One line when BBUI itself stops answering, and one when it answers again: nothing is known of the
   * services in between. None for a page that it has given nothing yet.
   */
  function noteBbui({ bbui, reads }: Site, now: number) {
    const tell = (tone: Notification['tone'], title: string, body: string) => {
      const id = `notification/${next++}`;
      const nothing = { job: null, service: null, count: 0, href: null };
      push(
        notifications,
        { id, ts: now, kind: 'bbui', tone, title, body, ...nothing },
        caps.notifications
      );
    };
    if (bbui === null) {
      if (bbuiDown === null) return;
      const given = bbuiDown.onlyErrors ? 'of errors' : undefined;
      tell('ok', 'BBUI answers again', lengthOf([bbuiDown], now, given));
    } else if (bbuiDown === null) {
      if (Object.values(reads).every(({ asOf }) => asOf === null)) return;
      const title = bbui.onlyErrors ? 'BBUI gives only errors' : 'BBUI does not answer';
      tell('err', title, 'The page shows what it read before.');
    }
    bbuiDown = bbui;
  }

  // Each starts with its own first answer: an empty list before it says nothing.
  function note(read: Observed, site: Site = read): void {
    const { now, reads, actions } = read;
    if (reads.alerts.asOf !== null) noteAlerts(read, now);
    const answered: PackId[] = [
      // It has no list of jobs on a real site: only the demo's are here, from the first snapshot.
      'supervision',
      ...(reads.operationJobs.asOf === null ? [] : (['operation'] as const)),
      ...(reads.slurmJobs.asOf === null ? [] : (['slurm'] as const)),
    ];
    noteJobs(actions, answered, now);
    noteBbui(site, now);
    noteServices(site, now);
  }

  function observe(s: Snapshot, site?: Site): Snapshot {
    note(s, site);
    const lines = s.events.filter((e) => e.audit !== undefined).sort(byNewest);
    const others = s.events.filter((e) => e.audit === undefined);
    const events = [...others, ...alertEvents].sort(byNewest).slice(0, caps.events);
    return {
      ...s,
      events: [...events, ...lines.slice(0, LOG_QUERY_LIMIT)].sort(byNewest),
      auditCut: s.auditCut || lines.length > LOG_QUERY_LIMIT,
      notifications: [...notifications],
    };
  }

  /** Whether the wait of a group has ended: the next snapshot notifies it. */
  const due = (now: number) =>
    [...groups.values()].some((group) => group.since + GROUP_WAIT_MS <= now);

  return { observe, note, due };
}
