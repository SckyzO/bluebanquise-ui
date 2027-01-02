// The board (`GET /api/v1/board`): what one user reads of the store, built from its records alone.
// A viewer gets no free text.
import { isOwnActionName } from '../data/actionNames';
import { isReturn, isStart } from '../data/journalKinds';
import { fold } from '../data/nodeset';
import { isLivePlan } from '../data/plans';
import type { Identity } from '../data/source';
import { onOneLine } from '../data/validate';
import type { BbuiBoard, BbuiBoardEntry, BbuiPlan } from '../data/wire';
import type { StoreClaim } from './claims';
import type { StoreEntry } from './entries';
import { inPlanOrder, PLAN_USER, type StorePlan } from './plans';
import { readsText } from './roles';

/** A time as the wire gives it: ISO 8601, in UTC. */
export const iso = (at: number) => new Date(at).toISOString();

/** What BBUI writes of a plan that did not start: when its step was due, then at its end. */
const isUnstarted = ({ kind, action, by }: StoreEntry) =>
  kind === 'plan' && (action === 'not started' || (action === 'cancelled' && by === PLAN_USER));

const DAY = 86_400_000;
// The board's horizon: an item's last update, and the oldest return it lists.
const WEEK = 7 * DAY;

/** News is what was written after this time: the last visit, or 24 hours ago with none. */
export const newsFrom = (visit: number | null, now: number): number => visit ?? now - DAY;

/** How many notes were written, and how many maintenances started. */
export interface News {
  notes: number;
  maintenances: number;
}

/**
 * What others than `user` wrote after `from`: their own writes are not news to them. A database
 * counts the same itself (`newsSince`): a last visit may be months old.
 */
export function newsOf(entries: readonly StoreEntry[], from: number, user: string): News {
  const news = entries.filter((e) => e.at > from && e.by !== user);
  return {
    notes: news.filter((e) => e.kind === 'note').length,
    maintenances: news.filter((e) => isStart(e.action)).length,
  };
}

/**
 * The time from which a board reads the store's entries. The titles of its returns may need older
 * ones: `oldestTimeOut` says from when.
 */
export const boardFrom = (now: number): number => now - WEEK;

/** The time from which a board has the plans that are over. */
export const plansFrom = (now: number): number => now - WEEK;

// The returns the board lists: since the earlier of today and the start of the news, 7 days at most.
function returnsOf(
  entries: readonly StoreEntry[],
  visit: number | null,
  today: number,
  now: number
): StoreEntry[] {
  const from = Math.max(Math.min(today, newsFrom(visit, now)), now - WEEK);
  return entries.filter((e) => e.at >= from && isReturn(e.action));
}

/**
 * The oldest time out among the returns a board lists, null when none is known: their titles are in
 * the entries written since then.
 */
export function oldestTimeOut(
  entries: readonly StoreEntry[],
  visit: number | null,
  today: number,
  now: number
): number | null {
  const times = returnsOf(entries, visit, today, now)
    .map((e) => e.outSince ?? null)
    .filter((at) => at !== null);
  return times.length === 0 ? null : Math.min(...times);
}

// Whether some host of `a` is in `b`.
const meets = (a: readonly string[], b: ReadonlySet<string>) => a.some((name) => b.has(name));

/**
 * What a return is titled: the newest logbook entry on its nodes written while they were out,
 * else the newest note of that time, else its own text. One whose text was removed titles nothing.
 * With no time out known, nothing is known to have been written while they were out: its own text.
 */
function titleOf(entries: readonly StoreEntry[], back: StoreEntry): string {
  const { outSince } = back;
  if (outSince === undefined || outSince === null) return back.text;
  const hosts = new Set(back.hosts);
  let note: StoreEntry | undefined;
  // Newest first: the first one found is the newest, and none older than the time out counts. A board
  // may have months of entries, when another node was out for that long.
  for (const e of entries) {
    if (e.at < outSince) break;
    if (e.kind !== 'logbook' && e.kind !== 'note') continue;
    if (e.at > back.at || e.removed !== undefined || !meets(e.hosts, hosts)) continue;
    if (e.kind === 'logbook') return onOneLine(e.text);
    note ??= e;
  }
  // A title is one line, and prefills the reason of an action, which is one too.
  return onOneLine((note ?? back).text);
}

const foldSome = (names: readonly string[]) => (names.length === 0 ? null : fold([...names]));

/** A plan as the board gives it, with what its steps did so far. */
export function planToWire(p: StorePlan, canRead: boolean): BbuiPlan {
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
    held: foldSome(p.held),
    // In the order of the plan, each node once: two steps can fail on one.
    drained: p.drainRan ? fold(inPlanOrder(p, p.drained)) : null,
    maintained: foldSome(inPlanOrder(p, p.maintained)),
    failed: foldSome(inPlanOrder(p, p.failed)),
  };
}

/** A plan, and when its return began, for a store that keeps it: long after its end, maybe. */
type BoardPlan = StorePlan & { returningAt?: number | null };

/** When a plan was over: its end or its cancel, or its return when that began later. */
function overAt({ state, cancelledAt, endsAt, returningAt }: BoardPlan): number {
  const at = state === 'cancelled' ? (cancelledAt ?? endsAt) : endsAt;
  return Math.max(at, returningAt ?? at);
}

/** What the board reads of the store. */
export interface BoardStore {
  /** Newest first. */
  entries: readonly StoreEntry[];
  /** What others wrote since `newsFrom`. */
  news: News;
  claims: readonly StoreClaim[];
  plans: readonly BoardPlan[];
  /** By user. */
  lastVisit: ReadonlyMap<string, number>;
  /** By `<host>|<cause>`. */
  firstSeen: ReadonlyMap<string, { at: number }>;
  revision: number;
}

/**
 * `GET /api/v1/board?today=<ISO>` for `who`, `today` being midnight in their zone, at `now`.
 * A viewer gets no text, no title, no plan reason and no first-seen key, and no action's
 * name but BBUI's own.
 */
export function buildBoard(
  store: BoardStore,
  who: Identity,
  today: number,
  now: number
): BbuiBoard {
  const { entries, news, claims, lastVisit, firstSeen } = store;
  const canRead = readsText(who.role);
  const visit = lastVisit.get(who.user) ?? null;
  // The events of a claim and of a plan are the store's own words; an action's name is its writer's.
  const readsAction = ({ kind, action }: StoreEntry) =>
    canRead || kind !== 'action' || (action !== null && isOwnActionName(action));
  const toEntry = (e: StoreEntry): BbuiBoardEntry => ({
    id: e.id,
    kind: e.kind,
    hosts: fold(e.hosts),
    action: readsAction(e) ? e.action : null,
    author: e.by,
    created_at: iso(e.at),
    out_since: e.outSince === undefined || e.outSince === null ? null : iso(e.outSince),
    text: canRead && e.removed === undefined ? e.text : null,
  });

  // The entries are newest first: the first one on a host is its last update. An entry is listed
  // with those hosts alone, so a host is given once however many entries cover it. A removal is no
  // update: a note of last week that is cleaned says nothing new of its nodes. Nor is a plan that did
  // not start, or that BBUI cancels at its end for that: it would hide what a person wrote on each.
  const updated = new Set<string>();
  const lastUpdates: BbuiBoardEntry[] = [];
  for (const e of entries) {
    if (e.at < now - WEEK) break;
    if (e.kind === 'removal' || isUnstarted(e)) continue;
    const fresh = e.hosts.filter((name) => !updated.has(name));
    if (fresh.length === 0) continue;
    for (const name of fresh) updated.add(name);
    lastUpdates.push(toEntry({ ...e, hosts: fresh }));
  }

  const back = returnsOf(entries, visit, today, now).map((e) => ({
    ...toEntry(e),
    title: canRead ? titleOf(entries, e) : null,
  }));

  return {
    revision: store.revision,
    claims: claims.map((c) => ({
      id: c.id,
      hosts: fold(c.hosts),
      user: c.by,
      since: iso(c.since),
    })),
    // The scheduled, waiting and running plans, those that still return, and those over since 7 days
    // at most (a cancelled plan keeps its planned end).
    plans: store.plans
      .filter((p) => isLivePlan(p) || p.returning || overAt(p) >= plansFrom(now))
      .map((p) => planToWire(p, canRead)),
    me: { user: who.user, last_visit: visit === null ? null : iso(visit) },
    last_updates: lastUpdates,
    back,
    since_last_visit: news,
    // Its keys carry Slurm reasons: free text.
    first_seen: canRead
      ? Object.fromEntries([...firstSeen].map(([key, seen]) => [key, iso(seen.at)]))
      : {},
  };
}
