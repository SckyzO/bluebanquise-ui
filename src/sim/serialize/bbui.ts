// BBUI's store in its wire format: `GET /api/v1/hosts/<host>`.
import type { BbuiHostRecord } from '../../data/wire';
import { host, type World } from '../world';

/** What the store keeps about a host, newest first. Throws for a host the inventory lacks. */
export function bbuiHost(w: World, name: string): BbuiHostRecord {
  host(w, name);
  const claim = w.bbui.claims.get(name);
  return {
    host: name,
    notes: w.bbui.notes
      .filter((n) => n.host === name)
      .map((n) => ({
        id: n.id,
        text: n.text,
        author: n.by,
        created_at: new Date(n.at).toISOString(),
      })),
    claim:
      claim === undefined ? null : { user: claim.by, since: new Date(claim.since).toISOString() },
    logbook: w.bbui.logbook
      .filter((e) => e.host === name)
      .map((e) => ({
        id: e.id,
        text: e.text,
        part: e.part,
        serial: e.serial,
        ticket: e.ticket,
        author: e.by,
        created_at: new Date(e.at).toISOString(),
      })),
  };
}
