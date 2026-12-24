// What the client makes of the snapshots it reads: the Firing and Resolved events and the
// notifications. Alertmanager and the packs tell neither, so the simulator and the phase-2
// adapters share this. Time is the time of the snapshot, so it is the same demo every time.
import { jobTitle } from './actionNames';
import type { ActionJob, Alert, ClusterEvent, Notification, PackId, Snapshot } from './model';
import { fold } from './nodeset';
import { byNewest } from './normalize/supervision';
import { alertKey, alertTransitions } from './transitions';

/** Alertmanager `group_wait`: 30 s in the real configuration, shortened so a demo shows grouping. */
export const GROUP_WAIT_MS = 4000;

const TONES: Record<Alert['severity'], Notification['tone']> = {
  critical: 'err',
  warning: 'warn',
  info: 'brand',
};

const hostsOf = (alerts: Alert[]) => alerts.flatMap((a) => (a.host === null ? [] : [a.host]));

/** Alerts of the same name that fired within `GROUP_WAIT_MS` of the first one. */
interface Group {
  since: number;
  keys: Set<string>;
  /** Of the alerts with those keys: the host of an alert, so its key, can change during the wait. */
  fps: Set<string>;
}

function jobNotification(id: string, now: number, job: ActionJob): Notification {
  const ok = job.state === 'success';
  const failed = Object.entries(job.results)
    .filter(([, r]) => !r.ok)
    .map(([name]) => name);
  return {
    id,
    ts: now,
    kind: 'job',
    tone: ok ? 'ok' : 'err',
    title: `${jobTitle(job)} ${ok ? 'done' : 'failed'}`,
    body: ok ? fold(job.hosts) : `failed on ${fold(failed)}`,
    job: job.id,
    href: null,
  };
}

/** The part of a snapshot the feed reads. */
type Observed = Pick<Snapshot, 'now' | 'alerts' | 'actions'> & {
  reads: Pick<Snapshot['reads'], 'alerts' | 'operationJobs' | 'slurmJobs'>;
};

/**
 * The feed of one source. `observe` takes each new snapshot, in order, and gives it back with the
 * alert events merged into `events` and the notifications; both are kept within `caps`. `note`
 * takes one that nobody will see, of which only the part the feed reads is made.
 */
export function createFeed(caps: { events: number; notifications: number }) {
  // The alerts of the last read, null until their first answer.
  let prev: Alert[] | null = null;
  const alertEvents: ClusterEvent[] = [];
  const notifications: Notification[] = [];
  const groups = new Map<string, Group>();
  // By pack, from its first answer: the jobs that have ended and were notified, or were over then.
  const ended = new Map<PackId, Set<string>>();
  let next = 1;

  const push = <T>(list: T[], item: T, cap: number) => {
    list.unshift(item);
    if (list.length > cap) list.length = cap;
  };

  function resolve(resolved: Alert[], now: number) {
    const byName = new Map<string, string[]>();
    for (const a of resolved) {
      byName.set(a.name, [...(byName.get(a.name) ?? []), a.host ?? '']);
    }
    for (const [name, list] of byName) {
      const hosts = list.filter((h) => h !== '');
      push(
        alertEvents,
        {
          id: `alertmanager/${next++}`,
          ts: now,
          host: hosts.length === 1 ? hosts[0] : null,
          src: 'alertmanager',
          kind: 'Resolved',
          text: `${name} resolved${hosts.length > 0 ? ` on ${fold(hosts)}` : ''}`,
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
    const hosts = hostsOf(firing);
    const many = firing.length > 1;
    push(
      alertEvents,
      {
        id: `alertmanager/${next++}`,
        ts: now,
        host: !many && a.host !== null ? a.host : null,
        src: 'alertmanager',
        kind: 'Firing',
        text: many
          ? `${name} × ${firing.length}${hosts.length > 0 ? ` on ${fold(hosts)}` : ''}, one notification`
          : `${name}${a.summary !== '' ? `: ${a.summary}` : ''}`,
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
          ? `Grouped by Alertmanager${a.rack !== undefined ? ` (rack="${a.rack}")` : ''}${hosts.length > 0 ? `: ${fold(hosts)}` : ''}`
          : a.summary,
        job: null,
        href: many || a.host === null ? '/alerts' : `/hosts/${a.host}`,
      },
      caps.notifications
    );
  }

  function noteAlerts(alerts: Alert[], now: number) {
    // The alerts of the first answer fired before it: no event, no notification.
    if (prev !== null) {
      const { fired, resolved } = alertTransitions(prev, alerts);
      resolve(resolved, now);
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

  // Each starts with its own first answer: an empty list before it says nothing.
  function note({ now, reads, alerts, actions }: Observed): void {
    if (reads.alerts.asOf !== null) noteAlerts(alerts, now);
    const answered: PackId[] = [
      // It has no list of jobs on a real site: only the demo's are here, from the first snapshot.
      'supervision',
      ...(reads.operationJobs.asOf === null ? [] : (['operation'] as const)),
      ...(reads.slurmJobs.asOf === null ? [] : (['slurm'] as const)),
    ];
    noteJobs(actions, answered, now);
  }

  function observe(s: Snapshot): Snapshot {
    note(s);
    return {
      ...s,
      events: [...s.events, ...alertEvents].sort(byNewest).slice(0, caps.events),
      notifications: [...notifications],
    };
  }

  /** Whether the wait of a group has ended: the next snapshot notifies it. */
  const due = (now: number) =>
    [...groups.values()].some((group) => group.since + GROUP_WAIT_MS <= now);

  return { observe, note, due };
}
