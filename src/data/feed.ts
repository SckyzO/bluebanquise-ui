// What the client makes of the snapshots it reads: the Firing and Resolved events and the
// notifications. Alertmanager and the packs tell neither, so the simulator and the phase-2
// adapters share this. Time is the time of the snapshot, so it is the same demo every time.
import { jobTitle } from './actionNames';
import type { ActionJob, Alert, ClusterEvent, Notification, Snapshot } from './model';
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
type Observed = Pick<Snapshot, 'now' | 'alerts' | 'actions'>;

/**
 * The feed of one source. `observe` takes each new snapshot, in order, and gives it back with the
 * alert events merged into `events` and the notifications; both are kept within `caps`. `note`
 * takes one that nobody will see, of which only the part the feed reads is made.
 */
export function createFeed(caps: { events: number; notifications: number }) {
  let prev: Alert[] | null = null;
  const alertEvents: ClusterEvent[] = [];
  const notifications: Notification[] = [];
  const groups = new Map<string, Group>();
  // Jobs that have ended and were notified (or were over before the first read).
  let ended = new Set<string>();
  let first = true;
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
      (a) => a.name === name && a.state === 'firing' && group.keys.has(alertKey(a))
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
          : `${name}: ${a.summary}`,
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
          ? `Grouped by Alertmanager${a.rack !== undefined ? ` (rack="${a.rack}")` : ''}: ${fold(hosts)}`
          : a.summary,
        job: null,
        href: many || a.host === null ? '/alerts' : `/hosts/${a.host}`,
      },
      caps.notifications
    );
  }

  function note(s: Observed): void {
    // The alerts and jobs of the first read were there before the demo: no event, no notification.
    if (prev !== null) {
      const { fired, resolved } = alertTransitions(prev, s.alerts);
      resolve(resolved, s.now);
      for (const a of fired) {
        const group = groups.get(a.name) ?? { since: s.now, keys: new Set<string>() };
        group.keys.add(alertKey(a));
        groups.set(a.name, group);
      }
    }
    prev = s.alerts;
    for (const [name, group] of groups) {
      if (group.since + GROUP_WAIT_MS > s.now) continue;
      groups.delete(name);
      flush(name, group, s.alerts, s.now);
    }

    for (const job of s.actions) {
      if (job.state === 'running' || ended.has(job.id)) continue;
      if (!first)
        push(
          notifications,
          jobNotification(`notification/${next++}`, s.now, job),
          caps.notifications
        );
    }
    // Only the jobs the snapshot still lists need to be remembered.
    ended = new Set(s.actions.filter((j) => j.state !== 'running').map((j) => j.id));
    first = false;
  }

  function observe(s: Snapshot): Snapshot {
    note(s);
    return {
      ...s,
      events: [...s.events, ...alertEvents].sort(byNewest).slice(0, caps.events),
      notifications: [...notifications],
    };
  }

  return { observe, note };
}
