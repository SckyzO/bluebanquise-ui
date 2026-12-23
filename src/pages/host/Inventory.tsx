import { DescriptionList } from '@sckyzo/cosmos-react';
import { factText, groupTexts, type InventoryFact } from '../../data/inventoryFacts';
import type { InventoryHost } from '../../data/model';
import { Panel } from '../../components/Panel';

/** The host as the BlueBanquise inventory describes it. */
export function Inventory({
  inventory: h,
  known,
}: {
  inventory: InventoryHost;
  /** The facts some host has: this one's are "Unknown" where it lacks them. */
  known: ReadonlySet<InventoryFact>;
}) {
  const rack = factText(h, 'rack', known);
  return (
    <Panel title="Inventory" sub="BlueBanquise facts">
      <DescriptionList compact>
        <DescriptionList.Item label="Groups">
          {groupTexts(h, known).join(', ')}
        </DescriptionList.Item>
        {h.ip !== null && (
          <DescriptionList.Item label="eth0" mono>
            {h.ip}
          </DescriptionList.Item>
        )}
        {h.ibIp !== null && (
          <DescriptionList.Item label="ib0" mono>
            {h.ibIp}
          </DescriptionList.Item>
        )}
        {h.bmcIp !== null && (
          <DescriptionList.Item label="BMC" mono>
            {h.name}-bmc at {h.bmcIp}
          </DescriptionList.Item>
        )}
        {rack !== null && <DescriptionList.Item label="Rack">{rack}</DescriptionList.Item>}
      </DescriptionList>
    </Panel>
  );
}
