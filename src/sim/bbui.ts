// BBUI's own store, as the world plays its backend: the notes, the logbook and the claim of each
// host. Times come from the world clock, ids from a counter.
import { STORE_TEXT_MAX, validateLogbookField, validateReason } from '../data/validate';
import type { BbuiLogbookPost } from '../data/wire';
import { suppressions } from './alerts';
import { host, type World } from './world';

export interface SimNote {
  id: string;
  host: string;
  text: string;
  by: string;
  /** World clock, ms. */
  at: number;
}

export interface SimLogbookEntry {
  id: string;
  host: string;
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  by: string;
  /** World clock, ms. */
  at: number;
}

function needUser(user: string, what: string): void {
  if (user.trim() === '') throw new Error(`${what} needs a user.`);
}

// The number of an id, `n-<n>` or `l-<n>`: the shared counter, so it orders what was written at the
// same time.
const seq = (id: string): number => Number(id.slice(2));

// Keeps notes and entries within `caps.store` in all: the oldest of either goes first, by time then
// by id. Both lists are newest first, so the oldest of each is its last.
function trimStore({ bbui, caps }: World): void {
  while (bbui.notes.length + bbui.logbook.length > caps.store) {
    const note = bbui.notes.at(-1);
    const entry = bbui.logbook.at(-1);
    const noteFirst =
      entry === undefined ||
      (note !== undefined && (note.at - entry.at || seq(note.id) - seq(entry.id)) < 0);
    if (noteFirst) bbui.notes.pop();
    else bbui.logbook.pop();
  }
}

/**
 * Adds a note to a host, newest first, within `caps.store`: the oldest note or entry goes past it.
 * Throws, and changes nothing, for an unknown host, an empty user or a text that is not one line of
 * 1 to `STORE_TEXT_MAX` characters.
 */
export function addNote(w: World, name: string, text: string, user: string, at = w.now): SimNote {
  host(w, name);
  needUser(user, 'A note');
  const error = validateReason(text, STORE_TEXT_MAX);
  if (error !== null) throw new Error(error);
  const note: SimNote = { id: `n-${w.bbui.nextId++}`, host: name, text: text.trim(), by: user, at };
  w.bbui.notes.unshift(note);
  trimStore(w);
  return note;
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
): SimLogbookEntry {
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
  const made: SimLogbookEntry = {
    id: `l-${w.bbui.nextId++}`,
    host: name,
    text: entry.text.trim(),
    part,
    serial,
    ticket,
    by: user,
    at,
  };
  w.bbui.logbook.unshift(made);
  trimStore(w);
  return made;
}

/** The user is on the host: takes a free claim, or takes over another user's. Their own keeps its `since`. */
export function claim(w: World, name: string, user: string, at = w.now): void {
  host(w, name);
  needUser(user, 'A claim');
  // The holder again changes nothing, so a repeated PUT is idempotent.
  if (w.bbui.claims.get(name)?.by === user) return;
  w.bbui.claims.set(name, { by: user, since: at });
}

/** Ends the claim of its holder. Throws for another user's claim, or for no claim. */
export function release(w: World, name: string, user: string): void {
  host(w, name);
  const held = w.bbui.claims.get(name);
  if (held === undefined) throw new Error(`There is no claim on ${name}.`);
  if (held.by !== user) throw new Error(`${held.by} is on ${name}, not ${user}.`);
  w.bbui.claims.delete(name);
}

/**
 * A claim ends on its own once its host has nothing to handle: no latched error, maintenance,
 * Slurm drain or down, and no firing alert (a silenced one is not firing). A new problem on the host then starts with no claim.
 * Draws no random number.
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
    if (!toHandle) w.bbui.claims.delete(name);
  }
};
