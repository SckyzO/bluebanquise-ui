import { Menu } from '@sckyzo/cosmos-react';
import { CircleOff, HardDrive, Network, Power, RotateCw, Settings } from 'lucide-react';
import type { PowerAction } from '../data/model';
import { directName, menuDescription, menuLabel } from './actionAsks';
import { MenuLabel } from './MenuLabel';

/**
 * The Operation actions of a host on the old page, through bluebanquise-power: power, and the
 * device of the next boot. The caller asks for confirmation before it powers off or resets, and
 * runs the others at once: they are named with no "…". Nothing is disabled: the pack answers.
 * The host page has `NodeMenus`.
 */
export function PowerMenu({ onPick }: { onPick: (action: PowerAction) => void }) {
  return (
    <Menu>
      <Menu.Trigger variant="secondary" icon={Power}>
        Power
      </Menu.Trigger>
      {/* The width of the host's Actions menu: each description holds on one line. */}
      <Menu.Content
        aria-label="Power actions"
        width="w-[27rem]"
        className="max-w-[calc(100vw-1rem)]"
      >
        <Menu.Group label="Through bluebanquise-power (BMC)">
          <Menu.Item
            icon={Power}
            description={menuDescription('powerOn')}
            onSelect={() => onPick('on')}
          >
            <MenuLabel>{directName('powerOn')}</MenuLabel>
          </Menu.Item>
          <Menu.Item
            icon={CircleOff}
            intent="danger"
            description={menuDescription('powerOff')}
            onSelect={() => onPick('off')}
          >
            <MenuLabel danger>{menuLabel('powerOff')}</MenuLabel>
          </Menu.Item>
          <Menu.Item
            icon={RotateCw}
            intent="danger"
            description={menuDescription('powerReset')}
            onSelect={() => onPick('reset')}
          >
            <MenuLabel danger>{menuLabel('powerReset')}</MenuLabel>
          </Menu.Item>
        </Menu.Group>
        <Menu.Separator />
        <Menu.Group label="Next boot device">
          <Menu.Item
            icon={Network}
            description={menuDescription('bootPxe')}
            onSelect={() => onPick('pxe')}
          >
            <MenuLabel>{directName('bootPxe')}</MenuLabel>
          </Menu.Item>
          <Menu.Item
            icon={HardDrive}
            description={menuDescription('bootDisk')}
            onSelect={() => onPick('disk')}
          >
            <MenuLabel>{directName('bootDisk')}</MenuLabel>
          </Menu.Item>
          <Menu.Item
            icon={Settings}
            description={menuDescription('bootBios')}
            onSelect={() => onPick('bios')}
          >
            <MenuLabel>{directName('bootBios')}</MenuLabel>
          </Menu.Item>
        </Menu.Group>
      </Menu.Content>
    </Menu>
  );
}
