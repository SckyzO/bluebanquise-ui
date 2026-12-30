// BBUI's own store: the wire records of a host, the journal and the board, as the model reads them.
import type {
  Board,
  BoardEntry,
  Claim,
  HostStore,
  JournalEntry,
  JournalPage,
  JournalThread,
  Plan,
  PlanRunner,
  Removed,
} from '../model';
import { expand, NodesetError } from '../nodeset';
import type {
  BbuiBoard,
  BbuiBoardEntry,
  BbuiHostRecord,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiPlan,
  BbuiRedacted,
  BbuiStatus,
  BbuiThread,
} from '../wire';

// The nodes of a wire node set: none for an empty one (an action on no host), null for a set that
// does not expand.
function nodesOf(set: string): string[] | null {
  if (set === '') return [];
  try {
    return expand(set);
  } catch (e) {
    if (e instanceof NodesetError) return null;
    throw e;
  }
}

// Who removed the text of an entry written at `writtenAt`: at that time, when its own does not parse.
// The text has gone all the same.
function removedOf(wire: BbuiRedacted | null, writtenAt: number): Removed | null {
  if (!wire) return null;
  return { by: wire.by, at: msOf(wire.at) ?? writtenAt, reason: wire.reason };
}

/**
 * What BBUI keeps about a host, newest first. A note or entry whose time does not parse, or whose
 * text is empty, is dropped, and so is a note whose node set does not expand; so is a claim whose
 * time does not parse. A null text was removed, or is one a viewer may not read: the entry is kept, with
 * an empty text, as it still says that something was written down, by whom and when.
 */
export function fromBbuiHost(wire: BbuiHostRecord): HostStore {
  const notes: HostStore['notes'] = [];
  for (const n of wire.notes) {
    const at = Date.parse(n.created_at);
    const hosts = nodesOf(n.hosts);
    if (Number.isNaN(at) || hosts === null || n.text?.trim() === '') continue;
    const removed = removedOf(n.redacted, at);
    notes.push({ id: n.id, hosts, text: n.text ?? '', removed, by: n.author, at });
  }
  const logbook: HostStore['logbook'] = [];
  for (const e of wire.logbook) {
    const at = Date.parse(e.created_at);
    if (Number.isNaN(at) || e.text?.trim() === '') continue;
    logbook.push({
      id: e.id,
      text: e.text ?? '',
      removed: removedOf(e.redacted, at),
      part: e.part,
      serial: e.serial,
      ticket: e.ticket,
      by: e.author,
      at,
    });
  }
  const since = wire.claim === null ? Number.NaN : Date.parse(wire.claim.since);
  return {
    notes: notes.sort((a, b) => b.at - a.at),
    claim: wire.claim === null || Number.isNaN(since) ? null : { by: wire.claim.user, since },
    logbook: logbook.sort((a, b) => b.at - a.at),
  };
}

/**
 * A page of the journal, newest first. An entry whose time does not parse, or whose node set does
 * not expand, is dropped; an empty set is an action on no host. A kind this client does not know is
 * kept. The total and the authors are the store's.
 */
export function fromBbuiJournal(wire: BbuiJournalPage): JournalPage {
  return {
    entries: readEntries(wire.entries).sort((a, b) => b.at - a.at),
    total: wire.total,
    authors: wire.authors,
  };
}

/** The thread of an issue, oldest first, read as the journal is. `more` is the store's. */
export function fromBbuiThread(wire: BbuiThread): JournalThread {
  return { entries: readEntries(wire.entries).sort((a, b) => a.at - b.at), more: wire.more };
}

// The entries of the wire as the model has them, in the order given; those that do not read are dropped.
function readEntries(wire: BbuiJournalEntry[]): JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (const e of wire) {
    const at = Date.parse(e.created_at);
    const hosts = nodesOf(e.hosts);
    if (Number.isNaN(at) || hosts === null) continue;
    entries.push({
      id: e.id,
      kind: e.kind,
      hosts,
      action: e.action,
      text: e.text ?? '',
      removed: removedOf(e.redacted, at),
      part: e.part,
      serial: e.serial,
      ticket: e.ticket,
      batches: Number.isInteger(e.batches) && e.batches! > 0 ? e.batches! : null,
      by: e.author,
      at,
    });
  }
  return entries;
}

// A time of the wire in ms, null when it does not parse.
function msOf(iso: string): number | null {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at;
}

// A board entry, null when its time does not parse or its node set does not expand. A time out
// that does not parse is unknown: null, never 0.
function boardEntryOf(e: BbuiBoardEntry): BoardEntry | null {
  const at = msOf(e.created_at);
  const hosts = nodesOf(e.hosts);
  if (at === null || hosts === null) return null;
  return {
    id: e.id,
    kind: e.kind,
    hosts,
    action: e.action,
    by: e.author,
    at,
    outSince: e.out_since === null ? null : msOf(e.out_since),
    text: e.text,
  };
}

/** Whether BBUI runs the plans. A fault with no time that parses is told from now on, at `now`. */
export function fromBbuiStatus({ worker }: BbuiStatus, now: number): PlanRunner {
  if (worker === null) return { running: null, fault: null };
  const { running, fault, fault_since: since } = worker;
  const at = since === null ? null : msOf(since);
  return { running, fault: fault === null ? null : { why: fault, since: at ?? now } };
}

// A plan, null when a time does not parse or a node set does not expand. The set that is null for
// no node gives none.
function planOf(p: BbuiPlan): Plan | null {
  const drainAt = msOf(p.drain_at);
  const startsAt = msOf(p.starts_at);
  const endsAt = msOf(p.ends_at);
  const at = msOf(p.created_at);
  const hosts = nodesOf(p.hosts);
  const held = nodesOf(p.held ?? '');
  // null as long as the drain has not run. Any other set that does not read drops the plan.
  const drained = p.drained === null ? null : nodesOf(p.drained);
  const maintained = nodesOf(p.maintained ?? '');
  const failed = nodesOf(p.failed ?? '');
  if (drainAt === null || startsAt === null || endsAt === null || at === null) return null;
  if (hosts === null || held === null || maintained === null || failed === null) return null;
  if (p.drained !== null && drained === null) return null;
  return {
    id: p.id,
    kind: p.kind,
    hosts,
    reason: p.reason,
    drainAt,
    startsAt,
    endsAt,
    assignee: p.assignee,
    by: p.author,
    at,
    state: p.state,
    held,
    drained,
    maintained,
    failed,
  };
}

/**
 * The board of the store, times in ms, node sets expanded, the claims also by host. A claim or an
 * entry whose time does not parse, or whose node set does not expand, is dropped, and so is a
 * first-seen time that does not parse; a last visit that does not parse is none. A plan whose times
 * or node sets do not read is dropped. `back` is newest first.
 */
export function fromBbuiBoard(wire: BbuiBoard): Board {
  const claims: Claim[] = [];
  for (const c of wire.claims) {
    const since = msOf(c.since);
    const hosts = nodesOf(c.hosts);
    if (since === null || hosts === null) continue;
    claims.push({ id: c.id, hosts, by: c.user, since });
  }
  const plans: Plan[] = [];
  for (const p of wire.plans) {
    const plan = planOf(p);
    if (plan !== null) plans.push(plan);
  }
  const claimByHost = new Map<string, Claim>();
  for (const c of claims) for (const name of c.hosts) claimByHost.set(name, c);
  // An entry lists the hosts it is the last update of: they share it.
  const lastUpdates = new Map<string, BoardEntry>();
  for (const e of wire.last_updates) {
    const entry = boardEntryOf(e);
    if (entry !== null) for (const name of entry.hosts) lastUpdates.set(name, entry);
  }
  const back: Board['back'] = [];
  for (const e of wire.back) {
    const entry = boardEntryOf(e);
    if (entry !== null) back.push({ ...entry, title: e.title });
  }
  const firstSeen = new Map<string, number>();
  for (const [key, iso] of Object.entries(wire.first_seen)) {
    const at = msOf(iso);
    if (at !== null) firstSeen.set(key, at);
  }
  return {
    revision: wire.revision,
    claims,
    claimByHost,
    plans,
    me: {
      user: wire.me.user,
      lastVisit: wire.me.last_visit === null ? null : msOf(wire.me.last_visit),
    },
    lastUpdates,
    back: back.sort((a, b) => b.at - a.at),
    sinceLastVisit: {
      notes: wire.since_last_visit.notes,
      maintenances: wire.since_last_visit.maintenances,
    },
    firstSeen,
  };
}
