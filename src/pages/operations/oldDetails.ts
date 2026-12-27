import type { HostDetail } from '../../data/model';
import { STORE_NAME } from '../../data/noData';
import { fold } from '../../data/nodeset';
import { heldError } from '../../data/refreshError';

/**
 * Why who, why, the step and "ready to finish" of these nodes in maintenance are old, null while
 * they are not: each node has reads of its own, Supervision's and, where there is a store, the one
 * of its record, which can fail while the lists and the board answer. The nodes it is about come
 * first when they are a part of `hosts`; of several failures, the one of the first of them,
 * Supervision's first.
 */
export function oldDetails(
  hosts: readonly string[],
  details: ReadonlyMap<string, HostDetail>
): string | null {
  const old = hosts.flatMap((name) => {
    const detail = details.get(name);
    // With none, nothing on screen is old.
    if (detail === undefined || detail.supervision === null) return [];
    const { supervision, store } = detail.reads;
    const error = heldError(supervision, 'Supervision') ?? heldError(store, STORE_NAME);
    return error === null ? [] : [{ name, error }];
  });
  if (old.length === 0) return null;
  const { error } = old[0]!;
  return old.length === hosts.length ? error : `${fold(old.map((o) => o.name))}: ${error}`;
}
