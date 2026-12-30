// BBUI's store as one user calls it, in the wire of wire.ts ("BBUI store, API v1"): what the UI's
// store calls use today, and nothing more. The simulator answers at once (src/sim/store.ts), the
// server over HTTP (src/data/storeHttp.ts). The plans and the silence links are apart: each needs a
// step of the store's worker.
import type { JournalQuery } from '../data/model';
import type { PlanInput } from '../data/plans';
import type { ActionRecord } from '../data/runAction';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalPage,
  BbuiLogbookPost,
  BbuiRecords,
  BbuiThread,
} from '../data/wire';
import type { EndedKey } from './firstSeen';

/** An answer given at once, as the simulated store does, or promised, as over HTTP. */
export type Awaitable<T> = T | Promise<T>;

/**
 * The store's operations as one user calls them. The author of a write is that user, who comes
 * from the caller (the session, in phase 2), never from a parameter. A refusal throws, or rejects,
 * with a `StoreError`: its kind, and the message the user sees. It changes nothing. Every write but
 * `markRead` is refused to a viewer, before anything else is checked.
 */
export interface StoreOperations {
  /** `GET /api/v1/hosts/<host>`: what the store keeps about the host. A viewer gets no text. */
  host(name: string): Awaitable<BbuiHostRecord>;
  /** `GET /api/v1/board?today=`: the user's board, `today` being midnight in their zone. */
  board(today: number): Awaitable<BbuiBoard>;
  /** `POST /api/v1/journal/search`: a page of the journal. Refused to a viewer. */
  journal(q: JournalQuery): Awaitable<BbuiJournalPage>;
  /** `POST /api/v1/thread/search`: the entries on those nodes since then. Refused to a viewer. */
  thread(hosts: string[], since: number): Awaitable<BbuiThread>;
  /**
   * `POST /api/v1/records/search`: the newest note or logbook entry of each of the nodes. Refused to
   * a viewer.
   */
  records(hosts: string[]): Awaitable<BbuiRecords>;
  /** `POST /api/v1/notes`: one note on the nodes; gives the note's id. */
  addNote(hosts: string[], text: string): Awaitable<string>;
  /** `POST /api/v1/hosts/<host>/logbook`: gives the entry's id. */
  addLogbookEntry(host: string, entry: BbuiLogbookPost): Awaitable<string>;
  /** `POST /api/v1/journal`: the record of an action sent; gives the entry's id. */
  recordAction(record: ActionRecord): Awaitable<string>;
  /**
   * `POST /api/v1/entries/<id>/redact`: takes the text out of a note or a logbook entry, which stays
   * and says who removed it, when and why. Refused to all but an admin.
   */
  removeText(id: string, reason: string): Awaitable<void>;
  /** `PUT /api/v1/claims`: gives the nodes taken, none when nothing was left to take. */
  claim(hosts: string[], takeOver: boolean): Awaitable<string[]>;
  /** `POST /api/v1/claims/release`: the user's nodes among these leave their claims. */
  release(hosts: string[]): Awaitable<void>;
  /** `PUT /api/v1/me/last-visit`: the user's last visit is now; gives its time, ms. */
  markRead(): Awaitable<number>;
  /**
   * `PUT /api/v1/first-seen`: a time later than now is now. The store forgets the `ended` keys,
   * and with `heldOnly` adds none (`firstSeenChange`).
   */
  reportFirstSeen(
    at: number,
    keys: string[],
    ended?: EndedKey[],
    heldOnly?: boolean
  ): Awaitable<void>;
}

/** The operations on the plans, as `StoreOperations`: refused to a viewer. */
export interface PlanOperations {
  /** `POST /api/v1/plans`: gives the plan's id. */
  plan(input: PlanInput): Awaitable<string>;
  /** `POST /api/v1/plans/<id>/cancel`. */
  cancelPlan(id: string, reason: string): Awaitable<void>;
  /** `POST /api/v1/plans/<id>/end`. */
  endPlan(id: string, reason: string): Awaitable<void>;
  /** `POST /api/v1/plans/<id>/start`: a waiting plan runs now what it missed. Its end stays. */
  startPlan(id: string): Awaitable<void>;
}

/** The operation on the silence links, as `StoreOperations`: refused to a viewer. */
export interface SilenceLinkOperations {
  /**
   * `POST /api/v1/silence-links`: the store expires the silence once none of the nodes is in
   * maintenance.
   */
  linkSilence(silenceId: string, hosts: string[]): Awaitable<void>;
}
