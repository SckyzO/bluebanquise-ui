import { DescriptionList, SectionCard } from '@sckyzo/cosmos-react';
import { CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import type { HostDetail, InventoryHost } from '../../data/model';
import { findingsOf } from './findings';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

function Drift({ supervision }: { supervision: HostDetail['supervision'] }): ReactNode {
  const drift = supervision.probes.find((p) => p.id === 'drift');
  if (drift === undefined) return 'No drift check';
  if (drift.ok === null) return 'Not run yet';
  if (drift.ok)
    return <span className="text-green-700 dark:text-green-400">Matches the inventory</span>;
  // One finding per line of the output; a failed check that printed nothing is still one.
  const findings = findingsOf(drift.output).length;
  const text = `Differs: ${findings} ${findings === 1 ? 'finding' : 'findings'}`;
  return (
    <SectionLink section="inventory" intent="danger">
      <CircleX aria-hidden className="me-1 inline size-4" />
      {text}
    </SectionLink>
  );
}

/** What the inventory says of the host, and whether the last drift check agrees. Folded to start with. */
export function IdentityCard({
  inventory,
  supervision,
  partitions,
}: {
  inventory: InventoryHost;
  supervision: HostDetail['supervision'];
  /** The Slurm partitions of the node; empty when it is not a Slurm node. */
  partitions: string[];
}) {
  return (
    <SectionCard
      as="h2"
      title="Identity"
      desc="groups, addresses, BMC, rack, drift"
      icon={SECTION_ICONS.inventory}
      size="sm"
      collapsible
      defaultOpen={false}
    >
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
        {partitions.length > 0 && (
          <DescriptionList.Item label="Partitions">{partitions.join(', ')}</DescriptionList.Item>
        )}
        <DescriptionList.Item label="Drift">
          <Drift supervision={supervision} />
        </DescriptionList.Item>
      </DescriptionList>
    </SectionCard>
  );
}
