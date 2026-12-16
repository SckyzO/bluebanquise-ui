// What a user types before an action: a reason, a node set. Pure checks, the same as the packs
// make, so a form can refuse the input before it sends anything.
import { expand, NodesetError } from './nodeset';

// Line breaks: new line and carriage return, the Unicode line and paragraph separators (Zl, Zp),
// and the other characters a text area may hold as one.
const LINE_BREAK = /[\n\r\v\f\u0085\p{Zl}\p{Zp}]/u;
// Control characters (Cc): tab, escape…
const CONTROL = /\p{Cc}/u;

// The Slurm pack stores a drain reason as "[<user>] <reason>", at most this many characters
// (MAX_REASON in bluebanquise-slurm-api).
const SLURM_MAX_REASON = 200;

/** The longest reason or note the Supervision API takes (MAX_TEXT in the pack). */
export const SUPERVISION_MAX = 1000;

/** The longest note BBUI's store keeps. */
export const STORE_TEXT_MAX = 1000;

/** The longest part, serial or ticket a logbook entry takes. */
export const LOGBOOK_FIELD_MAX = 100;

/** The longest drain reason `user` can give: Slurm gets "[<user>] <reason>" in 200 characters. */
export function drainReasonMax(user: string): number {
  return SLURM_MAX_REASON - `[${user}] `.length;
}

/**
 * The error message for a reason, or null when it is valid. A reason is required: empty or blank
 * text is refused. The text is checked without the spaces around it, as the packs strip it: send
 * `text.trim()`. It must be one line of at most `max` characters (the caller gives its pack's
 * limit), with no control character (Unicode Cc) and no line or paragraph separator (Zl, Zp); a
 * Slurm reason (`noLeadingDash`) must not start with "-", which scontrol would read as an option.
 * The message calls the text a reason, or `noun` for another one-line text: "this part has 101".
 */
export function validateReason(
  text: string,
  max: number,
  opts: { noLeadingDash?: boolean; noun?: string } = {}
): string | null {
  const noun = opts.noun ?? 'reason';
  const a = /^[aeiou]/.test(noun) ? 'an' : 'a';
  const A = a === 'an' ? 'An' : 'A';
  const value = text.trim();
  if (value === '') return `${A} ${noun} is required.`;
  if (LINE_BREAK.test(value)) return `One line only: the ${noun} holds a line break.`;
  if (CONTROL.test(value)) return `No control character (tab, escape…) in ${a} ${noun}.`;
  if (opts.noLeadingDash === true && value.startsWith('-')) {
    return `${A} ${noun} cannot start with "-".`;
  }
  // The packs count characters (Python), not UTF-16 units.
  const length = [...value].length;
  if (length > max) return `At most ${max} characters: this ${noun} has ${length}.`;
  return null;
}

/** The error message for a note, or null when it is valid: a reason's checks, naming it a note. */
export function validateNote(text: string): string | null {
  return validateReason(text, STORE_TEXT_MAX, { noun: 'note' });
}

/**
 * The error message for an optional one-line field: null for a blank text, else `validateReason`'s,
 * naming the field (`noun`: "part", "serial", "ticket").
 */
export function validateOptionalLine(text: string, max: number, noun: string): string | null {
  return text.trim() === '' ? null : validateReason(text, max, { noun });
}

/** The fields of a logbook entry: what was done, required, then the optional part, serial and ticket. */
export type LogbookField = 'text' | 'part' | 'serial' | 'ticket';

/**
 * The error message for a field of a logbook entry, or null when it is valid. What was done is
 * required, up to `STORE_TEXT_MAX` characters; a part, serial or ticket may be blank, else is one
 * line of at most `LOGBOOK_FIELD_MAX`. Each message names its field: "this part has 101".
 */
export function validateLogbookField(field: LogbookField, value: string): string | null {
  return field === 'text'
    ? validateReason(value, STORE_TEXT_MAX, { noun: 'entry' })
    : validateOptionalLine(value, LOGBOOK_FIELD_MAX, field);
}

/**
 * The hosts of a node set, each one given once, or an error. `accept` gives the error message for
 * a host the action cannot take, or null. One refused host refuses the whole set: an action never
 * runs on part of what the user typed.
 */
export function parseNodeset(
  input: string,
  accept: (name: string) => string | null
): { hosts: string[] } | { error: string } {
  if (input.trim() === '') return { error: 'Enter a node set' };
  let names: string[];
  try {
    names = expand(input);
  } catch (e) {
    if (e instanceof NodesetError) return { error: e.message };
    throw e;
  }
  const hosts = [...new Set(names)];
  const refused = hosts.map(accept).filter((message) => message !== null);
  if (refused.length > 0) {
    const more = refused.length > 1 ? ` (and ${refused.length - 1} more)` : '';
    return { error: refused[0] + more };
  }
  return { hosts };
}
