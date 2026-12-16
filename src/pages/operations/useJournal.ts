import { useEffect, useState } from 'react';
import type { JournalPage, JournalQuery, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';

const selectRevision = (s: Snapshot) => s.board.revision;

interface Answer {
  page: JournalPage | null;
  loading: boolean;
  error: string | null;
}

/**
 * The journal for `q`. It asks again when the query or the board's revision changes, so a write
 * (the user's own, or another user's, in phase 2) shows without a reload. The last page stays on
 * screen while the next one loads, and an answer to a query that is no longer the current one is
 * dropped.
 */
export function useJournal(q: JournalQuery): Answer {
  const source = useSource();
  const revision = useSnapshot(selectRevision);
  // The effect depends on the query's content, not on the identity of an object built per render.
  const key = JSON.stringify(q);
  // The request an answer belongs to: the answer in state is loading until it is the current one.
  const request = `${revision}:${key}`;
  const [answer, setAnswer] = useState<{
    request: string;
    page: JournalPage | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    source.queryJournal(JSON.parse(key) as JournalQuery).then(
      (page) => {
        if (current) setAnswer({ request, page, error: null });
      },
      (e: unknown) => {
        if (current) {
          const error = e instanceof Error ? e.message : 'The journal could not be read.';
          setAnswer({ request, page: null, error });
        }
      }
    );
    return () => {
      current = false;
    };
  }, [source, key, request]);
  return {
    page: answer?.page ?? null,
    loading: answer?.request !== request,
    error: answer?.error ?? null,
  };
}
