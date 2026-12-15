// BBUI's own store: the wire records of a host, as the model reads them.
import type { HostStore } from '../model';
import type { BbuiHostRecord } from '../wire';

/**
 * What BBUI keeps about a host, newest first. A note whose time does not parse, or whose text is
 * empty, is dropped.
 */
export function fromBbuiHost(wire: BbuiHostRecord): HostStore {
  const notes: HostStore['notes'] = [];
  for (const n of wire.notes) {
    const at = Date.parse(n.created_at);
    if (Number.isNaN(at) || n.text.trim() === '') continue;
    notes.push({ id: n.id, text: n.text, by: n.author, at });
  }
  return { notes: notes.sort((a, b) => b.at - a.at) };
}
