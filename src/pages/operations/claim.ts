// Claims, from Now's rows and from the issue panel: who else holds a set of nodes, Assign to me
// and Reassign… through the store's queue (`useStoreQueue`), and whether the focus may move once
// the store has answered.
import { useCallback } from 'react';
import { focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import type { StoreQueue } from '../../components/useStoreWrite';
import type { Board } from '../../data/model';
import { countedNames, fold } from '../../data/nodeset';
import { useSource } from '../../data/source';

/** Someone else on some of the nodes. */
export interface OtherHolder {
  user: string;
  /** Their first claim on the nodes. */
  since: number;
}

/** Who else holds some of `hosts`, by name, as the board says now. */
export function othersOn(hosts: readonly string[], board: Board): OtherHolder[] {
  const since = new Map<string, number>();
  for (const name of hosts) {
    const claim = board.claimByHost.get(name);
    if (claim === undefined || claim.by === board.me.user) continue;
    since.set(claim.by, Math.min(since.get(claim.by) ?? Infinity, claim.since));
  }
  return [...since]
    .map(([user, at]) => ({ user, since: at }))
    .sort((a, b) => (a.user < b.user ? -1 : a.user > b.user ? 1 : 0));
}

/** The key of a claim in the queue: Reassign… is another write than Assign to me. */
export const claimKey = (hosts: string[], takeOver: boolean) =>
  `${takeOver ? 'take over' : 'claim'} ${fold(hosts)}`;

const isOrAre = (hosts: readonly string[]) => (hosts.length === 1 ? 'is' : 'are');

/** What the toast says once the store has given the user these nodes. */
export const assignedText = (hosts: string[]): string =>
  `${countedNames(hosts)} ${isOrAre(hosts)} assigned to you`;

/** What the toast says once the user has let go of these nodes. */
export const unassignedText = (hosts: string[]): string =>
  `${countedNames(hosts)} ${isOrAre(hosts)} no longer assigned to you`;

/**
 * Assign to me, or with `takeOver` Reassign…, through `queue`: claims `hosts` for the user and
 * toasts the nodes the store took, which are the ones it says: someone may have taken some of them
 * since the board was read. Gives them once the store has answered, none when it took none; null
 * for a role that cannot write or a second click, which send nothing; for a failure, which is
 * toasted, as a claim with no clear answer may have been written; and once the screen has gone,
 * where a claim that went through toasts nothing.
 */
export function useClaim(
  queue: StoreQueue
): (hosts: string[], takeOver: boolean) => Promise<string[] | null> {
  const { store } = useSource();
  const { user } = useRole();
  return useCallback(
    async (hosts, takeOver) => {
      let taken: string[] = [];
      const done = (result: string[]) => {
        taken = result;
        return result.length === 0
          ? { warning: `Already assigned: ${countedNames(hosts)}` }
          : assignedText(result);
      };
      const key = claimKey(hosts, takeOver);
      return (await queue(key, done, () => store.claim(hosts, user, takeOver))) ? taken : null;
    },
    [store, queue, user]
  );
}

/**
 * Whether the user put the focus elsewhere while the store was answering: a dialog, the panel, a
 * field. Not when it is lost, still on `from`, which had it at the click, or on the page's heading,
 * where a dialog leaves it once its opener has gone.
 */
export function focusMoved(from: Element | null): boolean {
  const active = document.activeElement;
  return !focusIsLost() && active !== from && active?.matches('h1') !== true;
}
