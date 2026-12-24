// BBUI's own store, as the world plays its backend: one list of entries (the notes, the logbook,
// the records of actions, the claim events and the plans' steps: the journal), the claims, the last
// visits, the first-seen times and the silence links, and the worker that ends claims and linked
// silences. Times come from the world clock, ids from one counter. The plans and their worker are
// planner.ts's, which writes through `write`.
import { EXPIRE_SILENCE } from '../data/actionNames';
import { fold } from '../data/nodeset';
import { holdsClaim } from '../data/production';
import { isStale } from '../data/rules';
import type { ActionRecord } from '../data/runAction';
import type { BbuiLogbookPost } from '../data/wire';
import {
  checkActionRecord,
  checkClaim,
  checkFirstSeen,
  checkNote,
  checkRelease,
  checkSilenceLink,
  logbookFields,
  needUser,
} from '../store/checks';
import { endedClaims, leave, releaseOf, takeOf, type StoreClaim } from '../store/claims';
import { ENTRY_PREFIX, type StoreEntry } from '../store/entries';
import { StoreError } from '../store/errors';
import { expireSilence, silenceState } from './alerts';
import { notResponding } from './slurm';
import { supervisionState } from './supervision';
import { host, type SimHost, type Step, type World } from './world';

/** A silence set until the maintenance of its nodes ends: the worker expires it then. */
export interface SimSilenceLink {
  silence: string;
  hosts: string[];
}

/** The store's `known` on the world: the hosts of its inventory. */
export const known = (w: World) => (name: string) => w.byName.has(name);

/**
 * Writes an entry under the store's next id, in its place by time (a tie goes to the higher id), so
 * the list stays newest first; past `caps.store` the oldest goes. Every write moves the revision.
 * The store's own writers check what they write first: this one checks nothing.
 */
export function write(w: World, entry: Omit<StoreEntry, 'id'>): StoreEntry {
  const made: StoreEntry = { id: `${ENTRY_PREFIX[entry.kind]}-${w.bbui.nextId++}`, ...entry };
  const { entries } = w.bbui;
  const place = entries.findIndex((e) => e.at <= made.at);
  entries.splice(place === -1 ? entries.length : place, 0, made);
  if (entries.length > w.caps.store) entries.length = w.caps.store;
  w.bbui.revision++;
  return made;
}

const NO_FIELDS = { part: null, serial: null, ticket: null } as const;

/**
 * Adds a note on hosts, one entry for all of them. Throws, and changes nothing, for no host, an unknown host,
 * an empty user or a text that is not one line of 1 to `STORE_TEXT_MAX` characters.
 */
export function addNote(
  w: World,
  hosts: string[],
  text: string,
  user: string,
  at = w.now
): StoreEntry {
  checkNote(hosts, text, user, known(w));
  return write(w, {
    kind: 'note',
    hosts: [...hosts],
    action: null,
    text: text.trim(),
    ...NO_FIELDS,
    by: user,
    at,
  });
}

/**
 * Adds a logbook entry to a host, as `addNote` does. The text is required; a part, serial or
 * ticket is one line of at most `LOGBOOK_FIELD_MAX` characters, and a blank one is stored as null.
 * Throws, and changes nothing, for an unknown host, an empty user or a refused field, with a
 * message that names the field (`validateLogbookField`).
 */
export function addLogbookEntry(
  w: World,
  name: string,
  entry: BbuiLogbookPost,
  user: string,
  at = w.now
): StoreEntry {
  const fields = logbookFields(name, entry, user, known(w));
  return write(w, {
    kind: 'logbook',
    hosts: [name],
    action: null,
    ...fields,
    by: user,
    at,
  });
}

/**
 * Records an action sent through BBUI. The text is the reason, one line of at most
 * `STORE_TEXT_MAX` characters, or empty for an action that asked none; no host is a silence with no
 * host matcher. Kept as `checkActionRecord` gives it; throws, and changes nothing, for what it refuses.
 */
export function recordAction(w: World, record: ActionRecord, user: string, at = w.now): StoreEntry {
  const kept = checkActionRecord(record, user, w.now, known(w));
  return write(w, {
    kind: 'action',
    hosts: [...kept.hosts],
    action: kept.action,
    text: kept.text,
    ...NO_FIELDS,
    by: user,
    at,
    // Only the records that carry it: the others' entries keep their shape.
    ...(kept.outSince === undefined ? {} : { outSince: kept.outSince }),
    ...(kept.batches === undefined ? {} : { batches: kept.batches }),
  });
}

const claimEvent = (hosts: string[], action: string, text: string, by: string, at: number) => ({
  kind: 'claim' as const,
  hosts: [...hosts],
  action,
  text,
  ...NO_FIELDS,
  by,
  at,
});

/** The claim that holds the host, if any: a host is in one claim at most. */
export function claimOf(w: World, name: string): StoreClaim | undefined {
  return w.bbui.claims.find((c) => c.hosts.includes(name));
}

/**
 * The user takes the hosts nobody holds, and with `takeOver` the other users' too, out of their
 * claims: one new claim, and one entry, `take`, or `take over` when it took a host from someone.
 * The user's own hosts stay in their claim, so with nothing to take it writes nothing. Gives the
 * hosts taken. Throws, and changes nothing, for an unknown host or an empty user.
 */
export function claimHosts(
  w: World,
  hosts: string[],
  user: string,
  takeOver: boolean,
  at = w.now
): string[] {
  checkClaim(hosts, user, known(w));
  const take = takeOf(w.bbui.claims, hosts, user, takeOver);
  if (take === null) return [];
  w.bbui.claims = leave(w.bbui.claims, take.hosts);
  w.bbui.claims.push({ id: `c-${w.bbui.nextId++}`, hosts: take.hosts, by: user, since: at });
  write(w, claimEvent(take.hosts, take.action, '', user, at));
  return [...take.hosts];
}

/**
 * The user lets go of their hosts among these, and writes `release`; the other hosts stay as they
 * are. Throws, and changes nothing, for an unknown host, or when the user holds none of them.
 */
export function releaseHosts(w: World, hosts: string[], user: string): void {
  checkRelease(hosts, user, known(w));
  const mine = releaseOf(w.bbui.claims, hosts, user);
  w.bbui.claims = leave(w.bbui.claims, mine);
  write(w, claimEvent(mine, 'release', '', user, w.now));
}

/**
 * A host is clear when the packs that judge it vouch for it, fresh: Supervision probed it, its last
 * pass is not stale, and it is not in error or maintenance; a Slurm node is idle, mixed or allocated
 * and responds (no `*`), from a Slurm read that is not stale; and no alert fires on it, silenced,
 * inhibited or neither: a silence mutes the alert, not the problem, and Now keeps its item. A
 * pending alert does not fire yet. A stale Slurm holds its own nodes only. Operation does not count,
 * as for the host page's production state: a host powered off fails its SSH check, so Supervision
 * says it.
 * The worker's rule of the store design, section 7.
 */
function clear(w: World, h: SimHost, alerting: ReadonlySet<string>): boolean {
  const { supervision, slurm } = w.packs;
  // A host Supervision never probed is one no pack vouches for.
  if (supervisionState(h) !== 'ok' || isStale(h.sup.last, supervision.refresh, w.now)) return false;
  if (h.slurm !== null) {
    if (isStale(slurm.asOf, slurm.refresh, w.now)) return false;
    // A node that is down does not respond either.
    if (h.slurm.drain || notResponding(w, h)) return false;
  }
  return !alerting.has(h.inv.name);
}

/**
 * `POST /api/v1/silence-links`: the store expires the silence once none of these hosts is in
 * maintenance. Throws, and changes nothing, for no host, an unknown host or an unknown silence. It
 * moves no revision: the board shows no link.
 */
export function linkSilence(w: World, silenceId: string, hosts: string[]): void {
  checkSilenceLink(hosts, known(w));
  if (!w.silences.some((s) => s.id === silenceId)) {
    throw new StoreError('unknown', `No silence has the id ${silenceId}`);
  }
  w.bbui.silenceLinks.push({ silence: silenceId, hosts: [...new Set(hosts)] });
}

// The worker's part for the links: a linked silence that has not ended is expired once none of its
// hosts is in maintenance, with an `Expire silence` entry by `bbui`, and its link goes. A link whose
// silence ended (by hand, or at its 7-day end) or that Alertmanager no longer keeps goes with no
// entry: nothing is left to expire.
function endLinkedSilences(w: World): void {
  if (w.bbui.silenceLinks.length === 0) return;
  const kept: SimSilenceLink[] = [];
  for (const link of w.bbui.silenceLinks) {
    const s = w.silences.find((x) => x.id === link.silence);
    if (s === undefined || silenceState(s, w.now) === 'expired') continue;
    if (link.hosts.some((name) => host(w, name).sup.maintenance !== null)) {
      kept.push(link);
      continue;
    }
    expireSilence(w, s.id);
    write(w, {
      kind: 'action',
      hosts: [...link.hosts],
      action: EXPIRE_SILENCE,
      text: `Silence expired: the maintenance of ${fold(link.hosts)} ended`,
      ...NO_FIELDS,
      by: 'bbui',
      at: w.now,
    });
  }
  w.bbui.silenceLinks = kept;
}

/**
 * The store's worker, the last step of a tick. A linked silence ends once none of its hosts is in
 * maintenance, claims or not. A claim ends once every host it holds is clear, and the store writes
 * the end, `ended` by `bbui`. One host clear is not enough: the claim holds the nodes taken
 * together. A new problem on a host then starts with no claim. Draws no random number.
 */
export const bbuiWorker: Step = (w) => {
  endLinkedSilences(w);
  if (w.bbui.claims.length === 0) return;
  const alerting = new Set<string>();
  for (const alert of w.alerts) {
    if (holdsClaim(alert) && alert.host !== null) alerting.add(alert.host);
  }
  const ended = new Set(endedClaims(w.bbui.claims, (name) => clear(w, host(w, name), alerting)));
  if (ended.size === 0) return;
  w.bbui.claims = w.bbui.claims.filter((c) => !ended.has(c));
  for (const c of ended) {
    write(w, claimEvent(c.hosts, 'ended', 'Back in production', 'bbui', w.now));
  }
};

/**
 * The user has read what is new: their last visit is `at`, which it gives back. It writes no entry,
 * but moves the revision: the board's windows start from the visit.
 */
export function markRead(w: World, user: string, at = w.now): number {
  needUser(user, 'A visit');
  w.bbui.lastVisit.set(user, at);
  w.bbui.revision++;
  return at;
}

// A first-seen key not sent for this long goes (store design, section 10).
const FIRST_SEEN_KEPT = 86_400_000;

/**
 * A UI reports the signals it shows that have no time of their own, `<host>|<cause>`: a key the
 * store holds keeps its time, a new one takes `at`, or now when a client's clock is ahead. A key
 * goes a day after it was last sent, not at once: a UI whose pack went stale sends none, and the
 * times must not start over when the pack comes back. The revision moves only when a key comes or
 * goes, as the board shows the times alone. Throws, and changes nothing, for a time or a key
 * `checkFirstSeen` refuses. Who may report is the caller's to check (src/sim/store.ts), as for the
 * other writes.
 */
export function reportFirstSeen(w: World, at: number, keys: string[]): void {
  checkFirstSeen(at, keys);
  const { firstSeen } = w.bbui;
  let changed = false;
  for (const [key, seen] of firstSeen) {
    if (w.now - seen.lastSent < FIRST_SEEN_KEPT) continue;
    firstSeen.delete(key);
    changed = true;
  }
  for (const key of keys) {
    const seen = firstSeen.get(key);
    if (seen !== undefined) {
      seen.lastSent = w.now;
    } else {
      firstSeen.set(key, { at: Math.min(at, w.now), lastSent: w.now });
      changed = true;
    }
  }
  if (changed) w.bbui.revision++;
}
