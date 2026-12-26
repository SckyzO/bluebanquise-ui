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
  // An inventory that does not name the interfaces has the demo's two.
  const addresses =
    h.interfaces ??
    [
      { name: 'eth0', ip: h.ip },
      { name: 'ib0', ip: h.ibIp },
    ].flatMap(({ name, ip }) => (ip === null ? [] : [{ name, ip }]));
  return (
    <Panel title="Inventory" sub="BlueBanquise facts">
      <DescriptionList compact>
        <DescriptionList.Item label="Groups">
          {groupTexts(h, known).join(', ')}
        </DescriptionList.Item>
        {addresses.map(({ name, ip }) => (
          <DescriptionList.Item key={name} label={name} mono>
            {ip === '' ? '—' : ip}
          </DescriptionList.Item>
        ))}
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
