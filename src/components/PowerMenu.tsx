import { Menu } from '@sckyzo/cosmos-react';
import { CircleOff, HardDrive, Network, Power, RotateCw, Settings } from 'lucide-react';
import type { PowerAction } from '../data/model';
import { menuLabel } from './actionAsks';

/**
 * The Operation actions of a host, through bluebanquise-power: power, and the device of the next
 * boot. The caller asks for confirmation before it powers off or resets.
 */
export function PowerMenu({ onPick }: { onPick: (action: PowerAction) => void }) {
  return (
    <Menu>
      <Menu.Trigger variant="secondary" size="sm" icon={Power}>
        Power
      </Menu.Trigger>
      <Menu.Content aria-label="Power actions" width="w-64">
        <Menu.Group label="Through bluebanquise-power (BMC)">
          <Menu.Item icon={Power} onSelect={() => onPick('on')}>
            {menuLabel('powerOn')}
          </Menu.Item>
          <Menu.Item icon={CircleOff} intent="danger" onSelect={() => onPick('off')}>
            {menuLabel('powerOff')}
          </Menu.Item>
          <Menu.Item icon={RotateCw} intent="danger" onSelect={() => onPick('reset')}>
            {menuLabel('powerReset')}
          </Menu.Item>
        </Menu.Group>
        <Menu.Separator />
        <Menu.Group label="Next boot device">
          <Menu.Item icon={Network} onSelect={() => onPick('pxe')}>
            {menuLabel('bootPxe')}
          </Menu.Item>
          <Menu.Item icon={HardDrive} onSelect={() => onPick('disk')}>
            {menuLabel('bootDisk')}
          </Menu.Item>
          <Menu.Item icon={Settings} onSelect={() => onPick('bios')}>
            {menuLabel('bootBios')}
          </Menu.Item>
        </Menu.Group>
      </Menu.Content>
    </Menu>
  );
}
