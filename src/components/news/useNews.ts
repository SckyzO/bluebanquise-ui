// What is new since the visit, for every place that says it.
import { useMemo, useRef } from 'react';
import { useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { STORE_NAME, waitingForStore } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import {
  handoverOf,
  handoverText,
  newIssuesOf,
  type HandoverText,
  type NewIssue,
} from '../../pages/operations/handover';
import { missingTitle, type Missing } from '../../pages/operations/missing';
import type { NowData } from '../../pages/operations/useOperations';
import { sayFailure } from '../useStoreWrite';

export interface News extends HandoverText {
  /** All its counts together. 0 only with `unknown`. */
  total: number;
  /** The new issues, the newest first. */
  issues: NewIssue[];
  /**
   * With nothing to count, what has no fresh data, "Slurm has no fresh data since 08:50 UTC": that
   * nothing is new would be false.
   */
  unknown: string | null;
  /** Moves the visit to now, which empties the news everywhere. Whether it went through. */
  markSeen: () => Promise<boolean>;
}

/** Whether a source is missing, and not only awaited since the page opened. */
const isMissing = ({ since, read }: Missing) =>
  since !== null || read.asOf !== null || holds(read.failure);

/**
 * What is new since the last "Mark as seen", or in the last 24 hours with none. Null while there is
 * nothing to say: nothing is new, or the store, which has the last visit, has not answered yet.
 * A store that no longer gives its board, silent or refusing the read, may lack news too.
 *
 * "Mark as seen" is a personal marker, not an action on the cluster, so a viewer may use it and it
 * does not go through `useStoreWrite`. One mark at a time: a second click gets the answer of the
 * first. A toast says why one failed.
 */
export function useNews({ items, board, waiting }: NowData): News | null {
  const { store, can } = useSource();
  const { user, canRead } = useRole();
  const timeZone = useTimeZone();
  const snapshot = useSnapshot(selectSnapshot);
  const handover = useMemo(() => handoverOf(items, board, snapshot), [items, board, snapshot]);
  const issues = useMemo(
    () => newIssuesOf(items, handover.since, canRead),
    [items, handover.since, canRead]
  );
  const underWay = useRef<Promise<boolean> | null>(null);

  const { now, reads } = snapshot;
  if (waitingForStore(reads) !== null) return null;
  const text = handoverText(handover, canRead, now, timeZone, can);
  const total = text.counts.reduce((sum, { count }) => sum + count, 0);
  const oldBoard = holds(reads.board.failure)
    ? { read: reads.board, source: STORE_NAME, since: reads.board.asOf }
    : null;
  const missing = [waiting.detected ?? null, oldBoard].find((m) => m !== null && isMissing(m));
  if (total === 0 && !missing) return null;

  const mark = async () => {
    try {
      await store.markRead(user);
      return true;
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      sayFailure(e, 'Not marked as seen');
      return false;
    } finally {
      underWay.current = null;
    }
  };
  return {
    ...text,
    total,
    issues,
    unknown: total === 0 && missing ? missingTitle(missing, now, timeZone) : null,
    markSeen: () => (underWay.current ??= mark()),
  };
}
