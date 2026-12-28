// The store's reads over its records: a host's record, the Journal tab's page, an issue's thread
// and the newest record of many hosts.
import { chipOf } from '../data/journalKinds';
import type { JournalQuery } from '../data/model';
import { fold } from '../data/nodeset';
import type { Identity } from '../data/source';
import { onOneLine } from '../data/validate';
import type {
  BbuiHostRecord,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiRecords,
  BbuiRedacted,
  BbuiThread,
} from '../data/wire';
import { iso, type BoardStore } from './board';
import type { StoreEntry } from './entries';
import { readsText } from './roles';

/**
 * The text of an entry on the wire, and who removed it, when and why. `canRead`: whether the reader
 * reads texts. One who does not gets no text and no reason.
 */
function textOf(
  { text, removed }: StoreEntry,
  canRead: boolean
): { text: string | null; redacted: BbuiRedacted | null } {
  if (removed === undefined) return { text: canRead ? text : null, redacted: null };
  const { by, at, reason } = removed;
  return { text: null, redacted: { by, at: iso(at), reason: canRead ? reason : null } };
}

/**
 * What the store keeps about a host, as `who` reads it, newest first: the notes whose set holds it,
 * its logbook and the claim that holds it. A viewer gets every entry, who and when, with null for
 * what was typed. Whether the inventory has the host is the caller's to check.
 */
export function hostRecord(
  store: Pick<BoardStore, 'entries' | 'claims'>,
  name: string,
  who: Identity
): BbuiHostRecord {
  const canRead = readsText(who.role);
  const claim = store.claims.find((c) => c.hosts.includes(name));
  const on = (kind: StoreEntry['kind']) =>
    store.entries.filter((e) => e.kind === kind && e.hosts.includes(name));
  return {
    host: name,
    notes: on('note').map((n) => ({
      id: n.id,
      hosts: fold(n.hosts),
      ...textOf(n, canRead),
      author: n.by,
      created_at: iso(n.at),
    })),
    claim: claim === undefined ? null : { user: claim.by, since: iso(claim.since) },
    logbook: on('logbook').map((e) => ({
      id: e.id,
      ...textOf(e, canRead),
      part: canRead ? e.part : null,
      serial: canRead ? e.serial : null,
      ticket: canRead ? e.ticket : null,
      author: e.by,
      created_at: iso(e.at),
    })),
  };
}

/** An entry of the journal, for who reads the texts: the caller checks. */
export const entryToWire = (e: StoreEntry): BbuiJournalEntry => ({
  id: e.id,
  kind: e.kind,
  hosts: fold(e.hosts),
  action: e.action,
  ...textOf(e, true),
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
 * set holds it. A line break in a note is found as a space, and an entry whose text was removed by
 * the reason of that. The hosts filter keeps an entry whose set holds one of them. The authors are
 * those of the window, whatever the other filters: the Person filter's options.
 */
export function journalPage(entries: readonly StoreEntry[], q: JournalQuery): BbuiJournalPage {
  const text = q.text.trim().toLowerCase();
  const said = (e: StoreEntry) =>
    [e.action, onOneLine(e.text), e.removed?.reason, e.part, e.serial, e.ticket, e.by].some((f) =>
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
    entries: found.slice(q.offset, q.offset + q.limit).map(entryToWire),
    total: found.length,
    authors: [...new Set(within.map((e) => e.by))].sort(),
  };
}

/** The most entries a thread holds. */
const THREAD_LIMIT = 200;

/**
 * The thread of an issue: the entries since then whose set holds one of the hosts (an action on
 * no host is in no thread), the 200 newest, given oldest first. `more` when the window held more.
 * The entries come newest first, as the store keeps them.
 */
export function threadOf(
  entries: readonly StoreEntry[],
  hosts: string[],
  since: number
): BbuiThread {
  const wanted = new Set(hosts);
  const found = entries.filter((e) => since <= e.at && e.hosts.some((h) => wanted.has(h)));
  return {
    entries: found.slice(0, THREAD_LIMIT).reverse().map(entryToWire),
    more: found.length > THREAD_LIMIT,
  };
}

type RecordEntry = StoreEntry & { kind: 'note' | 'logbook' };

const isRecord = (e: StoreEntry): e is RecordEntry => e.kind === 'note' || e.kind === 'logbook';

/**
 * The newest note or logbook entry of each of the hosts, as productionRecord (data/production.ts)
 * picks it: a note wins over a logbook entry of the same millisecond. The entries come newest
 * first, as the store keeps them. Only for who reads the text: the caller checks.
 */
export function newestRecords(
  entries: readonly StoreEntry[],
  hosts: readonly string[]
): BbuiRecords {
  const wanted = new Set(hosts);
  const records = entries.filter(isRecord);
  const newest = new Map<string, RecordEntry>();
  for (const e of records) {
    for (const host of e.hosts) {
      if (!wanted.has(host)) continue;
      const held = newest.get(host);
      const noteOnTie = held?.kind === 'logbook' && e.kind === 'note' && held.at === e.at;
      if (held === undefined || noteOnTie) newest.set(host, e);
    }
  }
  return {
    records: records.flatMap((e) => {
      const own = e.hosts.filter((host) => newest.get(host) === e);
      if (own.length === 0) return [];
      const { id, kind, by, at } = e;
      return [{ id, kind, hosts: fold(own), ...textOf(e, true), author: by, created_at: iso(at) }];
    }),
  };
}
