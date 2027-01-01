// What a screen says of a source that has given it nothing.
import type { FailureKind, HostDetail, ReadState, Snapshot } from './model';
import { holds } from './normalize/parts';

/** What a source that refuses a read, or the question in it, says; null for any other failure. */
export function refusalText(
  failure: { kind: FailureKind | null; message: string } | null,
  source: string
): string | null {
  if (failure?.kind === 'refused') return `Your account cannot read ${source}.`;
  if (failure?.kind === 'rejected') return failure.message;
  return null;
}

/** A read that has never answered, and what it asks. */
export type Unanswered = { read: ReadState; source: string };

/**
 * Why it has given nothing yet. One that is not there, or answers something else, did answer: the
 * read says what. So does one that is down, once its failure counts. Not while BBUI, which failed,
 * has not asked it again.
 */
export function noDataText({ read: { failure }, source }: Unanswered): string {
  if (failure?.unsure) return `No answer yet from ${source}.`;
  if (failure?.kind === 'down' && holds(failure)) return failure.message;
  if (failure?.kind === 'absent' || failure?.kind === 'unreadable') return failure.message;
  return refusalText(failure, source) ?? `No answer yet from ${source}.`;
}

/**
 * Which read says why a list of a pack has not come: the list's own when it has a failure that
 * counts. With none, the summary's while it has not answered, since the list is not asked before it.
 */
export function reasonOf(summary: ReadState, list: ReadState): ReadState {
  return !holds(list.failure) && summary.asOf === null ? summary : list;
}

/** How a sentence names the store: a source as the packs are, but part of BBUI. */
export const STORE_NAME = "BBUI's store";

/**
 * The store, while its board has never answered: nobody can say yet who is on what. Once it has
 * answered, the board it gave stays.
 * The banner then names a store that goes silent (`outagesOf`), and the news too, when it has none
 * (`useNews`).
 */
export function waitingForStore({ board }: Pick<Snapshot['reads'], 'board'>): Unanswered | null {
  return board.asOf === null ? { read: board, source: STORE_NAME } : null;
}

/** The same of what the store keeps of one host: its notes and its logbook. */
export function waitingForRecord({ reads }: Pick<HostDetail, 'reads'>): Unanswered | null {
  return reads.store.asOf === null ? { read: reads.store, source: STORE_NAME } : null;
}

/** How a sentence names the source of the Slurm jobs. */
export const SLURMRESTD = 'slurmrestd';

/** How a sentence names the host list, as what a read asks. */
export const HOST_LIST = 'the host list';

/** The host list, which every count of hosts needs, while it has not answered. */
export function waitingForHosts(reads: Snapshot['reads']): Unanswered | null {
  return reads.inventory.asOf === null ? { read: reads.inventory, source: HOST_LIST } : null;
}
