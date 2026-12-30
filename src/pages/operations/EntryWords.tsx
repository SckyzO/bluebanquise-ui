import { RemovedText } from '../../components/RemovedText';
import { eventLabel } from '../../data/journalKinds';
import type { JournalEntry } from '../../data/model';

const isSaid = (part: string | null): part is string => part !== null && part !== '';

/**
 * What an entry says after its nodes, in the Journal and in a thread: an action by its name, a claim
 * by what happened, then the text; a note or a logbook entry is its text, with a logbook entry's
 * part, serial and ticket. In place of a text that was removed, who removed it, `when` it was.
 */
export function EntryWords({ entry, when }: { entry: JournalEntry; when: (at: number) => string }) {
  const label = eventLabel(entry.kind, entry.action);
  // The text of a plan that was not started says so by itself: it is also read without its label.
  const isInText = label !== null && entry.text.startsWith(`${label}: `);
  const lead = [isInText ? null : label, entry.text].filter(isSaid).join(': ');
  const details = [
    entry.part === null ? null : `part ${entry.part}`,
    entry.serial === null ? null : `serial ${entry.serial}`,
    entry.ticket,
    entry.batches !== null && entry.batches > 1 ? `in ${entry.batches} batches` : null,
  ].filter(isSaid);
  if (entry.removed === null) {
    return (
      <span className="whitespace-pre-line">{[lead, ...details].filter(isSaid).join(', ')}</span>
    );
  }
  return (
    <>
      <RemovedText removed={entry.removed} when={when(entry.removed.at)} />
      {details.map((detail) => `, ${detail}`).join('')}
    </>
  );
}
