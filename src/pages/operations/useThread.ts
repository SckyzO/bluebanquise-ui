import { useEffect, useState } from 'react';
import { useRole } from '../../app/role';
import type { JournalThread, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';

const selectRevision = (s: Snapshot) => s.board.revision;

/** An issue's thread as the panel reads it, or why the store did not give it. */
export interface ThreadAnswer extends JournalThread {
  /** The store's refusal of the last read; null when it answered. With one, no entry. */
  error: string | null;
}

/**
 * The thread of `hosts` since `since` (UTC ms, 0 for no bound), oldest first, as the store gives
 * it. It asks again when the board's revision moves, so a comment shows without a reload, and keeps
 * the entries on screen meanwhile. Null until the first answer for these nodes and this time, so a
 * panel that moves to another item never shows the last one's thread, and for a viewer, who reads
 * no thread: it never asks then. An answer to an earlier request is dropped.
 */
export function useThread(hosts: string[], since: number): ThreadAnswer | null {
  const source = useSource();
  const { canRead } = useRole();
  const revision = useSnapshot(selectRevision);
  // The effect depends on what is asked, not on the identity of an array built per render.
  const key = canRead ? JSON.stringify([hosts, since]) : null;
  const [answer, setAnswer] = useState<{ key: string; thread: ThreadAnswer } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    const [asked, from] = JSON.parse(key) as [string[], number];
    source.queryThread(asked, from).then(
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
  return key !== null && answer?.key === key ? answer.thread : null;
}
