import { knownFacts } from '../../data/inventoryFacts';
import type { Alert, Host, Snapshot } from '../../data/model';
import type { Unanswered } from '../../data/noData';
import { FILTER_LABELS, filterAlerts, SEVERITIES, type AlertFilter } from './groups';

/**
 * The read the list still waits for, when what it shows would read as an answer: Alertmanager gives
 * the alerts, Prometheus the pending ones, the host list what the label filters read and the Slurm
 * pack the partitions, which it gives an operator only. `shown` is how many alerts the list has.
 * null for a list that says what it knows.
 */
export function unanswered(
  filter: Omit<AlertFilter, 'severities' | 'query'>,
  reads: Snapshot['reads'],
  shown: number,
  canRead: boolean,
  slurmInstalled: boolean
): Unanswered | null {
  const { state } = filter;
  if (state !== 'pending' && reads.alerts.asOf === null) {
    return { read: reads.alerts, source: 'Alertmanager' };
  }
  if (shown > 0) return null;
  if ((state === 'all' || state === 'pending') && reads.pending.asOf === null) {
    return { read: reads.pending, source: 'Prometheus' };
  }
  if (reads.inventory.asOf === null && FILTER_LABELS.some((l) => filter[l] !== undefined)) {
    return { read: reads.inventory, source: 'the host list' };
  }
  if (filter.partition !== undefined && canRead && slurmInstalled) {
    // The pack is asked for its list once its summary has answered: until then the reason is there.
    const read = reads.slurmSummary.asOf === null ? reads.slurmSummary : reads.slurmHosts;
    if (read.asOf === null) return { read, source: 'the Slurm pack' };
  }
  return null;
}

/**
 * Why a label filter matches nothing on this site, for a list that waits for nothing (`unanswered`
 * said null): nothing gives what it reads. null when some alert matches the label filters, hidden
 * or not by the others, and when it is just that none does.
 */
export function unknownLabel(
  filter: AlertFilter,
  reads: Snapshot['reads'],
  alerts: Alert[],
  hosts: ReadonlyMap<string, Host>
): string | null {
  const labelled = { ...filter, severities: new Set(SEVERITIES), state: 'all', query: '' } as const;
  if (filterAlerts(alerts, labelled, hosts).length > 0) return null;
  const known = knownFacts([...hosts.values()]);
  const facts =
    filter.rack !== undefined && !known.has('rack')
      ? 'racks'
      : filter.hw !== undefined && !known.has('hw')
        ? 'hardware groups'
        : // Still unread: nobody will read them here, or this list would wait for them.
          filter.partition !== undefined && reads.slurmHosts.asOf === null
          ? 'partitions'
          : null;
  return facts === null
    ? null
    : `The ${facts} of the hosts are not known here: this filter matches nothing.`;
}
