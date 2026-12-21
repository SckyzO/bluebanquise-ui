// What a role may read. A viewer reads no free text: no note, reason, title or first-seen key
// (Operations spec, section 11). The board, the journal, the thread and first-seen all ask here.
import type { StoreRole } from '../data/source';

/** Whether the role reads the store's free text. */
export const readsText = (role: StoreRole): boolean => role !== 'viewer';

export const JOURNAL_FOR_OPERATORS = 'The journal holds notes and reasons: operators only.';
export const THREAD_FOR_OPERATORS = 'The thread holds notes and reasons: operators only.';
