// The actions that run now on the cluster, whoever sent them, for the bell: a power change that goes
// in batches is one action, though each batch is a job of its own. Pure.
import { TAKE_OUT_OF_PRODUCTION, actionName, notSentName } from './actionNames';
import type { ActionJob, JournalEntry } from './model';

export interface RunningAction {
  /** Its first job's id. */
  id: string;
  pack: ActionJob['pack'];
  /** "Power reset". */
  name: string;
  by: string;
  /** Empty when neither the pack nor the journal has it, as for an action sent out of BBUI. */
  reason: string;
  since: number;
  /** Its jobs so far, oldest first. */
  jobs: ActionJob[];
  /** The nodes that were sent so far. */
  hosts: string[];
  /** How many nodes it is for, when it goes in batches; null for one request. */
  total: number | null;
  /** No more of it may come: kept for a window that was opened on it. */
  isOver: boolean;
}

/** An entry and its job are written by two clocks: how far apart they may be. */
const CLOCKS_MS = 60_000;

/**
 * How long an action in batches stays with no job that runs. The next batch comes 10 s after the one
 * before, or as it ends; past this, the page that sent them is gone, and nothing says so.
 */
export const BATCH_SILENCE_MS = 60_000;

const nameOf = (job: ActionJob) => actionName(job.pack, job.action);

/** Whether `job` is what the entry records: a take-out is a drain for its pack. */
const isOf = (job: ActionJob, { action, by, at }: JournalEntry) =>
  job.by === by &&
  job.started >= at - CLOCKS_MS &&
  (nameOf(job) === action ||
    (action === TAKE_OUT_OF_PRODUCTION && job.pack === 'slurm' && job.action === 'drain'));

/**
 * `jobs` as the packs list them, and the newest entries of the journal. Newest action first. An
 * action in batches stays once it is over: its last batches may start and end between two lists.
 */
export function runningActions(
  jobs: readonly ActionJob[],
  entries: readonly JournalEntry[],
  now: number
): RunningAction[] {
  const running: RunningAction[] = [];
  const taken = new Set<ActionJob>();
  const byStart = [...jobs].sort((a, b) => a.started - b.started);
  const actions = entries.filter((entry) => entry.kind === 'action');

  // The newest first: two sends of one user on the same nodes each keep their jobs.
  for (const entry of actions.filter((e) => e.batches !== null).sort((a, b) => b.at - a.at)) {
    const all = new Set(entry.hosts);
    const mine = byStart.filter(
      (job) => !taken.has(job) && isOf(job, entry) && job.hosts.every((host) => all.has(host))
    );
    if (mine.length === 0) continue;
    for (const job of mine) taken.add(job);
    const hosts = mine.flatMap((job) => job.hosts);
    const left = actions.find(
      ({ action, by, at, hosts: unsent }) =>
        action === notSentName(entry.action ?? '') &&
        by === entry.by &&
        at >= entry.at &&
        unsent.every((host) => all.has(host))
    );
    const isWhole = hosts.length + (left?.hosts.length ?? 0) >= all.size;
    const last = Math.max(...mine.map((job) => job.ended ?? job.started));
    const first = mine[0]!;
    running.push({
      id: first.id,
      pack: first.pack,
      name: nameOf(first),
      by: first.by,
      reason: entry.text,
      since: first.started,
      jobs: mine,
      hosts,
      total: all.size,
      isOver:
        !mine.some((job) => job.state === 'running') && (isWhole || now - last >= BATCH_SILENCE_MS),
    });
  }

  for (const job of byStart) {
    if (job.state !== 'running' || taken.has(job)) continue;
    const entry = actions.find((e) => {
      if (e.batches !== null || !isOf(job, e)) return false;
      const all = new Set(e.hosts);
      return job.hosts.every((host) => all.has(host));
    });
    running.push({
      id: job.id,
      pack: job.pack,
      name: nameOf(job),
      by: job.by,
      reason: job.reason || (entry?.text ?? ''),
      since: job.started,
      jobs: [job],
      hosts: job.hosts,
      total: null,
      isOver: false,
    });
  }
  return running.sort((a, b) => b.since - a.since);
}
