// The thread of an issue (spec §6): what was written and done on its nodes since it started, oldest
// first, from the store's thread read, not the paged journal; under it, a comment, one note on every
// node of the item, checked or not. Operators only: it holds notes and reasons.
import { Comment, CommentComposer, CommentThread, Link } from '@sckyzo/cosmos-react';
import { useRef, useState } from 'react';
import { focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import type { StoreQueue } from '../../components/useStoreWrite';
import { eventLabel } from '../../data/journalKinds';
import type { JournalEntry, Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { useThread } from './useThread';

const selectNow = (s: Snapshot) => s.now;

/**
 * What an entry says after its nodes, as the Journal's What column says it: an action by its name,
 * a claim by what happened, then the text; a note or a logbook entry is its text, with a logbook
 * entry's part, serial and ticket.
 */
function saidOf(entry: JournalEntry): string {
  const lead = [eventLabel(entry.kind, entry.action), entry.text]
    .filter((part) => part !== null && part !== '')
    .join(': ');
  return [
    lead,
    entry.part === null ? null : `part ${entry.part}`,
    entry.serial === null ? null : `serial ${entry.serial}`,
    entry.ticket,
    entry.batches !== null && entry.batches > 1 ? `in ${entry.batches} batches` : null,
  ]
    .filter((part) => part !== null && part !== '')
    .join(', ');
}

/**
 * The Journal on these nodes: where the entries the thread left out are, within its 90 days. No
 * `since`, which the Journal reads as the last visit.
 */
function journalHref(hosts: readonly string[]): string {
  const params = new URLSearchParams({ tab: 'journal', node: fold([...hosts]) });
  return `/operations?${params}`;
}

/**
 * The thread of `hosts` since `since` (0 for no bound), and its composer where the user can write. A
 * comment is one line: its line breaks fold into spaces. A text the store refuses, past 1000
 * characters, comes back to the field, and the toast says why.
 */
export function Thread({
  hosts,
  since,
  queue,
}: {
  hosts: string[];
  since: number;
  /** The panel's queue, which outlives the thread: a role lost, or another item, takes this away. */
  queue: StoreQueue;
}) {
  const thread = useThread(hosts, since);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { store } = useSource();
  const { user, canWrite } = useRole();
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const set = fold(hosts);

  // Cosmos gives the text trimmed, and empties the field before the store has answered: a comment
  // that did not go through comes back as it was typed, unless something else was typed since.
  // The button of an empty field is disabled, which loses the focus: the field then takes it.
  const add = async (trimmed: string) => {
    const note = trimmed.replace(/\s*[\r\n]+\s*/g, ' ');
    const write = () => store.addNote(hosts, note, user);
    const added = await queue(`note ${set}: ${note}`, `Note added to ${set}`, write);
    if (added !== false) return;
    setText((now) => (now === '' ? text : now));
    if (field.current?.value === '' && focusIsLost()) field.current.focus();
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Thread</h3>
      <CommentThread
        label="Thread"
        emptyTitle={
          thread === null
            ? 'Reading the thread…'
            : thread.error !== null
              ? 'The thread could not be read.'
              : 'Nothing on these nodes yet.'
        }
        emptyDescription={thread?.error ?? undefined}
        composer={
          canWrite ? (
            <CommentComposer
              ref={field}
              value={text}
              onChange={setText}
              // Gives nothing back, on purpose: given a promise, Cosmos locks the field and shows a
              // spinner in the button until the answer.
              onSubmit={(trimmed) => void add(trimmed)}
              rows={1}
              label="Add a comment"
              labels={{ placeholder: `Add a comment… (signed ${user})` }}
            />
          ) : undefined
        }
      >
        {thread?.entries.map((entry) => (
          <Comment
            key={entry.id}
            author={entry.by}
            time={
              <time dateTime={new Date(entry.at).toISOString()}>
                {formatWhen(entry.at, now, timeZone)}
              </time>
            }
          >
            {/* The nodes as text: the panel's nodes are a table of links already. */}
            <span className="font-mono">{fold(entry.hosts)}</span> {saidOf(entry)}
          </Comment>
        ))}
      </CommentThread>
      {thread?.more === true && (
        <p className="text-sm">
          <Link href={journalHref(hosts)}>Older entries are in the Journal</Link>
        </p>
      )}
    </section>
  );
}
