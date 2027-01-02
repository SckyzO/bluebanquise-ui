// Where each node of an action is, in groups: what the result of an action shows, read from the one
// job or the several that it started. Pure.
import { formatClock } from '../../app/time';
import { countText } from '../../data/clusterSize';
import {
  byReason,
  doneHosts,
  failedHosts,
  hasNoResult,
  reasonOf,
  type Failure,
} from '../../data/jobResult';
import type { ActionJob } from '../../data/model';
import { compare } from '../../data/units';
import { NOT_SENT_ROLE, NOT_SENT_STOPPED, type BatchState, type SentAction } from './useBatches';

/** An action as its result reads it: one that this tab sent, or a job of anybody. */
export type Sent = Omit<SentAction, 'key'> & {
  /**
   * Batches that another page sends, known once they are sent: `hosts` are the nodes so far, `total`
   * all of them, and `isSending` until the last one ends.
   */
  elsewhere?: { total: number; isSending: boolean };
};

/** Nodes that are at the same point, and the words for it. */
export interface Group {
  why: string;
  hosts: string[];
}

export interface ActionResult {
  done: string[];
  /** What Alertmanager answered, and for which nodes; empty for an action on a pack. */
  answers: Group[];
  failures: Failure[];
  /** The nodes of each job that ended with no result for any: some may have been done. */
  lost: { job: ActionJob; hosts: string[] }[];
  /** Asked of a pack, which has not answered yet. */
  running: Group[];
  /** Nothing is asked of a pack for these yet: they go later. */
  waiting: Group[];
  /** Never sent, unless somebody asks for it again. */
  notSent: Group[];
  /** Whether a pack has said something of a node: before it, no count is known. */
  isKnown: boolean;
}

/** What a batch left unsent by BBUI says; any other text is the refusal of the pack. */
const LEFT: ReadonlySet<string> = new Set([NOT_SENT_ROLE, NOT_SENT_STOPPED]);

const theirs = (hosts: readonly string[]) => (hosts.length === 1 ? 'its' : 'their');

/** "batch 2", "batches 2 and 3", "batches 3 to 40", "batches 1, 3 and 4": by their place, in order. */
function callsText(call: string, at: readonly number[]): string {
  const many = call === 'batch' ? 'batches' : `${call}s`;
  const first = at[0]! + 1;
  const last = at.at(-1)! + 1;
  if (at.length === 1) return `${call} ${first}`;
  if (last - first >= at.length) {
    const before = at.slice(0, -1).map((i) => i + 1);
    return `${many} ${before.join(', ')} and ${last}`;
  }
  return `${many} ${first} ${at.length === 2 ? 'and' : 'to'} ${last}`;
}

/** The batches that still wait for their turn, with their place. */
const leftOf = (batches: readonly BatchState[]) =>
  batches
    .map((batch, at) => ({ batch, at }))
    .filter(({ batch }) => batch.job === null && batch.refused === null);

/**
 * Whether the next batch has no time to give: a part of a power off goes when the one before ends,
 * and so does a batch that is late behind a slow job.
 */
export function hasNoTime({ batches }: Pick<Sent, 'batches'>, now: number): boolean {
  const next = leftOf(batches ?? [])[0]?.batch;
  return next !== undefined && (next.due === null || next.due <= now);
}

/** Up to here each batch left says its time; past it, the first and the last. */
const TIMES_SAID = 3;

/** "Not sent yet: batch 3 at 09:00:20, batch 4 at 09:00:30"; with no time, "Not sent yet: part 2". */
function waitingText(
  call: string,
  left: ReturnType<typeof leftOf>,
  noTime: boolean,
  timeZone: string | undefined
): string {
  const calls = callsText(
    call,
    left.map(({ at }) => at)
  );
  if (noTime) return `Not sent yet: ${calls}`;
  const clock = ({ batch }: (typeof left)[number]) => formatClock(batch.due!, timeZone);
  if (left.length <= TIMES_SAID) {
    return `Not sent yet: ${left.map((one) => `${call} ${one.at + 1} at ${clock(one)}`).join(', ')}`;
  }
  return `Not sent yet: ${calls}, from ${clock(left[0]!)} to ${clock(left.at(-1)!)}`;
}

/** Puts each node of a job where its result says, as `resultOf` gathers them. */
interface Tally {
  done: string[];
  failed: { host: string; reason: string }[];
  lost: Map<string, { job: ActionJob; hosts: string[] }>;
  running: string[];
}

/** Adds `hosts`, which `job` was asked for; undefined for a job that no list has shown yet. */
function add(to: Tally, hosts: readonly string[], job: ActionJob | undefined): void {
  if (job === undefined || job.state === 'running') {
    for (const host of hosts) {
      const result = job?.results[host];
      if (result === undefined) to.running.push(host);
      else if (result.ok) to.done.push(host);
      else to.failed.push({ host, reason: reasonOf(job!, host) });
    }
    return;
  }
  if (hasNoResult(job)) {
    // Two batches that went in one request share their job.
    const lost = to.lost.get(job.id) ?? { job, hosts: [] };
    lost.hosts.push(...hosts);
    to.lost.set(job.id, lost);
    return;
  }
  const mine = { ...job, hosts: [...hosts] };
  to.done.push(...doneHosts(mine));
  for (const host of failedHosts(mine)) to.failed.push({ host, reason: reasonOf(job, host) });
}

/** Whether it has a key, without a list of them all. */
function hasAny(results: object): boolean {
  for (const _ in results) return true;
  return false;
}

const group = (why: string, hosts: string[]): Group[] =>
  hosts.length === 0 ? [] : [{ why, hosts: hosts.sort(compare) }];

/**
 * Where each node of the action is now. `jobs` are its jobs as last seen. `call` is the word for its
 * batches, and `noTime` what `hasNoTime` says of the next one.
 */
export function resultOf(
  sent: Pick<
    Sent,
    'hosts' | 'jobs' | 'batches' | 'asking' | 'maintenance' | 'answered' | 'elsewhere'
  >,
  jobs: ReadonlyMap<string, ActionJob>,
  {
    call,
    noTime,
    timeZone,
  }: { call: 'batch' | 'part'; noTime: boolean; timeZone: string | undefined }
): ActionResult {
  const { hosts, batches, maintenance, answered } = sent;
  const tally: Tally = { done: [], failed: [], lost: new Map(), running: [] };
  const answers: Group[] = [];
  let running: Group[] = [];
  let waiting: Group[] = [];
  const notSent: Group[] = [];
  const isKnown =
    answered !== null ||
    sent.jobs.some((id) => {
      const job = jobs.get(id);
      if (job === undefined) return false;
      return job.state === 'running' ? hasAny(job.results) : !hasNoResult(job);
    });
  const jobOf = (id: string | null) => (id === null ? undefined : jobs.get(id));

  if (answered !== null) {
    tally.done.push(...hosts);
    const byText = new Map<string, string[]>();
    for (const host of hosts) {
      const text = answered[host];
      if (text === undefined) continue;
      const on = byText.get(text);
      if (on === undefined) byText.set(text, [host]);
      else on.push(host);
    }
    for (const [why, on] of byText) answers.push({ why, hosts: on });
  } else if (maintenance !== null) {
    const drain = jobOf(sent.jobs[0]!);
    // The pack says a drain worked node by node: maintenance goes to these alone (`takeOutNext`).
    const drained = hosts.filter((host) => drain?.results[host]?.ok === true);
    const isDrained = new Set(drained);
    const rest = hosts.filter((host) => !isDrained.has(host));
    if (drain?.state === 'success') {
      for (const host of rest) tally.failed.push({ host, reason: reasonOf(drain, host) });
    } else add(tally, rest, drain);
    const draining = tally.running;
    tally.running = [];
    if (maintenance.refused === NOT_SENT_ROLE) {
      // The drain took them, and a change of role kept the rest back.
      const why = `Drained, but ${theirs(drained)} maintenance was not sent: your role changed.`;
      notSent.push(...group(why, drained));
    } else if (maintenance.refused !== null) {
      for (const host of drained) tally.failed.push({ host, reason: maintenance.refused });
    } else if (maintenance.job !== null) add(tally, drained, jobOf(maintenance.job));
    else waiting = group('Drained, maintenance next', drained);
    running = [
      ...group('Draining in Slurm', draining),
      ...group(`Starting ${theirs(tally.running)} maintenance`, tally.running),
    ];
  } else if (batches !== null) {
    const at: number[] = [];
    for (const [i, batch] of batches.entries()) {
      if (batch.refused !== null) {
        if (LEFT.has(batch.refused)) continue;
        for (const host of batch.hosts) tally.failed.push({ host, reason: batch.refused });
      } else if (batch.job !== null) {
        const before = tally.running.length;
        add(tally, batch.hosts, jobOf(batch.job));
        if (tally.running.length > before) at.push(i);
      }
    }
    if (at.length > 0) running = group(`Running: ${callsText(call, at)}`, tally.running);
    for (const why of LEFT) {
      const left = batches.filter((batch) => batch.refused === why);
      notSent.push(
        ...group(
          why,
          left.flatMap((batch) => batch.hosts)
        )
      );
    }
    const left = leftOf(batches);
    const names = left.flatMap(({ batch }) => batch.hosts);
    if (sent.asking) notSent.push(...group('Not sent: this tab was asleep.', names));
    else if (left.length > 0) waiting = group(waitingText(call, left, noTime, timeZone), names);
  } else {
    if (sent.elsewhere === undefined) add(tally, hosts, jobOf(sent.jobs[0]!));
    else for (const job of sent.jobs.map(jobOf)) add(tally, job?.hosts ?? [], job);
    const isPlain = isKnown || sent.elsewhere !== undefined;
    running = group(isPlain ? 'Running' : 'Running: the results come when it ends', tally.running);
  }

  tally.failed.sort((a, b) => compare(a.host, b.host));
  return {
    done: tally.done.sort(compare),
    answers,
    failures: byReason(tally.failed),
    lost: [...tally.lost.values()].map(({ job, hosts: on }) => ({ job, hosts: on.sort(compare) })),
    running,
    waiting,
    notSent,
    isKnown,
  };
}

/** How many nodes these groups hold. */
export const sizeOf = (groups: readonly { hosts: readonly unknown[] }[]): number =>
  groups.reduce((n, { hosts }) => n + hosts.length, 0);

/** Whether no node is left to wait for: what was not sent is not waited for, unless BBUI asks. */
export const isOver = ({ running, waiting }: ActionResult, { asking, elsewhere }: Sent): boolean =>
  running.length === 0 && waiting.length === 0 && !asking && elsewhere?.isSending !== true;

/**
 * The count of the title: "7 of 12 done", "17 of 200 failed", "stopped, 100 of 200 done". A pack may
 * say nothing of its nodes before it has done them all: then "running on 24 nodes", and never a
 * count that nobody knows.
 */
export function countOf(result: ActionResult, sent: Sent): string {
  const total = sent.elsewhere?.total ?? sent.hosts.length;
  const of = `of ${countText(total)}`;
  const failed = sizeOf(result.failures);
  const lost = sizeOf(result.lost);
  const notSent = sizeOf(result.notSent);
  const over = isOver(result, sent);
  if (!over && sent.elsewhere !== undefined) {
    return `running, ${countText(sent.hosts.length)} nodes sent so far`;
  }
  if (total === 1) {
    const host = sent.hosts[0]!;
    if (!over) return `running on ${host}`;
    if (lost > 0) return `no result for ${host}`;
    if (notSent > 0) return `${host} ${sent.maintenance === null ? 'not sent' : 'drained only'}`;
    return `${host} ${failed > 0 ? 'failed' : 'done'}`;
  }
  const isStopped = (notSent > 0 && !sent.asking) || sent.hosts.length < total;
  const stopped = isStopped ? 'stopped, ' : '';
  if (!over && !result.isKnown) {
    const asked = total - sizeOf(result.waiting) - notSent;
    if (sent.batches === null) return `running on ${countText(total)} nodes`;
    return `${isStopped ? stopped : 'running, '}${countText(asked)} ${of} nodes sent`;
  }
  if (over && failed > 0) return `${stopped}${countText(failed)} ${of} failed`;
  if (over && lost > 0) {
    return `${stopped}no result for ${lost === total ? `the ${countText(total)} nodes` : `${countText(lost)} ${of}`}`;
  }
  return `${stopped}${countText(result.done.length)} ${of} done`;
}

/** "4 batches of 50", or "2 of 4 batches sent" once some are left behind; null for one request. */
export function callsOf({ batches, asking }: Sent, call: 'batch' | 'part'): string | null {
  if (batches === null) return null;
  const many = call === 'batch' ? 'batches' : 'parts';
  const sent = batches.filter((batch) => batch.job !== null).length;
  if (asking || batches.some((batch) => batch.refused !== null)) {
    return `${sent} of ${batches.length} ${many} sent`;
  }
  return `${batches.length} ${many} of ${batches[0]!.hosts.length}`;
}

/**
 * The sentence over the groups: which batch runs and when the next one goes, "Batch 2 of 4 is
 * running. The next one goes at 09:00:20.", or which of its two steps a take-out is at. null when
 * nothing comes next.
 */
export function nextText(
  sent: Sent,
  { running, waiting }: ActionResult,
  jobs: ReadonlyMap<string, ActionJob>,
  {
    call,
    noTime,
    isMine,
    timeZone,
  }: {
    call: 'batch' | 'part';
    noTime: boolean;
    /** Whether the reader sent it. */
    isMine: boolean;
    timeZone: string | undefined;
  }
): string | null {
  const { batches, maintenance } = sent;
  if (sent.elsewhere?.isSending) {
    const who = isMine ? 'Another page of yours' : sent.by;
    return `${who} sends it in batches. The next ones show here once sent.`;
  }
  if (maintenance !== null) {
    if (running.length === 0 && waiting.length === 0) return null;
    const isOne = sent.hosts.length === 1;
    if (maintenance.job !== null) {
      return `Step 2 of 2: Supervision starts ${isOne ? 'its' : 'their'} maintenance.`;
    }
    return `Step 1 of 2: Slurm drains the ${isOne ? 'node. Its' : 'nodes. Their'} maintenance starts when this ends.`;
  }
  const next = batches === null || sent.asking ? undefined : leftOf(batches)[0];
  if (batches === null || next === undefined) return null;
  const isRunning = ({ job }: BatchState) =>
    job !== null && (jobs.get(job)?.state ?? 'running') === 'running';
  const at = batches.flatMap((batch, i) => (isRunning(batch) ? [i] : []));
  const goes = noTime
    ? `The next one goes when ${at.length > 1 ? 'they end' : 'this one ends'}.`
    : `The next one goes at ${formatClock(next.batch.due!, timeZone)}.`;
  // Nothing runs: the last one sent has ended, or its pack refused it.
  if (at.length === 0) {
    const last = callsText(call, [next.at - 1]);
    const how = batches[next.at - 1]!.refused === null ? 'has ended' : 'was refused';
    const ended = `${last[0]!.toUpperCase()}${last.slice(1)} of ${batches.length} ${how}.`;
    return noTime ? ended : `${ended} ${goes}`;
  }
  const calls = callsText(call, at);
  return `${calls[0]!.toUpperCase()}${calls.slice(1)} of ${batches.length} ${at.length > 1 ? 'are' : 'is'} running. ${goes}`;
}
