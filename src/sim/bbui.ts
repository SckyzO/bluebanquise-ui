// BBUI's own store, as the world plays its backend: one list of entries (the notes, the logbook,
// the records of actions and the claim events: the journal), and the claim of each host. Times come
// from the world clock, ids from one counter.
import type { ActionRecord } from '../data/runAction';
import {
  STORE_TEXT_MAX,
  validateLogbookField,
  validateNote,
  validateOptionalLine,
} from '../data/validate';
import type { BbuiLogbookPost } from '../data/wire';
import { suppressions } from './alerts';
import { host, type World } from './world';

/** An entry of the store: a note (`n-`), a logbook entry (`l-`), an action or a claim event (`j-`). */
export interface SimEntry {
  id: string;
  kind: 'note' | 'logbook' | 'action' | 'claim';
  /** The nodes it is on; none for an action on no host. */
  hosts: string[];
  /** The action's name, or the claim's event; null for a note or a logbook entry. */
  action: string | null;
  /** Empty for an action that asked none, and for a claim taken or released. */
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  by: string;
  /** World clock, ms. */
  at: number;
}

const PREFIX: Record<SimEntry['kind'], string> = {
  note: 'n',
  logbook: 'l',
  action: 'j',
  claim: 'j',
};

function needUser(user: string, what: string): void {
  if (user.trim() === '') throw new Error(`${what} needs a user.`);
}

/**
 * Writes an entry under the store's next id, in its place by time (a tie goes to the higher id), so
 * the list stays newest first; past `caps.store` the oldest goes. Every write moves the revision.
 */
function write(w: World, entry: Omit<SimEntry, 'id'>): SimEntry {
  const made: SimEntry = { id: `${PREFIX[entry.kind]}-${w.bbui.nextId++}`, ...entry };
  const { entries } = w.bbui;
  const place = entries.findIndex((e) => e.at <= made.at);
  entries.splice(place === -1 ? entries.length : place, 0, made);
  if (entries.length > w.caps.store) entries.length = w.caps.store;
  w.bbui.revision++;
  return made;
}

const NO_FIELDS = { part: null, serial: null, ticket: null } as const;

/**
 * Adds a note on hosts, one entry for all of them. Throws, and changes nothing, for no host, an unknown host,
 * an empty user or a text that is not one line of 1 to `STORE_TEXT_MAX` characters.
 */
export function addNote(
  w: World,
  hosts: string[],
  text: string,
  user: string,
  at = w.now
): SimEntry {
  if (hosts.length === 0) throw new Error('A note needs a node.');
  for (const name of hosts) host(w, name);
  needUser(user, 'A note');
  const error = validateNote(text);
  if (error !== null) throw new Error(error);
  return write(w, {
    kind: 'note',
    hosts: [...hosts],
    action: null,
    text: text.trim(),
    ...NO_FIELDS,
    by: user,
    at,
  });
}

/**
 * Adds a logbook entry to a host, as `addNote` does. The text is required; a part, serial or
 * ticket is one line of at most `LOGBOOK_FIELD_MAX` characters, and a blank one is stored as null.
 * Throws, and changes nothing, for an unknown host, an empty user or a refused field, with a
 * message that names the field (`validateLogbookField`).
 */
export function addLogbookEntry(
  w: World,
  name: string,
  entry: BbuiLogbookPost,
  user: string,
  at = w.now
): SimEntry {
  host(w, name);
  needUser(user, 'A logbook entry');
  const error = validateLogbookField('text', entry.text);
  if (error !== null) throw new Error(error);
  const optional = (field: 'part' | 'serial' | 'ticket'): string | null => {
    const text = entry[field] ?? '';
    const refused = validateLogbookField(field, text);
    if (refused !== null) throw new Error(refused);
    return text.trim() === '' ? null : text.trim();
  };
  const part = optional('part');
  const serial = optional('serial');
  const ticket = optional('ticket');
  return write(w, {
    kind: 'logbook',
    hosts: [name],
    action: null,
    text: entry.text.trim(),
    part,
    serial,
    ticket,
    by: user,
    at,
  });
}

/**
 * Records an action sent through BBUI. The text is the reason, one line of at most
 * `STORE_TEXT_MAX` characters, or empty for an action that asked none; no host is a silence with no
 * host matcher. Throws, and changes nothing, for an unknown host, an empty user or a refused text.
 */
export function recordAction(w: World, record: ActionRecord, user: string, at = w.now): SimEntry {
  for (const name of record.hosts) host(w, name);
  needUser(user, 'An action');
  const error = validateOptionalLine(record.text, STORE_TEXT_MAX, 'reason');
  if (error !== null) throw new Error(error);
  return write(w, {
    kind: 'action',
    hosts: [...record.hosts],
    action: record.action,
    text: record.text.trim(),
    ...NO_FIELDS,
    by: user,
    at,
  });
}

const claimEvent = (name: string, action: string, text: string, by: string, at: number) => ({
  kind: 'claim' as const,
  hosts: [name],
  action,
  text,
  ...NO_FIELDS,
  by,
  at,
});

/**
 * The user is on the host: takes a free claim, or takes over another user's, and writes `take` or
 * `take over`. Their own keeps its `since` and writes nothing.
 */
export function claim(w: World, name: string, user: string, at = w.now): void {
  host(w, name);
  needUser(user, 'A claim');
  const held = w.bbui.claims.get(name);
  // The holder again changes nothing, so a repeated PUT is idempotent.
  if (held?.by === user) return;
  w.bbui.claims.set(name, { by: user, since: at });
  write(w, claimEvent(name, held === undefined ? 'take' : 'take over', '', user, at));
}

/** Ends the claim of its holder and writes `release`. Throws for another user's claim, or for no claim. */
export function release(w: World, name: string, user: string): void {
  host(w, name);
  const held = w.bbui.claims.get(name);
  if (held === undefined) throw new Error(`There is no claim on ${name}.`);
  if (held.by !== user) throw new Error(`${held.by} is on ${name}, not ${user}.`);
  w.bbui.claims.delete(name);
  write(w, claimEvent(name, 'release', '', user, w.now));
}

/**
 * A claim ends on its own once its host has nothing to handle: no latched error, maintenance,
 * Slurm drain or down, and no firing alert (a silenced one is not firing). A new problem on the host then starts with no claim.
 * The store writes the end, `ended` by `bbui`. Draws no random number.
 */
export const endClaims = (w: World): void => {
  if (w.bbui.claims.size === 0) return;
  const held = suppressions(w, w.now);
  const firing = (name: string) =>
    w.alerts.some(
      (a) => a.host === name && a.state === 'firing' && held.get(a)?.silencedBy.length === 0
    );
  for (const name of w.bbui.claims.keys()) {
    const { sup, slurm } = host(w, name);
    const toHandle =
      sup.latched ||
      sup.maintenance !== null ||
      (slurm !== null && (slurm.drain || slurm.down)) ||
      firing(name);
    if (toHandle) continue;
    w.bbui.claims.delete(name);
    write(w, claimEvent(name, 'ended', `${name} back in production`, 'bbui', w.now));
  }
};
