import { CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import type { HostDetail, InventoryHost } from '../../data/model';
import { findingsOf } from './findings';
import { SideCard } from './SideCard';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

const LABEL = 'text-(--color-text-secondary)';
const MONO = 'font-mono text-xs';

function Drift({
  supervision,
  onTab,
}: {
  supervision: HostDetail['supervision'];
  onTab(tab: HostTab): void;
}): ReactNode {
  const drift = supervision.probes.find((p) => p.id === 'drift');
  if (drift === undefined) return 'No drift check';
  if (drift.ok === null) return 'Not run yet';
  if (drift.ok)
    return <span className="text-green-700 dark:text-green-400">Matches the inventory</span>;
  // One finding per line of the output; a failed check that printed nothing is still one.
  const findings = findingsOf(drift.output).length;
  const text = `Differs: ${findings} ${findings === 1 ? 'finding' : 'findings'}`;
  return (
    <TabLink tab="inventory" onTab={onTab} intent="danger">
      <CircleX aria-hidden className="me-1 inline size-4" />
      {text}
    </TabLink>
  );
}

/** What the inventory says of the host, and whether the last drift check agrees. */
export function IdentityCard({
  inventory,
  supervision,
  onTab,
}: {
  inventory: InventoryHost;
  supervision: HostDetail['supervision'];
  onTab(tab: HostTab): void;
}) {
  return (
    <SideCard title="Identity">
      {/* The mockup's list: a label column, each value right after its label, no rule between
          rows. Mono for the addresses and the groups only. */}
      <dl className="grid grid-cols-[6.875rem_minmax(0,1fr)] items-baseline gap-x-2.5 gap-y-1.5 text-sm break-words">
        <dt className={LABEL}>Groups</dt>
        <dd>
          <ul aria-label="Groups" className={MONO}>
            {[inventory.group, inventory.hw, inventory.os].map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </dd>
        <dt className={LABEL}>Address</dt>
        <dd className={MONO}>{inventory.ip}</dd>
        {inventory.ibIp !== null && (
          <>
            <dt className={LABEL}>InfiniBand</dt>
            <dd className={MONO}>{inventory.ibIp}</dd>
          </>
        )}
        <dt className={LABEL}>BMC</dt>
        <dd className={MONO}>{`${inventory.name}-bmc, ${inventory.bmcIp}`}</dd>
        <dt className={LABEL}>Rack</dt>
        <dd>{inventory.rack}</dd>
        <dt className={LABEL}>Drift</dt>
        <dd>
          <Drift supervision={supervision} onTab={onTab} />
        </dd>
      </dl>
    </SideCard>
  );
}
