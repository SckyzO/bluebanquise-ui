// Test helper: the snapshot the screens get from a simulated world's wire formats, all of them read
// at `now`.
import type { Snapshot } from '../model';
import { fromWire } from '../normalize';
import { partsOf } from '../normalize/parts';
import type { WireBundle } from '../wire';
import { INVENTORY } from '../../sim/inventory';

export const readWire = (wire: WireBundle, now: number): Omit<Snapshot, 'board'> =>
  fromWire(partsOf(wire, INVENTORY, now), now, { alertmanager: 1, prometheus: 1, loki: 1 });
