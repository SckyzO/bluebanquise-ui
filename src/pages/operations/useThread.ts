import { useEffect, useState } from 'react';
import { useRole } from '../../app/role';
import type { JournalEntry, JournalThread, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';

const selectRevision = (s: Snapshot) => s.board.revision;

/** An issue's thread as the panel reads it, or why the store did not give it. */
export interface ThreadAnswer extends JournalThread {
  /** The store's refusal of the last read; null when it answered. With one, no entry. */
  error: string | null;
}

/**
 * The thread of the nodes of `since`, oldest first. The map has the time of each, from when what was
 * written on it counts (UTC ms, 0 for no bound): the store is asked from the earliest, and an entry
 * stays when one of these nodes that it names counts it. `more` is what the store says. It asks
 * again when the board's revision moves, so a comment shows without a reload, and keeps the entries
 * on screen meanwhile. Null until the first answer for these nodes and their earliest time, so a
 * panel that moves to another item never shows the last one's thread, and for a viewer, who reads no
 * thread: it never asks then. Another node's time moves as its failures are read: that picks the
 * entries again, and asks nothing. An answer to an earlier request is dropped.
 */
export function useThread(since: ReadonlyMap<string, number>): ThreadAnswer | null {
  const source = useSource();
  const { canRead } = useRole();
  const revision = useSnapshot(selectRevision);
  // The effect depends on what is asked, not on the identity of a map built per render.
  const key = canRead ? JSON.stringify([[...since.keys()], Math.min(...since.values())]) : null;
  const [answer, setAnswer] = useState<{ key: string; thread: ThreadAnswer } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    const [hosts, from] = JSON.parse(key) as [string[], number];
    source.queryThread(hosts, from).then(
      (thread) => {
        if (current) setAnswer({ key, thread: { ...thread, error: null } });
      },
      (e: unknown) => {
        if (!current) return;
        const error = e instanceof Error ? e.message : 'The thread could not be read.';
        setAnswer({ key, thread: { entries: [], more: false, error } });
      }
    );
    return () => {
      current = false;
    };
    // `revision` is not read: it says the store may have changed.
  }, [source, key, revision]);
  if (key === null || answer?.key !== key) return null;
  const counts = ({ hosts, at }: JournalEntry) =>
    hosts.some((host) => (since.get(host) ?? Infinity) <= at);
  return { ...answer.thread, entries: answer.thread.entries.filter(counts) };
}
