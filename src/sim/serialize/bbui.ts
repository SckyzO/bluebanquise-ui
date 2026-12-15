// BBUI's store in its wire format: `GET /api/v1/hosts/<host>`.
import type { BbuiHostRecord } from '../../data/wire';
import { host, type World } from '../world';

/** What the store keeps about a host, newest first. Throws for a host the inventory lacks. */
export function bbuiHost(w: World, name: string): BbuiHostRecord {
  host(w, name);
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
  };
}
