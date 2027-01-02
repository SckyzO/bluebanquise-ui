// The thread of an issue: what was written and done on its nodes since it started, oldest
// first, from the store's thread read, not the paged journal; under it, a comment, one note on every
// node of the item, checked or not. Operators only: it holds notes and reasons.
import { Comment, CommentComposer, CommentThread, Link } from '@sckyzo/cosmos-react';
import { useRef } from 'react';
import { usePortraitOf } from '../../app/portraits';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import { useRemoveText } from '../../components/useRemoveText';
import type { StoreQueue } from '../../components/useStoreWrite';
import { countedNames, fold } from '../../data/nodeset';
import { selectNow, useSnapshot, useSource } from '../../data/source';
import { STORE_TEXT_MAX } from '../../data/validate';
import { EntryWords } from './EntryWords';
import { removable } from './removable';
import { useThread } from './useThread';

/**
 * The Journal on these nodes: where the entries the thread left out are, within its 90 days. No
 * `since`, which the Journal reads as the last visit.
 */
function journalHref(hosts: readonly string[]): string {
  const params = new URLSearchParams({ tab: 'journal', node: fold([...hosts]) });
  return `/operations?${params}`;
}

/**
 * The thread of `hosts`, each since its own time (`since`), and its composer where the user can
 * write. Enter sends a comment and Shift+Enter adds a line; on a touch screen Enter adds one, and the
 * button sends. The field counts its 1000 characters at most. A text the store refuses stays in the
 * field, and the toast says why. An admin has a "…" at the end of each text, to remove it.
 */
export function Thread({
  hosts,
  since,
  queue,
}: {
  hosts: string[];
  /** By node, from when what was written on it counts, in ms: 0 for no bound. */
  since: ReadonlyMap<string, number>;
  /** The panel's queue, which outlives the thread: a role lost, or another item, takes this away. */
  queue: StoreQueue;
}) {
  const thread = useThread(since);
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const { store } = useSource();
  const { user, canWrite } = useRole();
  const portraitOf = usePortraitOf();
  const set = fold(hosts);
  const heading = useRef<HTMLHeadingElement>(null);
  const { menuOf, dialog } = useRemoveText(heading);
  const when = (at: number) => formatWhen(at, now, timeZone);

  // The composer keeps the text of a note that did not go through, and gives the field the focus,
  // unless the user has gone to another control meanwhile.
  const add = async (note: string) => {
    const write = () => store.addNote(hosts, note, user);
    return (
      (await queue(`note ${set}: ${note}`, `Note added to ${countedNames(hosts)}`, write)) !== false
    );
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 ref={heading} className="text-sm font-semibold">
        Thread
      </h3>
      {/* With no entry, the thread says it in their place. */}
      {thread !== null && thread.entries.length > 0 && <RefreshError error={thread.error} />}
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
              onSubmit={add}
              submitOnEnter
              rows={1}
              maxLength={STORE_TEXT_MAX}
              label="Add a comment"
              labels={{ placeholder: `Add a comment… (signed ${user})` }}
            />
          ) : undefined
        }
      >
        {thread?.entries.map((entry) => {
          // The nodes as text: the panel's nodes are a table of links already.
          const said = (
            <>
              <span className="font-mono">{fold(entry.hosts)}</span>{' '}
              <EntryWords entry={entry} when={when} />
            </>
          );
          const text = removable(entry);
          const menu = text === null ? null : menuOf(text);
          return (
            <Comment
              key={entry.id}
              author={entry.by}
              avatarSrc={portraitOf(entry.by)}
              time={<time dateTime={new Date(entry.at).toISOString()}>{when(entry.at)}</time>}
            >
              {menu === null ? (
                said
              ) : (
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">{said}</div>
                  {menu}
                </div>
              )}
            </Comment>
          );
        })}
      </CommentThread>
      {thread?.more === true && (
        <p className="text-sm">
          <Link href={journalHref(hosts)}>Older entries are in the Journal</Link>
        </p>
      )}
      {dialog}
    </section>
  );
}
