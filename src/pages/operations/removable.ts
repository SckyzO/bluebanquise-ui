import type { RemovableEntry } from '../../components/useRemoveText';
import type { JournalEntry } from '../../data/model';

/** What "Remove text…" takes the text out of: a note or a logbook entry that still has it, else null. */
export function removable(entry: JournalEntry): RemovableEntry | null {
  const { id, kind, text, hosts, by, at, removed } = entry;
  if ((kind !== 'note' && kind !== 'logbook') || text === null || removed !== null) return null;
  return { id, kind, text, hosts, by, at };
}
