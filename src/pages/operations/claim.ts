// Claims, from Now's rows and from the issue panel: who else holds a set of nodes, Take it and Take
// over… through the store's role gate (`useStoreWrite`), and whether the focus may move once the
// store has answered.
import { useCallback } from 'react';
import { focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { Board } from '../../data/model';
import { fold } from '../../data/nodeset';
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

/**
 * Take it, or with `takeOver` Take over: claims `hosts` for the user and toasts the nodes the store
 * took (D17), which are the ones it says: someone may have taken some of them since the board was
 * read. Gives them once the store has answered, none when it took none; null when `useStoreWrite`
 * gives false: a refusal, which it toasts, a role that cannot write, another claim under way.
 */
export function useClaim(): (hosts: string[], takeOver: boolean) => Promise<string[] | null> {
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const { user } = useRole();
  return useCallback(
    async (hosts, takeOver) => {
      let taken: string[] = [];
      const done = (result: string[]) => {
        taken = result;
        return result.length === 0
          ? { warning: `Already taken: ${fold(hosts)}` }
          : `You are on ${fold(result)}`;
      };
      return (await storeWrite(done, () => store.claim(hosts, user, takeOver))) ? taken : null;
    },
    [store, storeWrite, user]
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
