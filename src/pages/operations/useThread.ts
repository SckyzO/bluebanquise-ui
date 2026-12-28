import { useRole } from '../../app/role';
import type { JournalEntry, JournalThread } from '../../data/model';
import type { DataSource } from '../../data/source';
import { useStoreRead } from './useStoreRead';

/** An issue's thread as the panel reads it, or why the store did not give it. */
export interface ThreadAnswer extends JournalThread {
  /**
   * Why the last read failed; null when the store answered. The entries beside it are those of the
   * last answer, none when there was none or when the reader may not read them any more.
   */
  error: string | null;
}

const NO_THREAD: JournalThread = { entries: [], more: false };

type Asked = { hosts: string[]; since: number };
const askThread = (source: DataSource, { hosts, since }: Asked, signal: AbortSignal) =>
  source.queryThread(hosts, since, signal);

/**
 * The thread of the nodes of `since`, oldest first. The map has the time of each, from when what was
 * written on it counts (UTC ms, 0 for no bound): the store is asked from the earliest, and an entry
 * stays when one of these nodes that it names counts it. `more` is what the store says. It asks
 * again when the board's revision moves, so a comment shows without a reload, and after a failure
 * (`useStoreRead`), and keeps the entries on screen meanwhile. Null until the first answer for these
 * nodes and their earliest time, so a panel that moves to another item never shows the last one's
 * thread, and for a viewer, who reads no thread: it never asks then. Another node's time moves as its
 * failures are read: that picks the entries again, and asks nothing.
 */
export function useThread(since: ReadonlyMap<string, number>): ThreadAnswer | null {
  const { canRead } = useRole();
  const asked: Asked = { hosts: [...since.keys()], since: Math.min(...since.values()) };
  const question = JSON.stringify(asked);
  const answer = useStoreRead(question, canRead ? asked : null, askThread);
  if (!canRead || answer?.question !== question) return null;
  const { entries, more } = answer.value ?? NO_THREAD;
  const counts = ({ hosts, at }: JournalEntry) =>
    hosts.some((host) => (since.get(host) ?? Infinity) <= at);
  return { entries: entries.filter(counts), more, error: answer.error };
}
