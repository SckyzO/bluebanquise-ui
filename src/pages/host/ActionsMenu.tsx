import { Badge, Menu, Tooltip } from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  Ellipsis,
  Layers,
  MessageSquare,
  Wrench,
} from 'lucide-react';
import { useRef } from 'react';
import { useRole } from '../../app/role';
import { menuDescription, menuLabel, type DirectKey } from '../../components/actionAsks';
import type { HostDetail } from '../../data/model';
import type { OpenDialog } from './HostActionDialogs';
import { inMaintenance, toHandle } from './production';

/** The dot of an item that the count of the button includes. */
function ToHandle() {
  return (
    <Badge size="sm" appearance="dot" intent="warning">
      <span className="sr-only">to handle</span>
    </Badge>
  );
}

/**
 * The actions of a host by system: Supervision, Slurm, and for the admin the inventory. The items
 * that `toHandle` counts carry a dot; the button says the count, and the tooltip explains it.
 */
export function ActionsMenu({
  detail,
  onOpen,
  onDirect,
}: {
  detail: HostDetail;
  onOpen: OpenDialog;
  onDirect: (key: DirectKey) => void;
}) {
  const { host, supervision } = detail;
  const { role } = useRole();
  const trigger = useRef<HTMLButtonElement>(null);
  const n = toHandle(host);
  // A pack with no fresh data counts nothing, as `toHandle` does: no dot on what it cannot vouch for.
  const supervisionFresh = host.packs.supervision !== 'unknown';
  const slurmFresh = host.packs.slurm !== undefined && host.packs.slurm !== 'unknown';
  const maintenance = supervision.maintenance !== null;
  const outOfProduction = host.slurm === 'drain' || host.slurm === 'down';
  return (
    <Menu>
      <Tooltip
        content={
          n > 0
            ? `Supervision, Slurm and inventory actions on this host. ${n} to handle: their items carry a dot.`
            : 'Supervision, Slurm and inventory actions on this host.'
        }
      >
        <Menu.Trigger
          ref={trigger}
          variant="secondary"
          icon={Ellipsis}
          aria-label={n > 0 ? `Actions, ${n} to handle` : 'Actions'}
        >
          Actions
          {n > 0 && (
            <Badge size="sm" intent="brand" className="ms-2">
              {n}
            </Badge>
          )}
        </Menu.Trigger>
      </Tooltip>
      <Menu.Content aria-label="Host actions" width="w-80">
        <Menu.Group label="Supervision">
          <Menu.Item
            icon={Check}
            disabled={!host.latched}
            description={
              host.latched ? menuDescription('ack') : 'Nothing to acknowledge: no latched error.'
            }
            badge={host.latched && supervisionFresh ? <ToHandle /> : undefined}
            onSelect={() => onOpen('ack', trigger)}
          >
            {menuLabel('ack')}
          </Menu.Item>
          {maintenance ? (
            <Menu.Item
              icon={Wrench}
              description={menuDescription('maintStop')}
              badge={inMaintenance(host) ? <ToHandle /> : undefined}
              onSelect={() => onOpen('maintStop', trigger)}
            >
              {menuLabel('maintStop')}
            </Menu.Item>
          ) : (
            <Menu.Item
              icon={Wrench}
              description={menuDescription('maintStart')}
              onSelect={() => onOpen('maintStart', trigger)}
            >
              {menuLabel('maintStart')}
            </Menu.Item>
          )}
          <Menu.Item
            icon={MessageSquare}
            description={menuDescription('note')}
            onSelect={() => onOpen('note', trigger)}
          >
            {menuLabel('note')}
          </Menu.Item>
        </Menu.Group>
        {host.slurm !== null && (
          <Menu.Group label="Slurm">
            {outOfProduction ? (
              <Menu.Item
                icon={CirclePlay}
                description={menuDescription('resume')}
                badge={slurmFresh ? <ToHandle /> : undefined}
                onSelect={() => onDirect('resume')}
              >
                {menuLabel('resume')}
              </Menu.Item>
            ) : (
              <Menu.Item
                icon={CirclePause}
                description={menuDescription('drain')}
                onSelect={() => onOpen('drain', trigger)}
              >
                {menuLabel('drain')}
              </Menu.Item>
            )}
          </Menu.Group>
        )}
        {role === 'admin' && (
          <Menu.Group label="Inventory">
            <Menu.Item
              icon={Layers}
              disabled
              description="Edits this host in the BlueBanquise inventory."
              badge={<Badge size="sm">Coming next</Badge>}
            >
              Edit inventory
            </Menu.Item>
          </Menu.Group>
        )}
      </Menu.Content>
    </Menu>
  );
}
