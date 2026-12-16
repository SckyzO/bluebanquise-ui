// BBUI's own store: the wire records of a host, the journal and the board, as the model reads them.
import type { Board, HostStore, JournalEntry, JournalPage } from '../model';
import { expand, NodesetError } from '../nodeset';
import type { BbuiBoard, BbuiHostRecord, BbuiJournalPage } from '../wire';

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

/**
 * What BBUI keeps about a host, newest first. A note or entry whose time does not parse, or whose
 * text is empty, is dropped, and so is a note whose node set does not expand; so is a claim whose
 * time does not parse.
 */
export function fromBbuiHost(wire: BbuiHostRecord): HostStore {
  const notes: HostStore['notes'] = [];
  for (const n of wire.notes) {
    const at = Date.parse(n.created_at);
    const hosts = nodesOf(n.hosts);
    if (Number.isNaN(at) || hosts === null || n.text.trim() === '') continue;
    notes.push({ id: n.id, hosts, text: n.text, by: n.author, at });
  }
  const logbook: HostStore['logbook'] = [];
  for (const e of wire.logbook) {
    const at = Date.parse(e.created_at);
    if (Number.isNaN(at) || e.text.trim() === '') continue;
    logbook.push({
      id: e.id,
      text: e.text,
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
  const entries: JournalEntry[] = [];
  for (const e of wire.entries) {
    const at = Date.parse(e.created_at);
    const hosts = nodesOf(e.hosts);
    if (Number.isNaN(at) || hosts === null) continue;
    entries.push({
      id: e.id,
      kind: e.kind,
      hosts,
      action: e.action,
      text: e.text,
      part: e.part,
      serial: e.serial,
      ticket: e.ticket,
      by: e.author,
      at,
    });
  }
  return {
    entries: entries.sort((a, b) => b.at - a.at),
    total: wire.total,
    authors: wire.authors,
  };
}

/** The board of the store. */
export function fromBbuiBoard(wire: BbuiBoard): Board {
  return { revision: wire.revision };
}
