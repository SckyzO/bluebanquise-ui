// What Prometheus and Alertmanager hold: the alerts of the world, and the silences. The world
// holds only that; the Firing and Resolved events and the notifications are made from what the
// snapshots show, as the client will make them from the polled data (data/feed.ts).
import { required } from '../data/inventoryFacts';
import { keepEnded, keyOf } from './alertsDay';
import { powered } from './power';
import { uuid } from './rng';
import { supervisionState } from './supervision';
import type { SimAlert, SimSilence, World } from './world';

/** Alertmanager keeps an expired silence for 120 h. */
const SILENCE_RETENTION = 120 * 3600e3;

/** The labels Prometheus gives the alert. */
export function labelsOf(a: SimAlert): Record<string, string> {
  return {
    alertname: a.name,
    severity: a.severity,
    ...(a.host !== null && { host: a.host }),
    ...(a.rack !== undefined && { rack: a.rack }),
  };
}

/** The Alertmanager fingerprint of the alert: FNV-1a 64 of its labels, 16 hex digits. */
export function fingerprint(a: SimAlert): string {
  const labels = labelsOf(a);
  let hash = 0xcbf29ce484222325n;
  for (const name of Object.keys(labels).sort()) {
    for (const byte of new TextEncoder().encode(`${name}\xff${labels[name]}\xff`)) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
    }
  }
  return hash.toString(16).padStart(16, '0');
}

// The alerts the hosts cause now: a host that is off or without power (a rack that lost its power:
// the node itself is gone, not only its BMC), one in error (not in maintenance), one whose BMC does
// not answer. A host that boots raises no NodeDown: a boot ends well before the host-down rules'
// `for` (15 s for the lab's DemoHostDown, 5 min for HostInstanceDown).
function derivedAlerts(w: World, now: number): SimAlert[] {
  const list: SimAlert[] = [];
  for (const h of w.hosts) {
    const name = h.inv.name;
    const base = { host: name, since: now, state: 'firing', derived: true } as const;
    if (!powered(h)) {
      const bmc = h.power.state === 'bmc' ? ', BMC unreachable' : '';
      list.push({
        ...base,
        name: 'NodeDown',
        severity: 'critical',
        rack: required(h.inv.rack, `the rack of ${name}`),
        summary: `${name} is not answering (node_exporter down${bmc})`,
      });
    }
    if (supervisionState(h) === 'error') {
      const failed = Object.keys(h.sup.failed);
      list.push({
        ...base,
        name: 'BlueBanquiseHostError',
        severity: 'critical',
        summary: `${name}: ${failed.length > 0 ? `failed ${failed.join(', ')}` : 'error not acknowledged'}`,
      });
    }
    if (h.power.state === 'bmc') {
      list.push({
        ...base,
        name: 'NodeBMCUnreachable',
        severity: 'warning',
        summary: `BMC of ${name} does not answer`,
      });
    }
  }
  return list;
}

/**
 * A step of the tick: the pending alerts whose time has come fire, the alerts that follow the
 * hosts are added when their cause appears (their `since` is then) and dropped when it goes, and
 * the silences Alertmanager no longer keeps are forgotten.
 */
export function computeAlerts(w: World, now: number): void {
  for (const a of w.alerts) {
    if (a.state === 'pending' && a.fireAt !== undefined && now >= a.fireAt) {
      a.state = 'firing';
      a.since = a.fireAt;
      delete a.fireAt;
    }
  }
  const derived = new Map(derivedAlerts(w, now).map((a) => [keyOf(a), a]));
  const kept: SimAlert[] = [];
  const ended: SimAlert[] = [];
  for (const a of w.alerts) {
    const current = a.derived ? derived.get(keyOf(a)) : a;
    if (current === undefined) {
      ended.push(a);
      continue;
    }
    if (a.derived) {
      a.summary = current.summary;
      derived.delete(keyOf(a));
    }
    kept.push(a);
  }
  w.alerts = [...kept, ...derived.values()];
  keepEnded(w, ended, now);
  w.silences = w.silences.filter((s) => s.endsAt > now - SILENCE_RETENTION);
}

// ─── Silences and inhibition ─────────────────────────────────────────────────────

/** The state of a silence at `now`. */
export function silenceState(s: SimSilence, now: number): 'active' | 'pending' | 'expired' {
  if (s.endsAt <= now) return 'expired';
  return s.startsAt > now ? 'pending' : 'active';
}

const silences = (w: World, a: SimAlert, now: number) =>
  w.silences
    .filter(
      (s) =>
        silenceState(s, now) === 'active' &&
        (s.matchers.alertname === undefined || s.matchers.alertname === a.name) &&
        // A host in the list, never by prefix: Alertmanager anchors the regex of a list.
        (s.matchers.hosts === undefined || (a.host !== null && s.matchers.hosts.includes(a.host)))
    )
    .map((s) => s.id);

// The inhibition rule of the cluster: a firing NodeDown inhibits the other alerts of its host, which only
// repeat that it is.
const INHIBITED = new Set(['BlueBanquiseHostError', 'NodeBMCUnreachable']);

/** What suppresses each firing alert: the silences that match it, the alert that inhibits it. */
export function suppressions(
  w: World,
  now: number
): Map<SimAlert, { silencedBy: string[]; inhibitedBy: string[] }> {
  const down = new Map<string, string>();
  for (const a of w.alerts) {
    if (a.name === 'NodeDown' && a.state === 'firing' && a.host !== null)
      down.set(a.host, fingerprint(a));
  }
  const out = new Map<SimAlert, { silencedBy: string[]; inhibitedBy: string[] }>();
  for (const a of w.alerts) {
    if (a.state !== 'firing') continue;
    const source = a.host !== null && INHIBITED.has(a.name) ? down.get(a.host) : undefined;
    out.set(a, {
      silencedBy: silences(w, a, now),
      inhibitedBy: source === undefined ? [] : [source],
    });
  }
  return out;
}

// ─── Actions ─────────────────────────────────────────────────────────────────────

/**
 * Silences what the matchers say, as Alertmanager does: `alertname` equal, `hosts` one host or a
 * list, a missing one matching any, from now to `endsAt`, with the comment given. Gives the id of
 * the silence. Throws, and changes nothing, for no matcher at all, a `hosts` list that names no
 * node (an empty name is none) whatever the alertname, an `endsAt` that is not a date after now, a
 * blank comment or no user. The comment has no length limit, as in Alertmanager: the dialog's 1000
 * characters are BBUI's.
 */
export function silence(
  w: World,
  s: { alertname?: string; hosts?: string[]; endsAt: number; comment: string },
  user: string
): string {
  if (user.trim() === '') throw new Error('A silence needs a user.');
  const hosts = [...new Set(s.hosts ?? [])].filter((name) => name !== '');
  // Refused, not dropped: the alertname left alone would silence it on every host.
  if (s.hosts !== undefined && hosts.length === 0) {
    throw new Error('A silence on a node list needs a node.');
  }
  const matchers = {
    ...(s.alertname !== undefined && s.alertname !== '' && { alertname: s.alertname }),
    ...(hosts.length > 0 && { hosts }),
  };
  if (Object.keys(matchers).length === 0)
    throw new Error('A silence needs a matcher: alertname or hosts.');
  // Infinity is after now, but no date: the wire could not write it.
  if (!(s.endsAt > w.now) || Number.isNaN(new Date(s.endsAt).getTime())) {
    throw new RangeError(`endsAt must be a date after now, not ${s.endsAt}`);
  }
  if (s.comment.trim() === '') throw new Error('A silence needs a comment.');
  const made: SimSilence = {
    id: uuid(w.rand),
    matchers,
    createdBy: user,
    comment: s.comment,
    startsAt: w.now,
    endsAt: s.endsAt,
    updatedAt: w.now,
  };
  w.silences.unshift(made);
  return made.id;
}

/** Ends a silence now. Throws, and changes nothing, for an unknown silence or an expired one. */
export function expireSilence(w: World, id: string): void {
  const s = w.silences.find((x) => x.id === id);
  if (s === undefined) throw new Error(`No silence has the id ${id}`);
  if (silenceState(s, w.now) === 'expired') throw new Error(`The silence ${id} has expired`);
  s.endsAt = w.now;
  s.updatedAt = w.now;
}
