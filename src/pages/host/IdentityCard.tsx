import { Badge, DescriptionList, Link } from '@sckyzo/cosmos-react';
import { CircleCheck, CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Panel } from '../../components/Panel';
import type { HostDetail, InventoryHost } from '../../data/model';
import { findingsOf } from './findings';
import type { HostTab } from './tabs';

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
  if (drift.ok) {
    return (
      <Badge intent="success" icon={CircleCheck}>
        Matches the inventory
      </Badge>
    );
  }
  // One finding per line of the output; a failed check that printed nothing is still one.
  const findings = findingsOf(drift.output).length;
  const text = `Differs: ${findings} ${findings === 1 ? 'finding' : 'findings'}`;
  return (
    <Link
      intent="danger"
      href="?tab=inventory"
      onClick={(e) => {
        e.preventDefault();
        onTab('inventory');
      }}
    >
      <CircleX aria-hidden className="me-1 inline size-4" />
      {text}
    </Link>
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
    <Panel title="Identity">
      <DescriptionList compact>
        <DescriptionList.Item label="Groups">
          <ul aria-label="Groups" className="font-mono text-xs">
            {[inventory.group, inventory.hw, inventory.os].map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </DescriptionList.Item>
        <DescriptionList.Item label="Address" mono>
          {inventory.ip}
        </DescriptionList.Item>
        {inventory.ibIp !== null && (
          <DescriptionList.Item label="InfiniBand" mono>
            {inventory.ibIp}
          </DescriptionList.Item>
        )}
        <DescriptionList.Item label="BMC" mono>
          {`${inventory.name}-bmc, ${inventory.bmcIp}`}
        </DescriptionList.Item>
        <DescriptionList.Item label="Rack">{inventory.rack}</DescriptionList.Item>
        <DescriptionList.Item label="Drift">
          <Drift supervision={supervision} onTab={onTab} />
        </DescriptionList.Item>
      </DescriptionList>
    </Panel>
  );
}
