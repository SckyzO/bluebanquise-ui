import type { HostDetail } from '../../data/model';
import { fold } from '../../data/nodeset';
import { heldError } from '../../data/refreshError';

/**
 * Why who, why and the step of these nodes in maintenance are old, null while they are not: each
 * node has a read of its own, which can fail while the lists answer. The nodes it is about come first when
 * they are a part of `hosts`; of several failures, the one of the first of them.
 */
export function oldDetails(
  hosts: readonly string[],
  details: ReadonlyMap<string, HostDetail>
): string | null {
  const old = hosts.flatMap((name) => {
    const detail = details.get(name);
    // With none, nothing on screen is old.
    if (detail === undefined || detail.supervision === null) return [];
    const error = heldError(detail.reads.supervision, 'Supervision');
    return error === null ? [] : [{ name, error }];
  });
  if (old.length === 0) return null;
  const { error } = old[0]!;
  return old.length === hosts.length ? error : `${fold(old.map((o) => o.name))}: ${error}`;
}
