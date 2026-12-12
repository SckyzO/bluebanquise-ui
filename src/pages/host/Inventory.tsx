import { DescriptionList } from '@sckyzo/cosmos-react';
import type { InventoryHost } from '../../data/model';
import { Panel } from '../../components/Panel';

/** The host as the BlueBanquise inventory describes it. */
export function Inventory({ inventory: h }: { inventory: InventoryHost }) {
  return (
    <Panel title="Inventory" sub="BlueBanquise facts" fill>
      <DescriptionList compact>
        <DescriptionList.Item label="Groups">
          {h.group}, {h.hw}, {h.os}
        </DescriptionList.Item>
        <DescriptionList.Item label="eth0" mono>
          {h.ip}
        </DescriptionList.Item>
        {h.ibIp !== null && (
          <DescriptionList.Item label="ib0" mono>
            {h.ibIp}
          </DescriptionList.Item>
        )}
        <DescriptionList.Item label="BMC" mono>
          {h.name}-bmc · {h.bmcIp}
        </DescriptionList.Item>
        <DescriptionList.Item label="Rack">{h.rack}</DescriptionList.Item>
      </DescriptionList>
    </Panel>
  );
}
