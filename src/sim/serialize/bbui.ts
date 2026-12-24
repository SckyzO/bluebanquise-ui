// BBUI's store in its wire format: `GET /api/v1/hosts/<host>`, `GET /api/v1/board` and
// `GET /api/v1/journal`.
import { chipOf } from '../../data/journalKinds';
import type { JournalQuery } from '../../data/model';
import { fold } from '../../data/nodeset';
import type { Identity } from '../../data/source';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiThread,
} from '../../data/wire';
import { buildBoard, iso } from '../../store/board';
import { needKnown } from '../../store/checks';
import type { StoreEntry } from '../../store/entries';
import { readsText } from '../../store/roles';
import { claimOf, known } from '../bbui';
import type { World } from '../world';

/**
 * What the store keeps about a host, as `who` reads it, newest first: the notes whose set holds it,
 * its logbook and the claim that holds it. A viewer gets every entry, who and when, with null for
 * what was typed. Throws for a host the inventory lacks.
 */
export function bbuiHost(w: World, name: string, who: Identity): BbuiHostRecord {
  needKnown([name], known(w));
  const canRead = readsText(who.role);
  const claim = claimOf(w, name);
  const on = (kind: StoreEntry['kind']) =>
    w.bbui.entries.filter((e) => e.kind === kind && e.hosts.includes(name));
  return {
    host: name,
    notes: on('note').map((n) => ({
      id: n.id,
      hosts: fold(n.hosts),
      text: canRead ? n.text : null,
      author: n.by,
      created_at: iso(n.at),
    })),
    claim: claim === undefined ? null : { user: claim.by, since: iso(claim.since) },
    logbook: on('logbook').map((e) => ({
      id: e.id,
      text: canRead ? e.text : null,
      part: canRead ? e.part : null,
      serial: canRead ? e.serial : null,
      ticket: canRead ? e.ticket : null,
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
