// BBUI's store in its wire format: `GET /api/v1/hosts/<host>` and `GET /api/v1/board`.
import type { Identity } from '../../data/source';
import type { BbuiBoard, BbuiHostRecord } from '../../data/wire';
import { buildBoard, newsFrom, newsOf } from '../../store/board';
import { needKnown } from '../../store/checks';
import { hostRecord } from '../../store/reads';
import { known } from '../bbui';
import type { World } from '../world';

/** A host's record for `who` (`hostRecord`). Throws for a host the inventory lacks. */
export function bbuiHost(w: World, name: string, who: Identity): BbuiHostRecord {
  needKnown([name], known(w));
  return hostRecord(w.bbui, name, who);
}

/** The board of the world's store for `who`, at the world's clock. */
export function boardOf(w: World, who: Identity, today: number): BbuiBoard {
  const { entries, lastVisit } = w.bbui;
  const from = newsFrom(lastVisit.get(who.user) ?? null, w.now);
  return buildBoard({ ...w.bbui, news: newsOf(entries, from, who.user) }, who, today, w.now);
}
