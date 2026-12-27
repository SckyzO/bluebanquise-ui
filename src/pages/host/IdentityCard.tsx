import { DescriptionList, SectionCard } from '@sckyzo/cosmos-react';
import { CircleX } from 'lucide-react';
import type { ReactNode } from 'react';
import { factText, groupTexts, type InventoryFact } from '../../data/inventoryFacts';
import type { Host, HostDetail, InventoryHost, ReadState } from '../../data/model';
import { noHostDataText } from '../../data/production';
import { driftOf, driftSkipped, findingsOf } from './findings';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

function Drift({
  supervision,
}: {
  supervision: NonNullable<HostDetail['supervision']>;
}): ReactNode {
  const drift = driftOf(supervision);
  if (drift === undefined) return 'No drift check';
  if (drift.ok === null) return 'Not run yet';
  if (drift.ok)
    return <span className="text-green-700 dark:text-green-400">Matches the inventory</span>;
  if (driftSkipped(supervision)) return 'Did not run: SSH failed';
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
  host,
  inventory,
  known,
  supervision,
  read,
  partitions,
}: {
  host: Host;
  inventory: InventoryHost;
  /** The facts some host has: this one's are "Unknown" where it lacks them. */
  known: ReadonlySet<InventoryFact>;
  supervision: HostDetail['supervision'];
  /** The read that gives `supervision`: null on a site without it, which has no drift to say. */
  read: ReadState | null;
  /** The Slurm partitions of the node; empty when it is not a Slurm node. */
  partitions: string[];
}) {
  const { ip, ibIp, bmcIp } = inventory;
  const rack = factText(inventory, 'rack', known);
  // What the card shows, for whoever has not opened it.
  const desc = [
    'groups',
    (ip !== null || ibIp !== null) && 'addresses',
    bmcIp !== null && 'BMC',
    rack !== null && 'rack',
    read !== null && 'drift',
  ]
    .filter((part) => part !== false)
    .join(', ');
  return (
    <SectionCard
      as="h2"
      title="Identity"
      desc={desc}
      icon={SECTION_ICONS.inventory}
      size="sm"
      collapsible
      togglePosition="start"
      defaultOpen={false}
    >
      <DescriptionList layout="columns" labelWidth="110px" divided={false}>
        <DescriptionList.Item label="Groups">
          <ul aria-label="Groups" className="font-mono text-xs">
            {groupTexts(inventory, known).map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </DescriptionList.Item>
        {ip !== null && (
          <DescriptionList.Item label="Address" mono>
            {ip}
          </DescriptionList.Item>
        )}
        {ibIp !== null && (
          <DescriptionList.Item label="InfiniBand" mono>
            {ibIp}
          </DescriptionList.Item>
        )}
        {bmcIp !== null && (
          <DescriptionList.Item label="BMC" mono>
            {`${inventory.name}-bmc, ${bmcIp}`}
          </DescriptionList.Item>
        )}
        {rack !== null && <DescriptionList.Item label="Rack">{rack}</DescriptionList.Item>}
        {partitions.length > 0 && (
          <DescriptionList.Item label="Partitions">{partitions.join(', ')}</DescriptionList.Item>
        )}
        {read !== null && (
          <DescriptionList.Item label="Drift">
            {supervision === null ? (
              noHostDataText(host, read)
            ) : (
              <Drift supervision={supervision} />
            )}
          </DescriptionList.Item>
        )}
      </DescriptionList>
    </SectionCard>
  );
}
