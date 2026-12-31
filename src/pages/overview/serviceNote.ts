import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { SERVICE_READS } from '../../data/outages';
import { sentence } from '../../data/sentence';
import type { Service } from '../../data/services';

/** What the window of the services says under one that is not well: what it costs, and why. */
export function serviceNote(
  { id, name, state, lost, why }: Service,
  reads: Snapshot['reads']
): string | null {
  if (state === 'ok') return null;
  if (state === 'waiting') return noDataText({ read: reads[SERVICE_READS[id][0]], source: name });
  return why === null ? lost : `${lost} ${sentence(why)}`;
}
