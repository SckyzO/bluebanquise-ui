import { Toaster, toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRun } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { notSentName } from '../../data/actionNames';
import { countText } from '../../data/clusterSize';
import type { ActionJob } from '../../data/model';
import { refusalOf, type ActionRequest } from '../../data/runAction';
import { selectActions, useSnapshot, useSource } from '../../data/source';
import { REASON_ASKS, askOf, requestOf } from '../actionAsks';
import { noticeText } from '../noticeText';
import { useRunAction, warnNotJournaled } from '../useRunAction';
import { nameOf, noticeTitle } from './actionText';
import { BATCH_TOASTS, dismissBatchToast, toastAsking, toastSending } from './batchToasts';
import {
  BATCH_GAP_MS,
  aboutTime,
  callName,
  dueNow,
  inOneRequest,
  jobWaitMs,
  notSentText,
  roleRefusal,
} from './guards';
import { takeOutNext } from './takeOut';
import {
  BatchContext,
  NOT_SENT_ROLE,
  NOT_SENT_STOPPED,
  hasBatchesLeft,
  type BatchState,
  type Batches,
  type SendKey,
  type SentAction,
} from './useBatches';

// What the journal says of the hosts a role change left unsent.
const ROLE_CHANGED = 'the role changed';
// What it says of the hosts that somebody left unsent.
const STOPPED = 'stopped';
// What it says of the hosts that a Log out left unsent.
const LOGGED_OUT = 'logged out';

// The toast that stays counts this batch: it has none of its own.
const COUNTED = () => null;

/** The toast of the hosts a role change left unsent: the dialog that sent them may be closed. */
function toastRoleLost(key: SendKey, hosts: string[]) {
  toast.error(`${noticeTitle(key, hosts)}: not sent`, {
    description: noticeText(hosts, 'Your role changed.'),
  });
}

/**
 * The time gone since it was made, in ms, by `Date.now()`: `performance.now()` may stand still while
 * a laptop sleeps, and would miss the night. A clock set back counts as no time gone.
 */
function stopwatch(): () => number {
  let gone = 0;
  let last = Date.now();
  return () => {
    const now = Date.now();
    gone += Math.max(0, now - last);
    last = now;
    return gone;
  };
}

/** A power change whose batches are not all sent. */
interface Sending {
  /** Sends what is due, or sets the timer for it. */
  wake(): void;
  /** Shows its toast as things stand, unless its result is open. */
  tell(): void;
  stop(): void;
  resume(): void;
  /** Sends nothing more, and the journal says so: who sent it logs out. */
  leave(): void;
  /** Sends nothing more and says nothing: the cluster goes. */
  drop(): void;
}

/**
 * Hands the jobs over on each new snapshot. The runner mounts it only while a job that something
 * waits for runs: it does not read every snapshot for nothing.
 */
function JobWatch({ onJobs }: { onJobs(jobs: ActionJob[]): void }) {
  const actions = useSnapshot(selectActions);
  useEffect(() => {
    onJobs(actions);
  }, [actions, onJobs]);
  return null;
}

/** How many actions this tab holds, for their result to open again. */
const KEPT = 50;

/**
 * A step sent after the action's first call: its job, else why it did not go, the pack's message,
 * or null when the role lost the right to send it.
 */
type Step = { job: string } | { refused: string | null };

/**
 * Sends what an action does after its first call, from the Shell, so that a page change stops none
 * of it: the power changes that take several calls, and the take-outs' Start maintenance.
 *
 * A power change's first batch goes at once and writes the one journal entry, with every host and
 * the number of batches; the others write nothing, and go through the role gate as they are sent.
 * Each goes `BATCH_GAP_MS` after the one before and never before the job of that one has ended, or
 * `jobWaitMs`; a part of a power off, as soon as it has. A browser slows the timers of a hidden tab
 * down, so a timer only wakes the page, and the clock says what is due (`dueNow`): the batches that
 * are late go together, in one request. A page that slept too long asks first. A toast stays while
 * batches are left, with a button that stops them, and counts them: a batch that goes, or whose job
 * ends well, has no toast of its own meanwhile (`counts`). One that is refused or fails keeps its own.
 * The toast waits while the result of its action is open, which has the same count and button, and
 * nothing else of the action has a toast meanwhile.
 *
 * A role that lost the right, or somebody who stops them, leaves the rest unsent: the batches say so,
 * and an entry "Power reset not sent" names their hosts. A batch the pack refuses is left unsent the
 * same way, and the next ones go on; several refused together go again one by one first, since the
 * pack did nothing of them. The tab closing stops what is left: the dialog says to keep it open.
 *
 * A take-out's drain, sent by `useNodeAction`, wrote its one entry. Once the drain job ends, Start
 * maintenance goes to the nodes it took, through the role gate, and writes nothing; not sent, it is
 * said as a batch is, "Start maintenance not sent".
 *
 * A Log out of the demo takes the Shell away and leaves the cluster: what is left is not sent, and the
 * same entries say so to the next one to log in.
 *
 * Every other action that this tab sends to a pack is held too, with its jobs as last seen, for its
 * result to open again from the bell: the packs keep their last jobs only.
 *
 * When the demo's Director replaces the cluster (a reset, a step back, another size), what is left
 * goes with the old one, with no toast and no entry: nobody refused anything.
 */
export function BatchRunner({ children }: { children: ReactNode }) {
  const source = useSource();
  const run = useRunAction();
  const { user, role } = useRole();
  // The role as of now, for a step sent long after the render that started its action.
  const roleNow = useRef(role);
  useEffect(() => {
    roleNow.current = role;
  }, [role]);
  const [sent, setSent] = useState<ReadonlyMap<string, SentAction>>(() => new Map());
  // The power changes whose batches are not all sent, by their first job's id.
  const sendings = useRef(new Map<string, Sending>());
  // The actions whose result is open, and how many times: it says what their toast would.
  const opened = useRef(new Map<string, number>());
  // The take-outs whose drain job has not ended yet, by the drain's id: a ref, so that each is
  // followed up once. The jobs are watched while there is one.
  const draining = useRef(new Map<string, SentAction>());
  // The jobs of the actions held, as last seen, with their action; no job before any list shows one.
  // They are watched until each has ended.
  const held = useRef(new Map<string, { action: string; job: ActionJob | null }>());
  const [watching, setWatching] = useState(false);
  const watch = useCallback((job: string, action: string) => {
    held.current.set(job, { action, job: null });
    setWatching(true);
  }, []);
  // Holds an action with its first job. Past KEPT the oldest go, but for those that run or are open.
  const hold = useCallback(
    (action: SentAction) => {
      watch(action.id, action.id);
      const busy = new Set([...opened.current.keys(), ...sendings.current.keys()]);
      for (const id of draining.current.keys()) busy.add(id);
      const ids = new Set<string>();
      for (const { action: id, job } of held.current.values()) {
        ids.add(id);
        if (job === null || job.state === 'running') busy.add(id);
      }
      const gone = new Set([...ids].slice(0, -KEPT).filter((id) => !busy.has(id)));
      for (const [job, { action: id }] of held.current) if (gone.has(id)) held.current.delete(job);
      setSent((all) => {
        const next = new Map(all).set(action.id, action);
        for (const id of gone) next.delete(id);
        return next;
      });
    },
    [watch]
  );

  // Another cluster numbers its jobs from the start again: what was sent on the last one is dropped
  // in the render that shows the new one, before its jobs are read.
  const world = useRun();
  const [sentOn, setSentOn] = useState(world);
  if (sentOn !== world) {
    setSentOn(world);
    setSent(new Map());
    setWatching(false);
  }
  // Writes that these hosts of an action were never sent, and why: its entry, written with its first
  // call, named them.
  const recordNotSent = useCallback(
    (name: string, hosts: string[], why: string, by: string) => {
      const entry = { hosts, action: notSentName(name), text: why };
      warnNotJournaled(refusalOf(() => source.store.recordAction(entry, by)));
    },
    [source]
  );

  // Before the effect below, which empties both lists. It runs when the Shell goes, not when the
  // cluster does.
  useEffect(() => {
    const pending = sendings.current;
    const awaited = draining.current;
    return () => {
      for (const sending of [...pending.values()]) sending.leave();
      for (const { hosts, by } of awaited.values()) {
        recordNotSent(REASON_ASKS.maintStart.name, hosts, LOGGED_OUT, by);
      }
    };
  }, [recordNotSent]);
  // Nothing goes to another cluster.
  useEffect(() => {
    const pending = sendings.current;
    const awaited = draining.current;
    const jobs = held.current;
    return () => {
      for (const sending of pending.values()) sending.drop();
      pending.clear();
      awaited.clear();
      jobs.clear();
    };
  }, [world]);

  // A tab that comes back into view sends what is due at once: its timer may be a minute away.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      for (const sending of [...sendings.current.values()]) sending.wake();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);

  // Sends a step that comes after the action's first call, through the role gate as it goes, `key`
  // on `count` nodes, and with no entry of its own: the first call wrote the action's.
  const sendStep = useCallback(
    (
      key: SendKey,
      count: number,
      title: string,
      request: ActionRequest,
      said?: typeof COUNTED
    ): Step => {
      if (roleRefusal(roleNow.current, key, count) !== null) return { refused: null };
      const refusal: { message?: string } = {};
      const onRefused = (message: string) => {
        refusal.message = message;
      };
      const job = run(title, { ...request, journalAs: null }, onRefused, said);
      if (job !== null) return { job };
      // No message: `useRunAction`'s own gate, the role can no longer act.
      return { refused: refusal.message ?? null };
    },
    [run]
  );

  // Shows the toast of a power change unless its result opens at once, as it does when the first batch
  // goes from a dialog: shown and taken away in the same instant, a toast may stay.
  const tellSoon = useCallback((id: string) => {
    setTimeout(() => sendings.current.get(id)?.tell());
  }, []);

  const start = useCallback<Batches['start']>(
    (key, batches, reason, onRefused) => {
      const ask = askOf(key);
      const hosts = batches.flat();
      const count = batches.length;
      const call = callName(key);
      // Refused, the first one says the whole action's nodes: nothing at all is sent. The others say
      // their batch, or their batches when a late page sends several.
      const title = (i: number, n: number) => {
        if (i === 0) return noticeTitle(key, hosts);
        const which = n === 1 ? `${call} ${i + 1}` : `batches ${i + 1} to ${i + n}`;
        return `${noticeTitle(key, batches.slice(i, i + n).flat())}, ${which} of ${count}`;
      };
      // The one entry of the action: every host, and in how many batches.
      const first = run(
        title(0, 1),
        { ...requestOf(ask, batches[0]!, user, reason), hosts, batches: count },
        onRefused,
        COUNTED
      );
      if (first === null) return null;

      // The schedule, in ms since the first batch went. A part has no gap: it waits for a job alone.
      const gap = call === 'part' ? 0 : BATCH_GAP_MS;
      const clock = stopwatch();
      let next = 1;
      let due = gap;
      // How many batches go one by one, after a request of several was refused.
      let alone = 0;
      // The last call, until its job has ended or has been waited for long enough.
      let open: { job: string; at: number; nodes: number; batches: number } | null = {
        job: first,
        at: 0,
        nodes: batches[0]!.length,
        batches: 1,
      };
      let asking = false;
      // Nothing is left to do: the toast's button can still be pressed while it leaves the page.
      let done = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let nodesSent = batches[0]!.length;
      // The parts that have ended, and the time they took together.
      let ended = 0;
      let tookAll = 0;

      const at = source.getSnapshot().now;
      const action: SentAction = {
        id: first,
        key,
        hosts,
        reason,
        by: user,
        sentAt: at,
        jobs: [first],
        batches: batches.map((batch, i) => ({
          hosts: batch,
          due: i === 0 ? at : gap === 0 ? null : at + i * gap,
          sentAt: i === 0 ? at : null,
          job: i === 0 ? first : null,
          refused: null,
        })),
        asking: false,
        maintenance: null,
        answered: null,
      };

      const change = (to: (now: SentAction) => Partial<SentAction>) =>
        setSent((all) => {
          const now = all.get(first);
          return now === undefined ? all : new Map(all).set(first, { ...now, ...to(now) });
        });
      const changeBatches = (to: (batch: BatchState, i: number) => BatchState) =>
        change((now) => ({ batches: now.batches!.map(to) }));

      // What the toast says of the batches left.
      const tell = () => {
        if (opened.current.has(first)) return;
        if (asking) {
          toastAsking(
            first,
            `${notSentText(batches.slice(next).flat().length)}.`,
            `${noticeTitle(key, hosts)}: this tab was asleep.`,
            { onSend: resume, onLeave: stop }
          );
          return;
        }
        const sent = `${countText(nodesSent)} of ${countText(hosts.length)} nodes sent`;
        // Known for a power off once a part has ended: the dialog said the time of the others.
        const left = ended === 0 ? '' : `, ${aboutTime((tookAll / ended) * (count - ended))} left`;
        toastSending(first, `${nameOf(key)}: ${sent}${left}`, stop);
      };
      // What the rows say of them.
      const sayDue = () => {
        if (gap === 0) return;
        const from = next;
        const dueAt = source.getSnapshot().now + due - clock();
        changeBatches((batch, i) =>
          i < from || batch.refused !== null ? batch : { ...batch, due: dueAt + (i - from) * gap }
        );
      };

      const over = () => {
        done = true;
        clearTimeout(timer);
        dismissBatchToast(first);
        sendings.current.delete(first);
      };

      // Leaves the batches from `from` to `to` unsent, with why. The first batch's entry named their
      // hosts, so the journal says they never went.
      const leaveUnsent = (from: number, to: number, refused: string, why: string) => {
        changeBatches((batch, i) => (i >= from && i < to ? { ...batch, refused } : batch));
        const unsent = batches.slice(from, to).flat();
        recordNotSent(ask.name, unsent, why, user);
        return unsent;
      };

      // Sends `n` batches in one request, `now` on the schedule's clock. false when the role lost the
      // right to: nothing is left to send.
      const send = (n: number, now: number): boolean => {
        const group = batches.slice(next, next + n).flat();
        // The admin rule counts every node of the action, not this batch's: a last batch of one
        // node is still part of a power change on many.
        const step = sendStep(
          key,
          hosts.length,
          title(next, n),
          requestOf(ask, group, user, reason),
          // The last one takes the toast away, so it has its own, unless the result says it.
          next + n < count || opened.current.has(first) ? COUNTED : undefined
        );
        if ('job' in step) {
          watch(step.job, first);
          const [from, sentAt] = [next, source.getSnapshot().now];
          change((now) => ({
            jobs: [...now.jobs, step.job],
            batches: now.batches!.map((batch, i) =>
              i >= from && i < from + n ? { ...batch, sentAt, job: step.job } : batch
            ),
          }));
          open = { job: step.job, at: now, nodes: group.length, batches: n };
          nodesSent += group.length;
          due += n * gap;
        } else if (step.refused === null) {
          const unsent = leaveUnsent(next, count, NOT_SENT_ROLE, ROLE_CHANGED);
          if (!opened.current.has(first)) toastRoleLost(key, unsent);
          return false;
        } else if (n > 1) {
          // The pack did nothing of the request: its batches go again, one by one.
          alone = n;
          return true;
        } else {
          leaveUnsent(next, next + 1, step.refused, step.refused);
          // The dialog that sent the action may be closed by now: the toast says which batch.
          if (!opened.current.has(first)) {
            toast.error(`${title(next, 1)}: refused`, {
              description: noticeText(group, step.refused),
            });
          }
          due += BATCH_GAP_MS;
        }
        next += n;
        alone = Math.max(0, alone - 1);
        return true;
      };

      // How long the last call took, for the schedule: the time of its job, which the pack gives and
      // not the moment this page saw it, or the longest wait. null while it is waited for.
      const tookOf = (last: NonNullable<typeof open>, now: number): number | null => {
        const wait = jobWaitMs(last.nodes);
        const job = source
          .getSnapshot()
          .actions.find((j) => j.id === last.job && j.pack === 'operation');
        if (job !== undefined && job.ended !== null) return Math.min(job.ended - job.started, wait);
        return now - last.at >= wait ? wait : null;
      };

      const wakeIn = (ms: number) => {
        timer = setTimeout(wake, ms);
      };

      const wake = () => {
        clearTimeout(timer);
        if (asking) return;
        const before = next;
        while (next < count) {
          const now = clock();
          if (open !== null) {
            const took = tookOf(open, now);
            if (took === null) {
              wakeIn(open.at + jobWaitMs(open.nodes) - now);
              break;
            }
            // A job slower than the pace moves the schedule to its end: the next batch goes alone.
            if (took > open.batches * gap) due = Math.max(due, open.at + took);
            open = null;
            if (gap === 0) {
              ended++;
              tookAll += took;
            }
            sayDue();
          }
          const late = now - due;
          if (late < 0) {
            wakeIn(-late);
            break;
          }
          const most = dueNow(late);
          if (most === 0) {
            asking = true;
            change(() => ({ asking: true }));
            tell();
            return;
          }
          const n =
            gap === 0 || alone > 0
              ? 1
              : inOneRequest(batches.slice(next, Math.min(next + most, count)));
          // What does not fit moves the schedule: the last batch of this request counts as due now.
          if (alone === 0 && late >= n * gap) due = now - (n - 1) * gap;
          if (!send(n, now)) return over();
          sayDue();
        }
        if (next === count) over();
        else if (next > before) tell();
      };

      const leaveRest = (why: string) => {
        if (done) return;
        leaveUnsent(next, count, NOT_SENT_STOPPED, why);
        change(() => ({ asking: false }));
        over();
      };
      const stop = () => leaveRest(STOPPED);
      const leave = () => leaveRest(LOGGED_OUT);
      const resume = () => {
        if (done || !asking) return;
        asking = false;
        due = clock();
        change(() => ({ asking: false }));
        wake();
      };
      const drop = () => {
        done = true;
        clearTimeout(timer);
        dismissBatchToast(first);
      };

      sendings.current.set(first, { wake, tell, stop, resume, leave, drop });
      hold(action);
      tellSoon(first);
      wake();
      return action;
    },
    [run, source, user, sendStep, recordNotSent, tellSoon, watch, hold]
  );

  const follow = useCallback<Batches['follow']>(
    (action) => {
      if (action.maintenance !== null) draining.current.set(action.id, action);
      hold(action);
    },
    [hold]
  );

  // A take-out's second step, on the nodes its drain took. Not sent, they stay drained: the result
  // fails them with why, a toast says it, and an entry "Start maintenance not sent" names them.
  const startMaintenance = useCallback(
    (takeOut: SentAction, hosts: string[]) => {
      const ask = REASON_ASKS.maintStart;
      const title = noticeTitle('maintStart', hosts);
      // Signed by who took the nodes out, whoever the session's user is once the drain ends.
      const request = requestOf(ask, hosts, takeOut.by, takeOut.reason);
      const isOpen = opened.current.has(takeOut.id);
      const step = sendStep(
        'maintStart',
        hosts.length,
        title,
        request,
        isOpen ? COUNTED : undefined
      );
      const job = 'job' in step ? step.job : null;
      const refused = 'job' in step ? null : (step.refused ?? NOT_SENT_ROLE);
      setSent((all) => {
        const now = all.get(takeOut.id);
        if (now === undefined) return all;
        return new Map(all).set(takeOut.id, {
          ...now,
          jobs: job === null ? now.jobs : [...now.jobs, job],
          maintenance: { job, refused },
        });
      });
      if ('job' in step) return watch(step.job, takeOut.id);
      recordNotSent(ask.name, hosts, step.refused ?? ROLE_CHANGED, takeOut.by);
      if (isOpen) return;
      if (step.refused === null) toastRoleLost('maintStart', hosts);
      else {
        toast.error(`${title}: refused`, { description: noticeText(hosts, step.refused) });
      }
    },
    [sendStep, recordNotSent, watch]
  );

  // Each new list of jobs: a batch that waited for the job before it goes, and a take-out whose drain
  // ended sends Start maintenance on the nodes it took, whatever page is open. A drain that took none
  // ends the take-out there.
  const jobsSeen = useCallback(
    (jobs: ActionJob[]) => {
      for (const job of jobs) {
        const mine = held.current.get(job.id);
        if (mine !== undefined) mine.job = job;
      }
      for (const [id, takeOut] of draining.current) {
        const drain = jobs.find(
          (job) => job.id === id && job.pack === 'slurm' && job.action === 'drain'
        );
        const hosts = drain === undefined ? null : takeOutNext(drain, takeOut.hosts);
        if (hosts === null) continue;
        draining.current.delete(id);
        if (hosts.length > 0) startMaintenance(takeOut, hosts);
      }
      for (const sending of [...sendings.current.values()]) sending.wake();
      const isRunning = [...held.current.values()].some(
        ({ job }) => job === null || job.state === 'running'
      );
      if (draining.current.size === 0 && sendings.current.size === 0 && !isRunning) {
        setWatching(false);
      }
    },
    [startMaintenance]
  );

  const open = useCallback<Batches['open']>(
    (id) => {
      opened.current.set(id, (opened.current.get(id) ?? 0) + 1);
      if (sendings.current.has(id)) dismissBatchToast(id);
      return () => {
        const left = opened.current.get(id)! - 1;
        if (left > 0) return void opened.current.set(id, left);
        opened.current.delete(id);
        tellSoon(id);
      };
    },
    [tellSoon]
  );

  // Each job with the action that started it: the bell asks for each of its lines.
  const actionOf = useMemo<Batches['of']>(() => {
    const byJob = new Map(
      [...sent.values()].flatMap((a) => a.jobs.map((job) => [job, a] as const))
    );
    return (job) => byJob.get(job);
  }, [sent]);
  const value = useMemo<Batches>(
    () => ({
      start,
      follow,
      open,
      stop: (id) => sendings.current.get(id)?.stop(),
      resume: (id) => sendings.current.get(id)?.resume(),
      get: (id) => sent.get(id),
      of: actionOf,
      seen: (id) => (sent.get(id)?.jobs ?? []).flatMap((job) => held.current.get(job)?.job ?? []),
      counts: (job) => {
        const action = actionOf(job);
        return action !== undefined && hasBatchesLeft(action);
      },
      // An action of nobody here has one job, and its result opens under it.
      isOpen: (job) => opened.current.has(held.current.get(job)?.action ?? job),
    }),
    [start, follow, open, sent, actionOf]
  );
  return (
    <BatchContext value={value}>
      {children}
      {watching && <JobWatch onJobs={jobsSeen} />}
      {/* Not at the bottom with the others: an alert's toast would cover the button that stops, and on
          a phone this one, which stays for minutes, would cover the buttons of every dialog. */}
      <Toaster
        id={BATCH_TOASTS}
        // Two power changes at once show both their buttons.
        expand
        position="top-center"
        offset={{ top: 72 }}
        mobileOffset={{ top: 72 }}
        labels={{ region: 'Power changes being sent' }}
      />
    </BatchContext>
  );
}
