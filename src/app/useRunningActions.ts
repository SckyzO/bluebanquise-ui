import { useMemo } from 'react';
import { selectActions, selectNow, useSnapshot, type DataSource } from '../data/source';
import type { JournalPage, JournalQuery } from '../data/model';
import { runningActions, type RunningAction } from '../data/runningActions';
import { HOUR } from '../data/validate';
import { useStoreRead } from '../pages/operations/useStoreRead';
import { useRole } from './role';

const askJournal = (
  source: DataSource,
  q: JournalQuery,
  signal: AbortSignal
): Promise<JournalPage> => source.queryJournal({ ...q, signal });

const NONE: RunningAction[] = [];

/** An action in batches ends some time after its page stops: no need to look at each tick. */
const LOOK_MS = 10_000;

/**
 * The actions that run now, whoever sent them, newest first, with those in batches that are over;
 * none for a viewer, who reads no action.
 * BBUI's journal says which batches go together, and why: it is read while something runs, and
 * without it each job is an action of its own.
 */
export function useRunningActions(): RunningAction[] {
  const { canRead } = useRole();
  const jobs = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const isRunning = canRead && jobs.some((job) => job.state === 'running');
  // The entry of an action is as old as its first batch: a whole cluster takes an hour and more. By
  // the hour, for a question that does not change at each tick.
  const since = Math.floor(now / HOUR) * HOUR - 6 * HOUR;
  const asked: JournalQuery | null = isRunning
    ? { text: '', chip: null, hosts: [], by: null, plan: null, since, offset: 0, limit: 200 }
    : null;
  const looked = Math.floor(now / LOOK_MS) * LOOK_MS;
  // Asked no more between two batches: the last answer stays.
  const entries = useStoreRead('running', asked, askJournal)?.value?.entries;
  return useMemo(
    () => (canRead ? runningActions(jobs, entries ?? [], looked) : NONE),
    [canRead, jobs, entries, looked]
  );
}
