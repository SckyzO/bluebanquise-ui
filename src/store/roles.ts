// What a role may read and write. A viewer reads no free text: no note, reason, title or first-seen
// key (Operations spec, section 11), nor an action's name that is not BBUI's own. They write nothing
// but their last visit. An admin alone removes a text. The host record, the board, the journal, the
// thread and every write ask here, before any other check.
import type { Identity, StoreRole } from '../data/source';
import { StoreError } from './errors';

/** Whether the role reads the store's free text. */
export const readsText = (role: StoreRole): boolean => role !== 'viewer';

// In the packs' words.
const tooLow = ({ user, role }: Identity, needed = 'operator') =>
  new StoreError('forbidden', `${needed} level needed, ${user} is ${role}`);

/** Throws, `forbidden`, for a role that may not write to the store. */
export function needWriter(who: Identity): void {
  if (who.role === 'viewer') throw tooLow(who);
}

/** Throws, `forbidden`, for a role that may not remove a text. */
export function needAdmin(who: Identity): void {
  if (who.role !== 'admin') throw tooLow(who, 'admin');
}

/**
 * Throws, `forbidden`, for a role that may not read the journal, the thread and the records: they
 * are free text.
 */
export function needReader(who: Identity): void {
  if (!readsText(who.role)) throw tooLow(who);
}
