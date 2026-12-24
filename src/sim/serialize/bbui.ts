// BBUI's store in its wire format: `GET /api/v1/hosts/<host>` and `GET /api/v1/board`.
import { fold } from '../../data/nodeset';
import type { Identity } from '../../data/source';
import type { BbuiBoard, BbuiHostRecord } from '../../data/wire';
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
