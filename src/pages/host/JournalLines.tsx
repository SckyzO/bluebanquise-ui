import { RelativeTime } from '@sckyzo/cosmos-react';
import { JOURNAL_LABELS, type JournalLine, type JournalSource } from '../../data/hostJournal';

// Whole class names, so Tailwind finds them.
const LABEL_COLOUR: Record<JournalSource, string> = {
  note: 'text-sky-700 dark:text-sky-400',
  logbook: 'text-violet-700 dark:text-violet-400',
  supervision: 'text-amber-700 dark:text-amber-400',
  slurm: 'text-teal-700 dark:text-teal-400',
  alertmanager: 'text-red-700 dark:text-red-400',
  operation: 'text-blue-700 dark:text-blue-400',
  prometheus: 'text-orange-700 dark:text-orange-400',
  loki: 'text-emerald-700 dark:text-emerald-400',
};

/** The fields a logbook entry has set, as `part PSU · ticket RMA-1`. */
function entryFields(entry: NonNullable<JournalLine['entry']>): string {
  return [
    entry.part !== null && `part ${entry.part}`,
    entry.serial !== null && `serial ${entry.serial}`,
    entry.ticket !== null && `ticket ${entry.ticket}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A host's Journal lines, as given: each with its source label, text, author and time. */
export function JournalLines({
  host,
  lines,
  now,
}: {
  host: string;
  lines: JournalLine[];
  now: number;
}) {
  return (
    <ul aria-label={`Journal of ${host}`}>
      {lines.map((line) => {
        const fields = line.entry ? entryFields(line.entry) : '';
        return (
          <li key={line.id} className="border-b border-gray-100 py-2 text-sm dark:border-white/5">
            <p className="break-words">
              <span
                className={`text-2xs mr-2 font-semibold tracking-wide uppercase ${LABEL_COLOUR[line.source]}`}
              >
                {JOURNAL_LABELS[line.source]}
              </span>
              {line.text}
            </p>
            {fields !== '' && <p className="text-xs text-(--color-text-secondary)">{fields}</p>}
            <p className="text-xs text-(--color-text-secondary)">
              {line.by !== null && (
                <>
                  {line.by}
                  {line.set !== null && ` on ${line.set}`},{' '}
                </>
              )}
              <RelativeTime value={line.at} now={now} />
            </p>
          </li>
        );
      })}
    </ul>
  );
}
