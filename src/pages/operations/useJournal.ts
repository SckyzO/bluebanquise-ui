import type { JournalPage, JournalQuery } from '../../data/model';
import type { DataSource } from '../../data/source';
import { useStoreRead } from './useStoreRead';

interface Answer {
  page: JournalPage | null;
  loading: boolean;
  /** Why the last read failed. Beside a page, that page is the last answer. */
  error: string | null;
}

// What no query answers: nothing found, with no request.
const NOTHING: Answer = {
  page: { entries: [], total: 0, authors: [] },
  loading: false,
  error: null,
};

const askJournal = (source: DataSource, q: JournalQuery, signal: AbortSignal) =>
  source.queryJournal({ ...q, signal });

/**
 * The journal for `q`; `null` is a query that can match nothing (a group and a node with no host
 * in common), answered empty without a request. It asks again when the query or the board's
 * revision changes, so a write shows without a reload, and after a failure (`useStoreRead`). The
 * last page stays on screen while the next one loads, and an answer to a query that is no longer the
 * current one is dropped. `loading` is true when the filters, the page or the kind change; a refresh,
 * from the clock sliding the window or from the revision, keeps the rows as they are, and so does
 * one that fails, whose `error` comes beside them until another question loads.
 *
 * `chosen` names the window the user chose, a period or the time of a visit: a new one loads too.
 * Without it, every change of `since` is the clock's.
 */
export function useJournal(q: JournalQuery | null, chosen?: string | number): Answer {
  // What the user asked: the query, with the window the user chose in place of the time the clock
  // slides. The answer is loading until it belongs to this.
  const question = JSON.stringify({ ...q, since: chosen ?? 0 });
  const answer = useStoreRead(question, q, askJournal);
  if (q === null) return NOTHING;
  const page = answer?.value ?? null;
  const loading = answer?.question !== question;
  // The rows of the question before, which nobody refreshes any more.
  const isLeft = loading && page !== null && page.entries.length > 0;
  return { page, loading, error: isLeft ? null : (answer?.error ?? null) };
}
