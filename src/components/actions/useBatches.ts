// The actions on the packs that this tab sent, held by the Shell's `BatchRunner` so that they outlive
// the page that sent them: what `useNodeAction` hands over, and what a result reads, as they go or
// later, from the bell.
import { createContext, useContext } from 'react';
import type { ActionJob } from '../../data/model';
import type { AlertmanagerKey, ConfirmKey, DirectKey, ReasonKey } from '../actionAsks';
import type { PowerChangeKey } from './guards';

/**
 * What `useNodeAction` sends: an action on a pack, Take out of production, Probe now, or an action
 * on Alertmanager.
 */
export type SendKey = ReasonKey | ConfirmKey | DirectKey | 'takeOut' | AlertmanagerKey;

/** One batch of a power change. Times are on the world clock (`Snapshot.now`), as the jobs'. */
export interface BatchState {
  hosts: string[];
  /**
   * When it is due, as far as is known: a slow job before it moves it. null for a part of a power
   * off, which goes once the one before has ended.
   */
  due: number | null;
  /** When it was sent; null until then, and for a batch left unsent. */
  sentAt: number | null;
  /**
   * Its pack job, which the batches sent in one request share; null until it is sent, and for a batch
   * left unsent.
   */
  job: string | null;
  /** Why it was not sent: the pack's refusal, `NOT_SENT_ROLE` or `NOT_SENT_STOPPED`; null otherwise. */
  refused: string | null;
}

/** A take-out's second step: Start maintenance on the nodes the drain took, once its job ended. */
export interface MaintenanceStep {
  /** Its pack job; null until it is sent, and when it was not or had no node to go to. */
  job: string | null;
  /** Why it was not sent: the pack's refusal, or `NOT_SENT_ROLE`; null otherwise. */
  refused: string | null;
}

/** An action sent on nodes, as its result follows it. */
export interface SentAction {
  /**
   * Its first job's id: the one the result asks `useBatches().get` by. An action on Alertmanager
   * starts no job: the id of its first silence.
   */
  id: string;
  key: SendKey;
  /** Every host it acts on, the batches' together. */
  hosts: string[];
  /** The reason typed; '' for Probe now, which asks none. */
  reason: string;
  by: string;
  /** When its first call went, on the world clock. */
  sentAt: number;
  /** The jobs started so far, in the order sent: none for an action on Alertmanager. */
  jobs: string[];
  /** The batches of a power change that takes several calls; null for an action sent in one. */
  batches: BatchState[] | null;
  /**
   * The page woke up too late to send the batches left by itself (`ASK_AFTER_MS`): they wait for
   * `resume` or `stop`.
   */
  asking: boolean;
  /**
   * Take out of production's Start maintenance, which follows its drain (`id`); null for any other
   * action.
   */
  maintenance: MaintenanceStep | null;
  /**
   * An action on Alertmanager, which starts no job: what it answered for each host, every host done
   * once it answered. null for an action on a pack, whose jobs say how each host went.
   */
  answered: Record<string, string> | null;
}

/** What a batch says when the role lost the right to send it. */
export const NOT_SENT_ROLE = 'Not sent: your role changed.';
/** What a batch says when somebody stopped the rest. */
export const NOT_SENT_STOPPED = 'Not sent: you stopped the rest.';

/** Whether batches of this action still wait to be sent. */
export const hasBatchesLeft = ({ batches }: Pick<SentAction, 'batches'>): boolean =>
  batches !== null && batches.some((batch) => batch.job === null && batch.refused === null);

export interface Batches {
  /**
   * Sends a power change in these batches: the first now, then one every `BATCH_GAP_MS`, or each part
   * of a power off once the one before has ended, each through the role gate when it goes. null when
   * the pack refused the first: nothing is sent or written, and `onRefused` has the pack's message.
   */
  start(
    key: PowerChangeKey,
    batches: string[][],
    reason: string,
    onRefused?: (message: string) => void
  ): SentAction | null;
  /**
   * Holds an action that `useNodeAction` sent in one call. Of a take-out, the call is the drain: once
   * its job ends, Start maintenance goes to the nodes it took, through the role gate as it is sent,
   * and writes no entry of its own.
   */
  follow(sent: SentAction): void;
  /**
   * The result of this action is open: it says what its toast would, which waits until it closes.
   * Gives back what says it closed.
   */
  open(id: string): () => void;
  /** Leaves unsent the batches that are left. What a pack already has goes on. */
  stop(id: string): void;
  /** Sends the batches left of an action that asks: one now, then the others at their pace. */
  resume(id: string): void;
  /** The action as it stands now; undefined for an id that this tab did not send to a pack. */
  get(id: string): SentAction | undefined;
  /** The action that started this job; undefined for a job that this tab did not start. */
  of(job: string): SentAction | undefined;
  /** The jobs of the action as last seen: the packs may list some of them no longer. */
  seen(id: string): ActionJob[];
  /**
   * Whether this job is one of a power change whose batches are not all sent: the toast that stays
   * counts it, so one that ends well needs no toast of its own.
   */
  counts(job: string): boolean;
  /** Whether the result of the action that started this job is open: no toast says what it shows. */
  isOpen(job: string): boolean;
}

export const BatchContext = createContext<Batches | null>(null);

/** The batches the Shell holds. */
export function useBatches(): Batches {
  const batches = useContext(BatchContext);
  if (batches === null) throw new Error('useBatches must be used inside a BatchRunner');
  return batches;
}
