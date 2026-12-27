import type { InventoryFact } from '../../data/inventoryFacts';
import type { HostDetail } from '../../data/model';
import { Drift } from './Drift';
import { Inventory } from './Inventory';

/** What the inventory says of the host, then how the host differs from it. */
export function InventoryTab({
  detail,
  known,
  watched,
}: {
  detail: HostDetail;
  known: ReadonlySet<InventoryFact>;
  /** Whether the site has Supervision, whose drift check it is. */
  watched: boolean;
}) {
  return (
    <div className={`grid grid-cols-1 gap-4 ${watched ? 'xl:grid-cols-2' : ''}`}>
      <Inventory inventory={detail.inventory} read={detail.reads.inventory} known={known} />
      {watched && (
        <Drift
          host={detail.host}
          supervision={detail.supervision}
          read={detail.reads.supervision}
        />
      )}
    </div>
  );
}
