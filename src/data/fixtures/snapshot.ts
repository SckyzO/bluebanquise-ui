// Test helpers: the snapshot the screens get from a simulated world's wire formats, all of them read
// at `now`, and what a snapshot made by hand says of its reads.
import type { Alert, RuleAlert, ReadState, Snapshot } from '../model';
import { fromWire } from '../normalize';
import { partsOf } from '../normalize/parts';
import type { WireBundle } from '../wire';
import { INVENTORY } from '../../sim/inventory';

export const readWire = (wire: WireBundle, now: number): Omit<Snapshot, 'board'> =>
  fromWire(partsOf(wire, INVENTORY, now), now, { alertmanager: 1, prometheus: 1, loki: 1 });

/** Every read answered at `asOf`, or none did yet when it is null. */
export function readsAt(asOf: number | null): Snapshot['reads'] {
  const read: ReadState = { asOf, failure: null };
  return {
    inventory: read,
    alerts: read,
    silences: read,
    pending: read,
    jobs: read,
    supervisionSummary: read,
    operationSummary: read,
    slurmSummary: read,
    supervisionHosts: read,
    slurmHosts: read,
    operationJobs: read,
    slurmJobs: read,
    audit: read,
    board: read,
  };
}

/** A firing alert of Alertmanager, as Prometheus gives it. */
export const asRuleAlert = ({ name, severity, host, labels, since }: Alert): RuleAlert => ({
  name,
  severity,
  host,
  labels,
  state: 'firing',
  activeAt: since,
  keepFiringSince: null,
  ignored: false,
});
