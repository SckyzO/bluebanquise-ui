// The store's entries: one list, the journal, each entry under an id whose prefix says its kind.

/**
 * An entry of the store: a note (`n-`), a logbook entry (`l-`), an action, a claim event, a plan's or
 * the removal of a text (`j-`).
 */
export interface StoreEntry {
  id: string;
  kind: 'note' | 'logbook' | 'action' | 'claim' | 'plan' | 'removal';
  /** The nodes it is on; none for an action on no host. */
  hosts: string[];
  /**
   * The action's name, the claim's or the plan's event, or what a removal removed; null for a note
   * or a logbook entry.
   */
  action: string | null;
  /** Empty for an action that asked none, and for a claim taken or released. */
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  by: string;
  /** Ms since 1970. */
  at: number;
  /** End maintenance and Resume: when the hosts left production, as the client saw it. */
  outSince?: number | null;
  /** A power change sent in batches: how many. */
  batches?: number;
  /** The plan it belongs to: a plan's entries only. */
  plan?: string;
  /** Who removed its text, which is then empty: a note or a logbook entry only. */
  removed?: { by: string; at: number; reason: string };
}

/** What an entry other than a logbook entry has for its part, serial and ticket. */
export const NO_FIELDS = { part: null, serial: null, ticket: null } as const;

/** The prefix of an entry's id, by its kind. */
export const ENTRY_PREFIX: Record<StoreEntry['kind'], string> = {
  note: 'n',
  logbook: 'l',
  action: 'j',
  claim: 'j',
  plan: 'j',
  removal: 'j',
};

/** An entry's id, its number apart. No longer one is taken: a number must hold it exactly. */
export const ENTRY_ID = /^[a-z]-(\d{1,15})$/;

/** "2026-12-17 08:00": a minute as the store writes it, in UTC, never in the machine's zone. */
export const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
