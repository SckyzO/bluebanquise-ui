import type { HostDetail } from '../../data/model';
import { Drift } from './Drift';
import { Inventory } from './Inventory';

/** What the inventory says of the host, then how the host differs from it. */
export function InventoryTab({ detail }: { detail: HostDetail }) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Inventory inventory={detail.inventory} />
      <Drift supervision={detail.supervision} />
    </div>
  );
}
