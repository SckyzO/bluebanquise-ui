import { Menu, Tooltip } from '@sckyzo/cosmos-react';
import { CircleOff, HardDrive, Network, Power, RotateCw, Settings } from 'lucide-react';
import type { PowerAction } from '../data/model';
import { menuDescription, menuLabel } from './actionAsks';

/**
 * The Operation actions of a host, through bluebanquise-power: power, and the device of the next
 * boot. The caller asks for confirmation before it powers off or resets. `power` is what Operation
 * says of the host: Power on is disabled when it is on, Power off when it is off. Without it
 * (the old page, or Operation data that is stale) nothing is disabled. `tooltip` describes the button.
 */
export function PowerMenu({
  onPick,
  power,
  tooltip,
}: {
  onPick: (action: PowerAction) => void;
  power?: 'on' | 'off' | null;
  tooltip?: string;
}) {
  const trigger = (
    <Menu.Trigger variant="secondary" icon={Power}>
      Power
    </Menu.Trigger>
  );
  return (
    <Menu>
      {tooltip === undefined ? trigger : <Tooltip content={tooltip}>{trigger}</Tooltip>}
      <Menu.Content aria-label="Power actions" width="w-80">
        <Menu.Group label="Through bluebanquise-power (BMC)">
          <Menu.Item
            icon={Power}
            disabled={power === 'on'}
            description={power === 'on' ? 'Already on.' : menuDescription('powerOn')}
            onSelect={() => onPick('on')}
          >
            {menuLabel('powerOn')}
          </Menu.Item>
          <Menu.Item
            icon={CircleOff}
            intent="danger"
            disabled={power === 'off'}
            description={power === 'off' ? 'Already off.' : menuDescription('powerOff')}
            onSelect={() => onPick('off')}
          >
            {menuLabel('powerOff')}
          </Menu.Item>
          <Menu.Item
            icon={RotateCw}
            intent="danger"
            description={menuDescription('powerReset')}
            onSelect={() => onPick('reset')}
          >
            {menuLabel('powerReset')}
          </Menu.Item>
        </Menu.Group>
        <Menu.Separator />
        <Menu.Group label="Next boot device">
          <Menu.Item
            icon={Network}
            description={menuDescription('bootPxe')}
            onSelect={() => onPick('pxe')}
          >
            {menuLabel('bootPxe')}
          </Menu.Item>
          <Menu.Item
            icon={HardDrive}
            description={menuDescription('bootDisk')}
            onSelect={() => onPick('disk')}
          >
            {menuLabel('bootDisk')}
          </Menu.Item>
          <Menu.Item
            icon={Settings}
            description={menuDescription('bootBios')}
            onSelect={() => onPick('bios')}
          >
            {menuLabel('bootBios')}
          </Menu.Item>
        </Menu.Group>
      </Menu.Content>
    </Menu>
  );
}
