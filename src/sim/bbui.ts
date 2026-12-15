// BBUI's own store, as the world plays its backend: the notes kept on each host. Times come from
// the world clock, ids from a counter.
import { STORE_TEXT_MAX, validateReason } from '../data/validate';
import { host, type World } from './world';

export interface SimNote {
  id: string;
  host: string;
  text: string;
  by: string;
  /** World clock, ms. */
  at: number;
}

/**
 * Adds a note to a host, newest first, within `caps.store`: the oldest goes past it. Throws, and
 * changes nothing, for an unknown host, an empty user or a text that is not one line of 1 to
 * `STORE_TEXT_MAX` characters.
 */
export function addNote(w: World, name: string, text: string, user: string, at = w.now): SimNote {
  host(w, name);
  if (user.trim() === '') throw new Error('A note needs a user.');
  const error = validateReason(text, STORE_TEXT_MAX);
  if (error !== null) throw new Error(error);
  const note: SimNote = { id: `n-${w.bbui.nextId++}`, host: name, text: text.trim(), by: user, at };
  w.bbui.notes.unshift(note);
  if (w.bbui.notes.length > w.caps.store) w.bbui.notes.length = w.caps.store;
  return note;
}
