// The checks of the store's writes, made before it writes anything: each throws the message the
// user sees, the first refusal in the order given. `known` says whether the store knows a host.
import type { ActionRecord } from '../data/runAction';
import {
  STORE_TEXT_MAX,
  validateLogbookField,
  validateNote,
  validateOptionalLine,
} from '../data/validate';
import type { BbuiLogbookPost } from '../data/wire';

/** Throws `<what> needs a user.` for a blank user. */
export function needUser(user: string, what: string): void {
  if (user.trim() === '') throw new Error(`${what} needs a user.`);
}

/** Throws for the first host the store does not know, as the inventory words it. */
export function needKnown(hosts: readonly string[], known: (host: string) => boolean): void {
  for (const name of hosts) if (!known(name)) throw new Error(`${name} is not in the inventory`);
}

/**
 * A note's checks: a node at least, every one known, a user, then a text of one line of 1 to
 * `STORE_TEXT_MAX` characters (`validateNote`).
 */
export function checkNote(
  hosts: readonly string[],
  text: string,
  user: string,
  known: (host: string) => boolean
): void {
  if (hosts.length === 0) throw new Error('A note needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A note');
  const error = validateNote(text);
  if (error !== null) throw new Error(error);
}

/**
 * A logbook entry's checks: a known host, a user, the text, then the part, serial and ticket, each
 * refusal naming its field (`validateLogbookField`). Gives the fields trimmed, a blank optional one
 * as null.
 */
export function logbookFields(
  host: string,
  entry: BbuiLogbookPost,
  user: string,
  known: (host: string) => boolean
): BbuiLogbookPost {
  needKnown([host], known);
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
  return { text: entry.text.trim(), part, serial, ticket };
}

/**
 * An action record's checks: every host known, a user, then a reason of one line of at most
 * `STORE_TEXT_MAX` characters, or none. No host is allowed: a silence with no host matcher.
 */
export function checkActionRecord(
  record: ActionRecord,
  user: string,
  known: (host: string) => boolean
): void {
  needKnown(record.hosts, known);
  needUser(user, 'An action');
  const error = validateOptionalLine(record.text, STORE_TEXT_MAX, 'reason');
  if (error !== null) throw new Error(error);
}

/** A claim's checks: every host known, then a user. No host is nothing to take, not a refusal. */
export function checkClaim(
  hosts: readonly string[],
  user: string,
  known: (host: string) => boolean
): void {
  needKnown(hosts, known);
  needUser(user, 'A claim');
}

/** A release's checks: a node at least, every one known, then a user. */
export function checkRelease(
  hosts: readonly string[],
  user: string,
  known: (host: string) => boolean
): void {
  if (hosts.length === 0) throw new Error('A release needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A release');
}

/**
 * A silence link's checks: a node at least, every one known. Whether the silence exists is
 * Alertmanager's to say, not the store's.
 */
export function checkSilenceLink(hosts: readonly string[], known: (host: string) => boolean): void {
  if (hosts.length === 0) throw new Error('A silence link needs a node.');
  needKnown(hosts, known);
}
