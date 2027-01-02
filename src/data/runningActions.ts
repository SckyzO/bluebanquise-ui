// The actions that run now on the cluster, whoever sent them, for the bell: a power change that goes
// in batches is one action, though each batch is a job of its own. Pure.
import { TAKE_OUT_OF_PRODUCTION, actionName, notSentName } from './actionNames';
import type { ActionJob, JournalEntry } from './model';

export interface RunningAction {
  /** Its journal entry's id for an action in batches, its job's for one request. */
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
 * before, or as it ends, and a hidden tab may send it a minute late, which a live site lists up to
 * 30 s later. Past this, the page that sent them is gone, and nothing says so.
 */
export const BATCH_SILENCE_MS = 120_000;

const nameOf = (job: ActionJob) => actionName(job.pack, job.action);

/** An entry of the journal, with the jobs that it started. */
interface Sending {
  entry: JournalEntry;
  all: Set<string>;
  jobs: ActionJob[];
  /** The nodes of `jobs`. */
  sent: Set<string>;
}

/**
 * Whether `entry` may have started `job`: a take-out is a drain for its pack. An action sends each
 * node once, so a job on a node that it sent is another action.
 */
const mayBeOf = (job: ActionJob, { entry, all, sent }: Sending) =>
  job.by === entry.by &&
  (nameOf(job) === entry.action ||
    (entry.action === TAKE_OUT_OF_PRODUCTION && job.pack === 'slurm' && job.action === 'drain')) &&
  // One request goes as it is written, batches later too.
  job.started >= entry.at - CLOCKS_MS &&
  (entry.batches !== null || job.started <= entry.at + CLOCKS_MS) &&
  job.hosts.every((host) => all.has(host) && !sent.has(host));

/**
 * `jobs` as the packs list them, those that they listed before (`gone`), which a send of many batches
 * pushes out, and the newest entries of the journal. Newest action first. An action in batches stays
 * once it is over: its last batches may start and end between two lists.
 */
export function runningActions(
  jobs: readonly ActionJob[],
  gone: readonly ActionJob[],
  entries: readonly JournalEntry[],
  now: number
): RunningAction[] {
  const actions = entries.filter((entry) => entry.kind === 'action');
  const sendings = actions
    .map((entry): Sending => ({ entry, all: new Set(entry.hosts), jobs: [], sent: new Set() }))
    .sort((a, b) => b.entry.at - a.entry.at);
  const listed = new Set(jobs);
  const isRunning = (job: ActionJob) => job.state === 'running' && listed.has(job);

  const running: RunningAction[] = [];
  for (const job of [...gone, ...jobs].sort((a, b) => a.started - b.started)) {
    const fits = sendings.filter((one) => mayBeOf(job, one));
    // The last send before it, or else the first one after it, by the clock of the pack.
    const sending = fits.find(({ entry }) => entry.at <= job.started) ?? fits.at(-1);
    if (sending !== undefined) {
      sending.jobs.push(job);
      for (const host of job.hosts) sending.sent.add(host);
      if (sending.entry.batches !== null) continue;
    }
    if (!isRunning(job)) continue;
    running.push({
      id: job.id,
      pack: job.pack,
      name: nameOf(job),
      by: job.by,
      reason: job.reason || (sending?.entry.text ?? ''),
      since: job.started,
      jobs: [job],
      hosts: job.hosts,
      total: null,
      isOver: false,
    });
  }

  for (const { entry, all, jobs: mine, sent } of sendings) {
    const first = mine[0];
    if (entry.batches === null || first === undefined) continue;
    // Sent, or left unsent: an entry for each batch that the pack refused, and one for a stop.
    const settled = new Set(sent);
    for (const { action, by, at, hosts } of actions) {
      if (action !== notSentName(entry.action ?? '') || by !== entry.by || at < entry.at) continue;
      if (hosts.every((host) => all.has(host))) for (const host of hosts) settled.add(host);
    }
    const last = Math.max(...mine.map((job) => job.ended ?? job.started));
    running.push({
      id: entry.id,
      pack: first.pack,
      name: nameOf(first),
      by: first.by,
      reason: entry.text,
      since: first.started,
      jobs: mine,
      hosts: [...sent],
      total: all.size,
      isOver: !mine.some(isRunning) && (settled.size >= all.size || now - last >= BATCH_SILENCE_MS),
    });
  }
  return running.sort((a, b) => b.since - a.since);
}
