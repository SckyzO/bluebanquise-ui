// The power changes sent in batches and the take-outs, held by the Shell's `BatchRunner` so that
// they outlive the page that sent them: what `useNodeAction` hands over, and what a result reads
// while they go.
import { createContext, useContext } from 'react';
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
  /** When it is due: the first batch's time, plus one gap for each batch before it. */
  due: number;
  /** When it was sent; null until then, and for a batch left unsent. */
  sentAt: number | null;
  /** Its pack job; null until it is sent, and for a batch left unsent. */
  job: string | null;
  /** Why it was not sent: the pack's refusal, or `NOT_SENT_ROLE`; null otherwise. */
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
  /** The batches of a power change on more than 8 nodes; null for an action sent in one call. */
  batches: BatchState[] | null;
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

/**
 * The journal's name for the hosts of a batched action that were never sent: "Power reset not
 * sent". The action's entry, written with the first batch, named every host.
 */
export const notSentName = (name: string) => `${name} not sent`;

export interface Batches {
  /**
   * Sends a power change in these batches: the first now, then one every `BATCH_GAP_MS`, each
   * through the role gate when it goes. null when the pack refused the first: nothing is sent or
   * written, and `onRefused` has the pack's message.
   */
  start(
    key: PowerChangeKey,
    batches: string[][],
    reason: string,
    onRefused?: (message: string) => void
  ): SentAction | null;
  /**
   * Follows a take-out whose drain `useNodeAction` sent: once the drain job ends, Start maintenance
   * goes to the nodes it took, through the role gate as it is sent, and writes no entry of its own.
   */
  follow(takeOut: SentAction): void;
  /** The action as it stands now; undefined for an id this tab did not send in batches or follow. */
  get(id: string): SentAction | undefined;
}

export const BatchContext = createContext<Batches | null>(null);

/** The batches the Shell holds. */
export function useBatches(): Batches {
  const batches = useContext(BatchContext);
  if (batches === null) throw new Error('useBatches must be used inside a BatchRunner');
  return batches;
}
