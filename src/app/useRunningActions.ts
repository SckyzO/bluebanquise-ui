import { useMemo, useState } from 'react';
import type { ActionJob, JournalPage, JournalQuery, Snapshot } from '../data/model';
import { runningActions, type RunningAction } from '../data/runningActions';
import { selectActions, useSnapshot, type DataSource } from '../data/source';
import { HOUR } from '../data/validate';
import { useStoreRead } from '../pages/operations/useStoreRead';
import { useRun } from './directorContext';
import { useRole } from './role';

const askJournal = (
  source: DataSource,
  q: JournalQuery,
  signal: AbortSignal
): Promise<JournalPage> => source.queryJournal({ ...q, signal });

const NO_JOBS: ActionJob[] = [];

/** An action in batches ends some time after its page stops: no need to look at each tick. */
const LOOK_MS = 10_000;
const selectLooked = (s: Snapshot) => Math.floor(s.now / LOOK_MS) * LOOK_MS;

const isSame = (a: readonly ActionJob[], b: readonly ActionJob[]) =>
  a.length === b.length && a.every((job, i) => job === b[i]);

/**
 * The actions that run now, whoever sent them, newest first, with those in batches that are over;
 * none for a viewer, who reads no action. BBUI's journal says which batches go together, and why: it
 * is read while something runs, and without it each job is an action of its own.
 */
export function useRunningActions(): RunningAction[] {
  const { canRead } = useRole();
  // After a reset of the demo, the jobs and the entries read before are another cluster's.
  const run = useRun();
  const listed = useSnapshot(selectActions);
  const jobs = canRead ? listed : NO_JOBS;
  const looked = useSnapshot(selectLooked);
  // The entry of an action is as old as its first batch: a whole cluster takes an hour and more. By
  // the hour, for a question that does not change at each look.
  const since = Math.floor(looked / HOUR) * HOUR - 6 * HOUR;
  const asked: JournalQuery | null = jobs.some((job) => job.state === 'running')
    ? { text: '', chip: null, hosts: [], by: null, plan: null, since, offset: 0, limit: 200 }
    : null;
  // Asked no more between two batches: the last answer stays.
  const question = `running ${run}`;
  const answer = useStoreRead(question, asked, askJournal);
  const entries = answer?.question === question ? answer.value?.entries : undefined;
  // The jobs of the actions in batches: a pack lists its last jobs only, and a send to thousands of
  // nodes pushes its own first batches out.
  const [{ of, kept }, setKept] = useState({ of: run, kept: NO_JOBS });
  const actions = useMemo(() => {
    const ids = new Set(jobs.map((job) => job.id));
    const gone = of === run ? kept.filter((job) => !ids.has(job.id)) : NO_JOBS;
    return canRead ? runningActions(jobs, gone, entries ?? [], looked) : [];
  }, [canRead, jobs, of, run, kept, entries, looked]);
  const inBatches = actions.flatMap((action) => (action.total === null ? [] : action.jobs));
  if (of !== run || !isSame(kept, inBatches)) setKept({ of: run, kept: inBatches });
  return actions;
}
