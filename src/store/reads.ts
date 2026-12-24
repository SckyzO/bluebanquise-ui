// The journal's reads over the store's entries: the Journal tab's page and an issue's thread.
import { chipOf } from '../data/journalKinds';
import type { JournalQuery } from '../data/model';
import { fold } from '../data/nodeset';
import type { BbuiJournalEntry, BbuiJournalPage, BbuiThread } from '../data/wire';
import { iso } from './board';
import type { StoreEntry } from './entries';

export const entryToWire = (e: StoreEntry): BbuiJournalEntry => ({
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
    entries: found.slice(0, THREAD_LIMIT).reverse().map(entryToWire),
    more: found.length > THREAD_LIMIT,
  };
}
