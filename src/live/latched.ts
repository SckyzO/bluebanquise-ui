// Whether a host has an error that waits for an acknowledge: the lists of Supervision say it of
// every host, and its answer on one host says it too.
import type { Host, HostDetail, PackId, Snapshot } from '../data/model';
import { isLeftOut } from '../data/packs';
import { hasHiddenError } from '../data/rules';

/**
 * When the lists said what `host.latched` holds; null when none did. The summary says it of a host
 * that is OK, or whose error is all that is left. Its text names the checks that fail and says no
 * more, nor does it under a maintenance: the list does.
 */
function listedAt({ packs, failed }: Host, reads: Snapshot['reads']): number | null {
  const { supervision: state } = packs;
  const bySummary = state === 'ok' || (state === 'error' && failed.length === 0);
  return (bySummary ? reads.supervisionSummary : reads.supervisionHosts).asOf;
}

/**
 * The host as its page and Now read it: of the lists and the answer on the host, the newer says
 * whether an error is latched, the second of two of the same time.
 */
export function withLatched(
  host: Host,
  { supervision, reads: own }: Pick<HostDetail, 'supervision' | 'reads'>,
  reads: Snapshot['reads']
): Host {
  if (supervision === null || supervision.latched === host.latched) return host;
  if ((listedAt(host, reads) ?? -Infinity) > (own.supervision.asOf ?? -Infinity)) return host;
  const { latched } = supervision;
  const counted = Object.entries(host.packs)
    .filter(([pack]) => !isLeftOut(pack as PackId, reads[`${pack as PackId}Summary`]))
    .map(([, state]) => state);
  return { ...host, latched, hiddenError: hasHiddenError(host.fed, counted, latched) };
}
