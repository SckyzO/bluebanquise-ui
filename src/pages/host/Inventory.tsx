import { DescriptionList } from '@sckyzo/cosmos-react';
import { factText, groupTexts, type InventoryFact } from '../../data/inventoryFacts';
import type { InventoryHost, ReadState } from '../../data/model';
import { HOST_LIST, noDataText } from '../../data/noData';
import { heldError } from '../../data/refreshError';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';

/** The host as the BlueBanquise inventory describes it. */
export function Inventory({
  inventory: h,
  read,
  known,
}: {
  inventory: InventoryHost;
  /** The read that gives the interfaces. */
  read: ReadState;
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
  const unread = h.interfaces === undefined && (read.asOf === null || read.failure !== null);
  return (
    <Panel title="Inventory" sub="BlueBanquise facts">
      {!unread && <RefreshError error={heldError(read, HOST_LIST)} className="mb-2" />}
      <DescriptionList compact>
        <DescriptionList.Item label="Groups">
          {groupTexts(h, known).join(', ')}
        </DescriptionList.Item>
        {unread && (
          <DescriptionList.Item label="Addresses">
            {noDataText({ read, source: HOST_LIST })}
          </DescriptionList.Item>
        )}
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
