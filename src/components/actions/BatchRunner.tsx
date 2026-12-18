import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { USER, useRole } from '../../app/role';
import { useSource } from '../../data/source';
import { actionToast, askOf, requestOf } from '../actionAsks';
import { useRunAction, warnNotJournaled } from '../useRunAction';
import { BATCH_GAP_MS, roleRefusal } from './guards';
import {
  BatchContext,
  NOT_SENT_ROLE,
  notSentName,
  type BatchState,
  type Batches,
  type SentAction,
} from './useBatches';

// What the journal says of the hosts a role change left unsent.
const ROLE_CHANGED = 'the role changed';

/**
 * Sends the power changes on more than 8 nodes, from the Shell, so that a page change stops none of
 * them. The first batch goes at once and writes the one journal entry, with every host and the
 * number of batches; each next one goes `BATCH_GAP_MS` later, through the role gate as it is sent,
 * and writes nothing. A role that lost the right leaves the rest unsent: the batches say so, a toast
 * too, and an entry "Power reset not sent" names their hosts. A batch the pack refuses is left
 * unsent the same way, and the next ones go on. The tab closing stops what is left: the dialog
 * says to keep it open.
 */
export function BatchRunner({ children }: { children: ReactNode }) {
  const source = useSource();
  const run = useRunAction();
  const { role } = useRole();
  // The role as of now, for a batch sent long after the render that started it.
  const roleNow = useRef(role);
  useEffect(() => {
    roleNow.current = role;
  }, [role]);
  const [sent, setSent] = useState<ReadonlyMap<string, SentAction>>(() => new Map());
  // The timers of the batches still to send: none goes once the Shell is gone.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const start = useCallback<Batches['start']>(
    (key, batches, reason, onRefused) => {
      const ask = askOf(key);
      const hosts = batches.flat();
      const count = batches.length;
      // The first toast names the whole action: refused, nothing at all is sent. The others say
      // their batch.
      const title = (i: number) =>
        i === 0
          ? actionToast(ask.name, hosts)
          : `${actionToast(ask.name, batches[i]!)}, batch ${i + 1} of ${count}`;
      // The one entry of the action: every host, and in how many batches.
      const first = run(
        title(0),
        { ...requestOf(ask, batches[0]!, reason), hosts, batches: count },
        onRefused
      );
      if (first === null) return null;
      const at = source.getSnapshot().now;
      const action: SentAction = {
        id: first,
        key,
        hosts,
        reason,
        by: USER,
        sentAt: at,
        jobs: [first],
        batches: batches.map((batch, i) => ({
          hosts: batch,
          due: at + i * BATCH_GAP_MS,
          sentAt: i === 0 ? at : null,
          job: i === 0 ? first : null,
          refused: null,
        })),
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
        try {
          source.store.recordAction(
            { hosts: unsent, action: notSentName(ask.name), text: why },
            USER
          );
        } catch (e) {
          if (!(e instanceof Error)) throw e;
          warnNotJournaled(e.message);
        }
        return unsent;
      };

      const roleLost = (from: number) => {
        const unsent = leaveUnsent(from, count, NOT_SENT_ROLE, ROLE_CHANGED);
        toast.error(`${actionToast(ask.name, unsent)}: not sent`, {
          description: 'Your role changed.',
        });
      };

      const send = (i: number) => {
        // The admin rule counts every node of the action, not this batch's: a last batch of one
        // node is still part of a power change on many.
        if (roleRefusal(roleNow.current, key, hosts.length) !== null) return roleLost(i);
        const refusal: { message?: string } = {};
        const job = run(
          title(i),
          { ...requestOf(ask, batches[i]!, reason), journalAs: null },
          (message) => {
            refusal.message = message;
          }
        );
        if (job !== null) {
          const sentAt = source.getSnapshot().now;
          update((batch, j) => (j === i ? { ...batch, sentAt, job } : batch), job);
        } else if (refusal.message !== undefined) {
          leaveUnsent(i, i + 1, refusal.message, refusal.message);
          // The dialog that sent the action may be closed by now: the toast says which batch.
          toast.error(`${title(i)}: refused`, { description: refusal.message });
        } else {
          // `useRunAction`'s own gate: the role can no longer act.
          return roleLost(i);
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
    [run, source]
  );

  const value = useMemo<Batches>(() => ({ start, get: (id) => sent.get(id) }), [start, sent]);
  return <BatchContext value={value}>{children}</BatchContext>;
}
