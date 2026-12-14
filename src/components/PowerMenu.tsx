import { Menu } from '@sckyzo/cosmos-react';
import {
  ChevronDown,
  CircleOff,
  HardDrive,
  Network,
  Power,
  RotateCw,
  Settings,
} from 'lucide-react';
import type { PowerAction } from '../data/model';
import { MENU_TRIGGER } from './menuTrigger';

/**
 * The Operation actions of a host, through bluebanquise-power: power, and the device of the next
 * boot. The caller asks for confirmation before it powers off or resets.
 */
export function PowerMenu({ onPick }: { onPick: (action: PowerAction) => void }) {
  return (
    <Menu>
      <Menu.Trigger className={MENU_TRIGGER}>
        <Power className="size-4" aria-hidden />
        Power
        <ChevronDown className="size-4" aria-hidden />
      </Menu.Trigger>
      <Menu.Content aria-label="Power actions" width="w-64">
        <Menu.Group label="Through bluebanquise-power (BMC)">
          <Menu.Item icon={Power} onSelect={() => onPick('on')}>
            Power on
          </Menu.Item>
          <Menu.Item icon={CircleOff} intent="danger" onSelect={() => onPick('off')}>
            Power off
          </Menu.Item>
          <Menu.Item icon={RotateCw} intent="danger" onSelect={() => onPick('reset')}>
            Power reset
          </Menu.Item>
        </Menu.Group>
        <Menu.Separator />
        <Menu.Group label="Next boot device">
          <Menu.Item icon={Network} onSelect={() => onPick('pxe')}>
            PXE
          </Menu.Item>
          <Menu.Item icon={HardDrive} onSelect={() => onPick('disk')}>
            Disk
          </Menu.Item>
          <Menu.Item icon={Settings} onSelect={() => onPick('bios')}>
            BIOS setup
          </Menu.Item>
        </Menu.Group>
      </Menu.Content>
    </Menu>
  );
}
