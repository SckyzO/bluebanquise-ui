// BBUI's own store: the wire records of a host, as the model reads them.
import type { HostStore } from '../model';
import type { BbuiHostRecord } from '../wire';

/**
 * What BBUI keeps about a host, newest first. A note or entry whose time does not parse, or whose
 * text is empty, is dropped; so is a claim whose time does not parse.
 */
export function fromBbuiHost(wire: BbuiHostRecord): HostStore {
  const notes: HostStore['notes'] = [];
  for (const n of wire.notes) {
    const at = Date.parse(n.created_at);
    if (Number.isNaN(at) || n.text.trim() === '') continue;
    notes.push({ id: n.id, text: n.text, by: n.author, at });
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
