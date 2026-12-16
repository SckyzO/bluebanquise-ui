import type { HostDetail } from '../../data/model';
import { Drift } from './Drift';
import { Inventory } from './Inventory';
import { Logbook } from './Logbook';

/**
 * What the inventory says of the host, then how the host differs from it, then the node's logbook
 * across the tab. `onLogbook` asks the page for the logbook dialog.
 */
export function InventoryTab({ detail, onLogbook }: { detail: HostDetail; onLogbook: () => void }) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Inventory inventory={detail.inventory} />
      <Drift supervision={detail.supervision} />
      <div className="xl:col-span-2">
        <Logbook host={detail.host.name} entries={detail.store.logbook} onAdd={onLogbook} />
      </div>
    </div>
  );
}
