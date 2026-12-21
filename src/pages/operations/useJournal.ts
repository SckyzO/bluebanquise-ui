import { useEffect, useState } from 'react';
import type { JournalPage, JournalQuery, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';

const selectRevision = (s: Snapshot) => s.board.revision;

interface Answer {
  page: JournalPage | null;
  loading: boolean;
  error: string | null;
}

// What no query answers: nothing found, with no request.
const NOTHING: Answer = {
  page: { entries: [], total: 0, authors: [] },
  loading: false,
  error: null,
};

/**
 * The journal for `q`; `null` is a query that can match nothing (a group and a node with no host
 * in common), answered empty without a request. It asks again when the query or the board's
 * revision changes, so a write shows without a reload. The last page stays on screen while the
 * next one loads, and an answer to a query that is no longer the current one is dropped.
 * `loading` is true when the filters, the page or the kind change; a refresh, from the clock
 * sliding the window or from the revision, keeps the rows as they are.
 *
 * `chosen` names the window the user chose, a period or the time of a visit: a new one loads too.
 * Without it, every change of `since` is the clock's.
 */
export function useJournal(q: JournalQuery | null, chosen?: string | number): Answer {
  const source = useSource();
  const revision = useSnapshot(selectRevision);
  // The effect depends on the query's content, not on the identity of an object built per render.
  const key = q === null ? null : JSON.stringify(q);
  // What the user asked: the query, with the window the user chose in place of the time the clock
  // slides. The answer in state is loading until it belongs to this.
  const asked = q === null ? null : JSON.stringify({ ...q, since: chosen ?? 0 });
  const [answer, setAnswer] = useState<{
    asked: string;
    page: JournalPage | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (key === null || asked === null) return;
    let current = true;
    source.queryJournal(JSON.parse(key) as JournalQuery).then(
      (page) => {
        if (current) setAnswer({ asked, page, error: null });
      },
      (e: unknown) => {
        if (current) {
          const error = e instanceof Error ? e.message : 'The journal could not be read.';
          setAnswer({ asked, page: null, error });
        }
      }
    );
    return () => {
      current = false;
    };
    // `revision` is not read: it says the store may have changed.
  }, [source, key, asked, revision]);
  if (asked === null) return NOTHING;
  return {
    page: answer?.page ?? null,
    loading: answer?.asked !== asked,
    error: answer?.error ?? null,
  };
}
