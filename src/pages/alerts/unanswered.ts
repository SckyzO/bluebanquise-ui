import type { Snapshot } from '../../data/model';
import type { Unanswered } from '../../data/noData';
import { FILTER_LABELS, type AlertFilter } from './groups';

/**
 * The read the list still waits for, when what it shows would read as an answer: Alertmanager gives
 * the alerts, Prometheus the pending ones, and the host list what the label filters read. `shown` is
 * how many alerts it has. null for a list that says what it knows.
 */
export function unanswered(
  filter: Omit<AlertFilter, 'severities' | 'query'>,
  reads: Snapshot['reads'],
  shown: number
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
  return null;
}
