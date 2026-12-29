import { RelativeTime } from '@sckyzo/cosmos-react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { RemovedText } from '../../components/RemovedText';
import { SetInText } from '../../components/table/cells';
import { useRemoveText, type RemovableEntry } from '../../components/useRemoveText';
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

/** The line under a line's text: its author, `on <set>` for a note on several nodes, then its fields. */
function Byline({ line }: { line: JournalLine }) {
  const { by, set, stored } = line;
  const fields = line.entry ? entryFields(line.entry) : '';
  if (!by && fields === '') return null;
  return (
    // The link of a cut set is as small as the line.
    <p className="text-xs text-(--color-text-secondary) [&_a]:text-xs">
      {by}
      {by && set !== null && stored !== null && (
        <>
          {' on '}
          <SetInText hosts={stored.hosts} />
        </>
      )}
      {by && fields !== '' && ' · '}
      {fields}
    </p>
  );
}

/** The entry whose text "Remove text…" takes out of `line`; null for an event, or once removed. */
function removable({ source, stored, text, by, at }: JournalLine): RemovableEntry | null {
  if (stored === null || stored.removed !== null || by === null) return null;
  if (source !== 'note' && source !== 'logbook') return null;
  return { id: stored.id, kind: source, text, hosts: stored.hosts, by, at };
}

/**
 * A host's Journal lines, as given: one row each, with the source label, the text over its author
 * and fields, and the time. In a container under 24 rem (the Overview's right column can be 18 rem)
 * the time moves under the text, with the "…" an admin has after it.
 */
export function JournalLines({
  label,
  lines,
  now,
}: {
  /** The name of the list: "Journal of c017". */
  label: string;
  lines: JournalLine[];
  now: number;
}) {
  const timeZone = useTimeZone();
  const { canRemoveText } = useRole();
  const { menuOf, dialog } = useRemoveText();
  return (
    <>
      <ul aria-label={label} className="@container divide-y divide-gray-100 dark:divide-white/5">
        {lines.map((line) => {
          const removed = line.stored?.removed ?? null;
          const entry = removable(line);
          return (
            <li
              key={line.id}
              className="grid grid-cols-[6.5rem_1fr] items-baseline gap-x-2 gap-y-0.5 py-2 text-sm @[24rem]:grid-cols-[6.5rem_1fr_auto]"
            >
              <span
                className={`text-2xs font-semibold tracking-wide uppercase ${LABEL_COLOUR[line.source]}`}
              >
                {JOURNAL_LABELS[line.source]}
              </span>
              <div className="min-w-0">
                <p className="break-words whitespace-pre-line">
                  {removed === null ? (
                    line.text
                  ) : (
                    <RemovedText
                      removed={removed}
                      when={<RelativeTime value={removed.at} now={now} timeZone={timeZone} />}
                    />
                  )}
                </p>
                <Byline line={line} />
              </div>
              <span className="col-start-2 text-xs whitespace-nowrap text-(--color-text-secondary) @[24rem]:col-start-3 @[24rem]:row-start-1 @[24rem]:text-right">
                <RelativeTime value={line.at} now={now} timeZone={timeZone} tooltip />
                {canRemoveText && (
                  // As wide on a line without a button, so that the times stay in one column.
                  <span className="-my-1 ms-2 inline-block size-6 align-middle">
                    {entry !== null && menuOf(entry)}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {dialog}
    </>
  );
}
