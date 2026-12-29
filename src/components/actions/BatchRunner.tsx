import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRun } from '../../app/directorContext';
import { useRole } from '../../app/role';
import { notSentName } from '../../data/actionNames';
import type { ActionJob, Snapshot } from '../../data/model';
import { refusalOf, type ActionRequest } from '../../data/runAction';
import { useSnapshot, useSource } from '../../data/source';
import { REASON_ASKS, askOf, requestOf } from '../actionAsks';
import { noticeText } from '../noticeText';
import { useRunAction, warnNotJournaled } from '../useRunAction';
import { noticeTitle } from './actionText';
import { BATCH_GAP_MS, roleRefusal } from './guards';
import { takeOutNext } from './takeOut';
import {
  BatchContext,
  NOT_SENT_ROLE,
  type BatchState,
  type Batches,
  type SendKey,
  type SentAction,
} from './useBatches';

// What the journal says of the hosts a role change left unsent.
const ROLE_CHANGED = 'the role changed';

const selectActions = (s: Snapshot) => s.actions;

/** The toast of the hosts a role change left unsent: the dialog that sent them may be closed. */
function toastRoleLost(key: SendKey, hosts: string[]) {
  toast.error(`${noticeTitle(key, hosts)}: not sent`, {
    description: noticeText(hosts, 'Your role changed.'),
  });
}

/**
 * Hands the jobs over on each new snapshot. The runner mounts it only while a take-out's drain
 * runs: it does not read every snapshot for nothing.
 */
function DrainWatch({ onJobs }: { onJobs(jobs: ActionJob[]): void }) {
  const actions = useSnapshot(selectActions);
  useEffect(() => {
    onJobs(actions);
  }, [actions, onJobs]);
  return null;
}

/**
 * A step sent after the action's first call: its job, else why it did not go, the pack's message,
 * or null when the role lost the right to send it.
 */
type Step = { job: string } | { refused: string | null };

/**
 * Sends what an action does after its first call, from the Shell, so that a page change stops none
 * of it: the power changes on more than 8 nodes, and the take-outs' Start maintenance.
 *
 * A power change's first batch goes at once and writes the one journal entry, with every host and
 * the number of batches; each next one goes `BATCH_GAP_MS` later, through the role gate as it is
 * sent, and writes nothing. A role that lost the right leaves the rest unsent: the batches say so, a
 * toast too, and an entry "Power reset not sent" names their hosts. A batch the pack refuses is left
 * unsent the same way, and the next ones go on. The tab closing stops what is left: the dialog says
 * to keep it open.
 *
 * A take-out's drain, sent by `useNodeAction`, wrote its one entry. Once the drain job ends, Start
 * maintenance goes to the nodes it took, through the role gate, and writes nothing; not sent, it is
 * said as a batch is, "Start maintenance not sent".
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
  // The timers of the batches still to send.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  // The take-outs whose drain job has not ended yet, by the drain's id: a ref, so that each is
  // followed up once. The jobs are watched while there is one.
  const draining = useRef(new Map<string, SentAction>());
  const [watching, setWatching] = useState(false);

  // Another cluster numbers its jobs from the start again: what was sent on the last one is dropped
  // in the render that shows the new one, before its jobs are read.
  const world = useRun();
  const [sentOn, setSentOn] = useState(world);
  if (sentOn !== world) {
    setSentOn(world);
    setSent(new Map());
    setWatching(false);
  }
  // Nothing goes once the Shell is gone, nor to another cluster.
  useEffect(() => {
    const pending = timers.current;
    const awaited = draining.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
      awaited.clear();
    };
  }, [world]);

  // Sends a step that comes after the action's first call, through the role gate as it goes, `key`
  // on `count` nodes, and with no entry of its own: the first call wrote the action's.
  const sendStep = useCallback(
    (key: SendKey, count: number, title: string, request: ActionRequest): Step => {
      if (roleRefusal(roleNow.current, key, count) !== null) return { refused: null };
      const refusal: { message?: string } = {};
      const job = run(title, { ...request, journalAs: null }, (message) => {
        refusal.message = message;
      });
      if (job !== null) return { job };
      // No message: `useRunAction`'s own gate, the role can no longer act.
      return { refused: refusal.message ?? null };
    },
    [run]
  );

  // Writes that these hosts of an action were never sent, and why: its entry, written with its first
  // call, named them.
  const recordNotSent = useCallback(
    (name: string, hosts: string[], why: string, by: string) => {
      const entry = { hosts, action: notSentName(name), text: why };
      warnNotJournaled(refusalOf(() => source.store.recordAction(entry, by)));
    },
    [source]
  );

  const start = useCallback<Batches['start']>(
    (key, batches, reason, onRefused) => {
      const ask = askOf(key);
      const hosts = batches.flat();
      const count = batches.length;
      // The first toast counts the whole action's nodes: refused, nothing at all is sent. The others say
      // their batch.
      const title = (i: number) =>
        i === 0
          ? noticeTitle(key, hosts)
          : `${noticeTitle(key, batches[i]!)}, batch ${i + 1} of ${count}`;
      // The one entry of the action: every host, and in how many batches.
      const first = run(
        title(0),
        { ...requestOf(ask, batches[0]!, user, reason), hosts, batches: count },
        onRefused
      );
      if (first === null) return null;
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
          due: at + i * BATCH_GAP_MS,
          sentAt: i === 0 ? at : null,
          job: i === 0 ? first : null,
          refused: null,
        })),
        maintenance: null,
        answered: null,
      };

      const update = (change: (batch: BatchState, i: number) => BatchState, job?: string) =>
        setSent((all) => {
          const now = all.get(first);
          if (now === undefined) return all;
          return new Map(all).set(first, {
            ...now,
            jobs: job === undefined ? now.jobs : [...now.jobs, job],
            batches: now.batches!.map(change),
          });
        });

      // Leaves the batches from `from` to `to` unsent, with why. The first batch's entry named their
      // hosts, so the journal says they never went.
      const leaveUnsent = (from: number, to: number, refused: string, why: string) => {
        update((batch, i) => (i >= from && i < to ? { ...batch, refused } : batch));
        const unsent = batches.slice(from, to).flat();
        recordNotSent(ask.name, unsent, why, user);
        return unsent;
      };

      const roleLost = (from: number) => {
        toastRoleLost(key, leaveUnsent(from, count, NOT_SENT_ROLE, ROLE_CHANGED));
      };

      const send = (i: number) => {
        // The admin rule counts every node of the action, not this batch's: a last batch of one
        // node is still part of a power change on many.
        const step = sendStep(
          key,
          hosts.length,
          title(i),
          requestOf(ask, batches[i]!, user, reason)
        );
        if ('job' in step) {
          const sentAt = source.getSnapshot().now;
          update((batch, j) => (j === i ? { ...batch, sentAt, job: step.job } : batch), step.job);
        } else if (step.refused === null) {
          return roleLost(i);
        } else {
          leaveUnsent(i, i + 1, step.refused, step.refused);
          // The dialog that sent the action may be closed by now: the toast says which batch.
          toast.error(`${title(i)}: refused`, {
            description: noticeText(batches[i]!, step.refused),
          });
        }
        if (i + 1 < count) later(i + 1);
      };

      const later = (i: number) => {
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          send(i);
        }, BATCH_GAP_MS);
        timers.current.add(timer);
      };

      setSent((all) => new Map(all).set(first, action));
      if (count > 1) later(1);
      return action;
    },
    [run, source, user, sendStep, recordNotSent]
  );

  const follow = useCallback<Batches['follow']>((takeOut) => {
    draining.current.set(takeOut.id, takeOut);
    setSent((all) => new Map(all).set(takeOut.id, takeOut));
    setWatching(true);
  }, []);

  // A take-out's second step, on the nodes its drain took. Not sent, they stay drained: the result
  // fails them with why, a toast says it, and an entry "Start maintenance not sent" names them.
  const startMaintenance = useCallback(
    (takeOut: SentAction, hosts: string[]) => {
      const ask = REASON_ASKS.maintStart;
      const title = noticeTitle('maintStart', hosts);
      // Signed by who took the nodes out, whoever the session's user is once the drain ends.
      const request = requestOf(ask, hosts, takeOut.by, takeOut.reason);
      const step = sendStep('maintStart', hosts.length, title, request);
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
      if ('job' in step) return;
      if (step.refused === null) {
        recordNotSent(ask.name, hosts, ROLE_CHANGED, takeOut.by);
        toastRoleLost('maintStart', hosts);
      } else {
        recordNotSent(ask.name, hosts, step.refused, takeOut.by);
        toast.error(`${title}: refused`, { description: noticeText(hosts, step.refused) });
      }
    },
    [sendStep, recordNotSent]
  );

  // Each new list of jobs: a take-out whose drain ended sends Start maintenance on the nodes it took,
  // whatever page is open. A drain that took none ends the take-out there.
  const drainsSeen = useCallback(
    (jobs: ActionJob[]) => {
      for (const [id, takeOut] of draining.current) {
        const drain = jobs.find(
          (job) => job.id === id && job.pack === 'slurm' && job.action === 'drain'
        );
        const hosts = drain === undefined ? null : takeOutNext(drain, takeOut.hosts);
        if (hosts === null) continue;
        draining.current.delete(id);
        if (hosts.length > 0) startMaintenance(takeOut, hosts);
      }
      if (draining.current.size === 0) setWatching(false);
    },
    [startMaintenance]
  );

  const value = useMemo<Batches>(
    () => ({ start, follow, get: (id) => sent.get(id) }),
    [start, follow, sent]
  );
  return (
    <BatchContext value={value}>
      {children}
      {watching && <DrainWatch onJobs={drainsSeen} />}
    </BatchContext>
  );
}
