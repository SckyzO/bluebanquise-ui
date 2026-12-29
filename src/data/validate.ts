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

/**
 * The most keys a first-seen report has: the server refuses the whole of one with more, or with one
 * key that does not fit. A larger set goes in several reports.
 */
export const FIRST_SEEN_MAX_KEYS = 5000;
export const FIRST_SEEN_KEY_MAX = 1000;
// PostgreSQL refuses a key over 2704 bytes in its index.
export const FIRST_SEEN_KEY_BYTES = 2000;

/** Whether the store takes the key of a signal: its length in UTF-16 units, and in UTF-8. */
export function isFirstSeenKey(key: string): boolean {
  return (
    key.length <= FIRST_SEEN_KEY_MAX && new TextEncoder().encode(key).length <= FIRST_SEEN_KEY_BYTES
  );
}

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

/** What BBUI adds after a plan's reason when it drains or signs a step: " (plan p-3, alice)". */
export const planSuffix = (id: string, author: string) => ` (plan ${id}, ${author})`;

/**
 * The longest reason a plan by `author` takes: what the drain takes for `bbui`, less what BBUI adds
 * for an id up to p-9999. The dialog's guide: the store checks the reason with the plan's own id.
 */
export function planReasonMax(author: string): number {
  return drainReasonMax('bbui') - [...planSuffix('p-9999', author)].length;
}

/** The leads "Drain from" offers, in hours before the start; the longest is the limit. */
export const DRAIN_LEADS_H = [0, 1, 4, 12, 24] as const;

const MINUTE = 60_000;
/** An hour in ms: the unit of `DRAIN_LEADS_H`. */
export const HOUR = 60 * MINUTE;

/** Why a plan that runs longer than a week is refused: the End date says it. */
export const PLAN_TOO_LONG = 'A plan lasts 7 days at most.';

/**
 * The error message for a plan's times, or null when they are valid: a start at least 5 minutes
 * from now, an end after it, at most 7 days later, and a drain before the start, at most 24 hours
 * before it. A drain that falls in the past is valid: the store drains at once. A time that is not
 * a number fails its check.
 */
export function planWindowError(
  plan: { drainAt: number; startsAt: number; endsAt: number },
  now: number
): string | null {
  const { drainAt, startsAt, endsAt } = plan;
  if (!(startsAt >= now + 5 * MINUTE)) return 'Start at least 5 minutes from now.';
  if (!(endsAt > startsAt)) return 'End after the start.';
  if (!(endsAt - startsAt <= 7 * 24 * HOUR)) return PLAN_TOO_LONG;
  if (!(drainAt <= startsAt && startsAt - drainAt <= Math.max(...DRAIN_LEADS_H) * HOUR)) {
    return 'Drain from comes before the start, at most 24 hours before.';
  }
  return null;
}

/** The longest name "Who intervenes" takes. */
const ASSIGNEE_MAX = 64;
// A user name's characters: ASCII letters and digits, ".", "_" and "-".
const USER_NAME_CHARS = /^[A-Za-z0-9._-]+$/;
const USER_NAME_START = /^[A-Za-z0-9]/;

/**
 * The error message for who intervenes on a plan, or null: a user name of 1 to 64 ASCII letters,
 * digits, ".", "_" and "-", that starts with a letter or a digit. A viewer sees it, so it is never
 * free text. The name is checked without the spaces around it, as the store keeps it: send
 * `name.trim()`. The store and the plan dialog both check it here.
 */
export function assigneeError(name: string): string | null {
  const value = name.trim();
  if (value === '') return 'A user name is required.';
  if (!USER_NAME_CHARS.test(value)) {
    return 'Who intervenes is a user name: letters, digits, . _ or -.';
  }
  if (!USER_NAME_START.test(value)) return 'A user name starts with a letter or a digit.';
  // ASCII only by now: a character is a UTF-16 unit.
  if (value.length > ASSIGNEE_MAX) {
    return `At most ${ASSIGNEE_MAX} characters: this name has ${value.length}.`;
  }
  return null;
}

/** A note's text on one line, for a title, a reason or a search: its line breaks as one space. */
export const onOneLine = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');

/** What a note is told when a line of it ends with anything but a line feed, which a script may send. */
export const NOTE_LINE_END = 'In a note, a line ends with a line feed (\\n) alone.';

/**
 * The error message for a note, or null when it is valid: a reason's checks, naming it a note, but
 * for its lines. A note may hold several, each ended by a line feed, which counts as a character.
 */
export function validateNote(text: string): string | null {
  const oneLine = text.trim().replaceAll('\n', ' ');
  if (LINE_BREAK.test(oneLine)) return NOTE_LINE_END;
  return validateReason(oneLine, STORE_TEXT_MAX, { noun: 'note' });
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
