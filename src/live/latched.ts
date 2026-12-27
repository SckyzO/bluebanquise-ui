// Whether a host has an error that waits for an acknowledge: the lists of Supervision say it of
// every host, and its answer on one host says it too.
import type { Host, PackId, Snapshot } from '../data/model';
import { isLeftOut } from '../data/packs';
import { hasHiddenError } from '../data/rules';
import type { OwnParts } from './hosts';

/**
 * Whether the summary's state says it by itself: of a host that is OK, or whose error is all that
 * is left. Its text names the checks that fail and says no more, nor does it under a maintenance:
 * only the list does.
 */
const saidByState = ({ packs, failed }: Host): boolean =>
  packs.supervision === 'ok' || (packs.supervision === 'error' && failed.length === 0);

/**
 * The host as its page and Now read it. Where only the list of Supervision says whether an error
 * is latched, the newer of the list and the answer on the host does, the second of two of the same
 * time. Where the state says it, the state stays: with half of it replaced, the page would
 * contradict itself until the next summary.
 */
export function withLatched(
  host: Host,
  { supervision, reads: own }: Pick<OwnParts, 'supervision' | 'reads'>,
  reads: Snapshot['reads']
): Host {
  if (supervision === null || supervision.latched === host.latched || saidByState(host)) {
    return host;
  }
  if ((reads.supervisionHosts.asOf ?? -Infinity) > (own.supervision.asOf ?? -Infinity)) return host;
  const { latched } = supervision;
  const counted = Object.entries(host.packs)
    .filter(([pack]) => !isLeftOut(pack as PackId, reads[`${pack as PackId}Summary`]))
    .map(([, state]) => state);
  return { ...host, latched, hiddenError: hasHiddenError(host.fed, counted, latched) };
}
