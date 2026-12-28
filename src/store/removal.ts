// Taking the text out of a note or a logbook entry, by an admin: the checks, and the entry that the
// journal keeps of it. The entry itself stays, and says who removed its text, when and why.
import { STORE_TEXT_MAX, validateReason } from '../data/validate';
import { NO_FIELDS, type StoreEntry } from './entries';
import { StoreError } from './errors';

/** What a second removal is refused with. The page compares it, to know its own. */
export const alreadyRemovedBy = (name: string): string => `Already removed by ${name}`;

/**
 * A removal's checks, once the role is known: the entry `id` exists, it is a note or a logbook
 * entry, the reason is one that the store keeps, and the text is still there. The nodes are not
 * looked at: a secret must go though they have left the cluster. Gives the entry, and the reason to
 * keep, trimmed.
 */
export function checkRemoval(
  entry: StoreEntry | undefined,
  id: string,
  reason: string
): { entry: StoreEntry; reason: string } {
  if (entry === undefined) throw new StoreError('unknown', `There is no entry ${id}.`);
  if (entry.kind !== 'note' && entry.kind !== 'logbook') {
    throw new StoreError('invalid', 'Only a note or a logbook entry can have its text removed.');
  }
  const error = validateReason(reason, STORE_TEXT_MAX);
  if (error !== null) throw new StoreError('invalid', error);
  if (entry.removed) throw new StoreError('conflict', alreadyRemovedBy(entry.removed.by));
  return { entry, reason: reason.trim() };
}

/** What the journal keeps of the removal: an entry of its own, on the same nodes. */
export function removalEvent(
  entry: StoreEntry,
  reason: string,
  by: string,
  at: number
): Omit<StoreEntry, 'id'> {
  const what = entry.kind === 'note' ? 'a note' : 'a logbook entry';
  return {
    kind: 'removal',
    hosts: entry.hosts,
    action: `Removed the text of ${what} by ${entry.by}`,
    text: reason,
    ...NO_FIELDS,
    by,
    at,
  };
}
