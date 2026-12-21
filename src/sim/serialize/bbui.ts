// BBUI's store in its wire format: `GET /api/v1/hosts/<host>`, `GET /api/v1/board` and
// `GET /api/v1/journal`.
import { chipOf, isReturn, isStart } from '../../data/journalKinds';
import type { JournalQuery } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { Identity } from '../../data/source';
import type {
  BbuiBoard,
  BbuiBoardEntry,
  BbuiHostRecord,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiThread,
  BbuiPlan,
} from '../../data/wire';
import type { StoreClaim } from '../../store/claims';
import type { StoreEntry } from '../../store/entries';
import type { StorePlan } from '../../store/plans';
import { readsText } from '../../store/roles';
import { claimOf } from '../bbui';
import { host, type World } from '../world';

// The board (`GET /api/v1/board`): what one user reads of the store, built from its records alone.
// A viewer gets no free text (Operations spec, section 11).

/** A time as the wire gives it: ISO 8601, in UTC. */
export const iso = (at: number) => new Date(at).toISOString();

const DAY = 86_400_000;
// The board's horizon: an item's last update, and the oldest return it lists.
const WEEK = 7 * DAY;

// Whether some host of `a` is in `b`.
const meets = (a: readonly string[], b: ReadonlySet<string>) => a.some((name) => b.has(name));

/**
 * What a return is titled: the newest logbook entry on its nodes written while they were out,
 * else the newest note of that time, else its own text. With no time out known, nothing is known to
 * have been written while they were out: its own text.
 */
function titleOf(entries: readonly StoreEntry[], back: StoreEntry): string {
  const { outSince } = back;
  if (outSince === undefined || outSince === null) return back.text;
  const hosts = new Set(back.hosts);
  const meanwhile = (kind: StoreEntry['kind']) =>
    // Newest first: the first one found is the newest.
    entries.find(
      (e) => e.kind === kind && outSince <= e.at && e.at <= back.at && meets(e.hosts, hosts)
    );
  return (meanwhile('logbook') ?? meanwhile('note') ?? back).text;
}

// A plan as the board gives it. The worker's own state (the steps it ran, the nodes it drained)
// stays in the store.
function planToWire(p: StorePlan, canRead: boolean): BbuiPlan {
  return {
    id: p.id,
    kind: p.kind,
    hosts: fold(p.hosts),
    reason: canRead ? p.reason : null,
    drain_at: iso(p.drainAt),
    starts_at: iso(p.startsAt),
    ends_at: iso(p.endsAt),
    assignee: p.assignee,
    author: p.by,
    created_at: iso(p.createdAt),
    state: p.state,
    held: p.held.length === 0 ? null : fold(p.held),
  };
}

/** What the board reads of the store. */
export interface BoardStore {
  /** Newest first. */
  entries: readonly StoreEntry[];
  claims: readonly StoreClaim[];
  plans: readonly StorePlan[];
  /** By user. */
  lastVisit: ReadonlyMap<string, number>;
  /** By `<host>|<cause>`. */
  firstSeen: ReadonlyMap<string, { at: number }>;
  revision: number;
}

/**
 * `GET /api/v1/board?today=<ISO>` for `who`, `today` being midnight in their zone, at `now`. A
 * viewer gets no text, no title and no first-seen key (Operations spec, section 11).
 */
export function buildBoard(
  store: BoardStore,
  who: Identity,
  today: number,
  now: number
): BbuiBoard {
  const { entries, claims, lastVisit, firstSeen } = store;
  const canRead = readsText(who.role);
  const visit = lastVisit.get(who.user) ?? null;
  const toEntry = (e: StoreEntry): BbuiBoardEntry => ({
    id: e.id,
    kind: e.kind,
    hosts: fold(e.hosts),
    action: e.action,
    author: e.by,
    created_at: iso(e.at),
    out_since: e.outSince === undefined || e.outSince === null ? null : iso(e.outSince),
    text: canRead ? e.text : null,
  });

  // The entries are newest first: the first one on a host is its last update. One wire entry
  // however many hosts it is the last update of: a note on a group holds 400.
  const lastUpdates = new Map<string, BbuiBoardEntry>();
  for (const e of entries) {
    if (e.at < now - WEEK) break;
    const fresh = e.hosts.filter((name) => !lastUpdates.has(name));
    if (fresh.length === 0) continue;
    const wire = toEntry(e);
    for (const name of fresh) lastUpdates.set(name, wire);
  }

  const backFrom = Math.max(Math.min(today, visit ?? now - DAY), now - WEEK);
  const back = entries
    .filter((e) => e.at >= backFrom && isReturn(e.action))
    .map((e) => ({ ...toEntry(e), title: canRead ? titleOf(entries, e) : null }));

  // News is what others wrote after the visit: my own writes are not news to me.
  const newsFrom = visit ?? now - DAY;
  const news = entries.filter((e) => e.at > newsFrom && e.by !== who.user);

  return {
    revision: store.revision,
    claims: claims.map((c) => ({
      id: c.id,
      hosts: fold(c.hosts),
      user: c.by,
      since: iso(c.since),
    })),
    // The scheduled and running plans, and those that ended or were held in the last 7 days, or
    // were cancelled in them (a cancelled plan keeps its planned end).
    plans: store.plans
      .filter(
        (p) =>
          p.state === 'scheduled' ||
          p.state === 'running' ||
          (p.state === 'cancelled' ? (p.cancelledAt ?? p.endsAt) : p.endsAt) >= now - WEEK
      )
      .map((p) => planToWire(p, canRead)),
    me: { user: who.user, last_visit: visit === null ? null : iso(visit) },
    last_updates: Object.fromEntries(lastUpdates),
    back,
    since_last_visit: {
      notes: news.filter((e) => e.kind === 'note').length,
      maintenances: news.filter((e) => isStart(e.action)).length,
    },
    // Its keys carry Slurm reasons: free text.
    first_seen: canRead
      ? Object.fromEntries([...firstSeen].map(([key, seen]) => [key, iso(seen.at)]))
      : {},
  };
}

/**
 * What the store keeps about a host, newest first: the notes whose set holds it, its logbook and
 * the claim that holds it. Throws for a host the inventory lacks.
 */
export function bbuiHost(w: World, name: string): BbuiHostRecord {
  host(w, name);
  const claim = claimOf(w, name);
  const on = (kind: StoreEntry['kind']) =>
    w.bbui.entries.filter((e) => e.kind === kind && e.hosts.includes(name));
  return {
    host: name,
    notes: on('note').map((n) => ({
      id: n.id,
      hosts: fold(n.hosts),
      text: n.text,
      author: n.by,
      created_at: iso(n.at),
    })),
    claim: claim === undefined ? null : { user: claim.by, since: iso(claim.since) },
    logbook: on('logbook').map((e) => ({
      id: e.id,
      text: e.text,
      part: e.part,
      serial: e.serial,
      ticket: e.ticket,
      author: e.by,
      created_at: iso(e.at),
    })),
  };
}

/** The board of the world's store for `who`, at the world's clock. */
export function boardOf(w: World, who: Identity, today: number): BbuiBoard {
  return buildBoard(w.bbui, who, today, w.now);
}

const toWire = (e: StoreEntry): BbuiJournalEntry => ({
  id: e.id,
  kind: e.kind,
  hosts: fold(e.hosts),
  action: e.action,
  text: e.text,
  part: e.part,
  serial: e.serial,
  ticket: e.ticket,
  plan: e.plan ?? null,
  ...(e.batches === undefined ? {} : { batches: e.batches }),
  author: e.by,
  created_at: iso(e.at),
});

/**
 * The store's answer to the Journal tab, from its entries, newest first. The text is looked for in
 * the action, text, part, serial, ticket and author, in any case, and a node name finds the entries whose
 * set holds it; the hosts filter keeps an entry whose set holds one of them. The authors are those
 * of the window, whatever the other filters: the Person filter's options.
 */
export function journalPage(entries: readonly StoreEntry[], q: JournalQuery): BbuiJournalPage {
  const text = q.text.trim().toLowerCase();
  const said = (e: StoreEntry) =>
    [e.action, e.text, e.part, e.serial, e.ticket, e.by].some((f) =>
      f?.toLowerCase().includes(text)
    ) || e.hosts.some((h) => h.toLowerCase() === text);
  // A group sends about 400 hosts: one lookup per entry host, not a scan of the list per entry.
  const wanted = new Set(q.hosts);
  const within = entries.filter((e) => q.since <= e.at);
  const found = within.filter(
    (e) =>
      (q.chip === null || chipOf(e.kind, e.action) === q.chip) &&
      (q.by === null || e.by === q.by) &&
      (q.plan === null || e.plan === q.plan) &&
      (wanted.size === 0 || e.hosts.some((h) => wanted.has(h))) &&
      (text === '' || said(e))
  );
  return {
    entries: found.slice(q.offset, q.offset + q.limit).map(toWire),
    total: found.length,
    authors: [...new Set(within.map((e) => e.by))].sort(),
  };
}

/** The most entries a thread holds. */
const THREAD_LIMIT = 200;

/**
 * The thread of an issue: the entries since then whose set holds one of the hosts (an action on
 * no host is in no thread), the 200 newest, given oldest first. `more` when the window held more.
 * The entries come newest first, as the world keeps them.
 */
export function threadOf(
  entries: readonly StoreEntry[],
  hosts: string[],
  since: number
): BbuiThread {
  const wanted = new Set(hosts);
  const found = entries.filter((e) => since <= e.at && e.hosts.some((h) => wanted.has(h)));
  return {
    entries: found.slice(0, THREAD_LIMIT).reverse().map(toWire),
    more: found.length > THREAD_LIMIT,
  };
}
