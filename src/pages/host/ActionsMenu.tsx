import { Badge, HealthDot, Menu, Tooltip } from '@sckyzo/cosmos-react';
import {
  Check,
  CirclePause,
  CirclePlay,
  Ellipsis,
  Layers,
  LogOut,
  MessageSquare,
  Wrench,
} from 'lucide-react';
import { useRole } from '../../app/role';
import { menuDescription, menuLabel, type DirectKey } from '../../components/actionAsks';
import type { OpenDialog } from './HostActionDialogs';
import {
  inMaintenance,
  isStale,
  productionOf,
  stillRunning,
  toHandle,
  type PackInput,
} from './production';

/** The dot of an item that the count of the button includes: a bare dot, named for a screen reader. */
function ToHandle() {
  return <HealthDot status="WARN" size="sm" label="to handle" />;
}

/**
 * The actions of a host: on a Slurm node in production, taking it out; then by system,
 * Supervision, Slurm, and for the admin the inventory. The items that `toHandle` counts carry a
 * dot; the button says the count, and the tooltip explains it. `running` is the kind of the page's
 * run while one goes: taking out then stays in the menu, disabled with the card's reason.
 */
export function ActionsMenu({
  input,
  onOpen,
  onDirect,
  running = null,
}: {
  input: PackInput;
  onOpen: OpenDialog;
  onDirect: (key: DirectKey) => void;
  running?: 'back' | 'takeOut' | null;
}) {
  const { host } = input.detail;
  const { role } = useRole();
  const n = toHandle(input);
  // A pack with no fresh data counts nothing, as `toHandle` does: no dot on what it cannot vouch for.
  const supervisionFresh = !isStale(input, 'supervision');
  const slurmFresh = !isStale(input, 'slurm');
  const outOfProduction = host.slurm === 'drain' || host.slurm === 'down';
  const canTakeOut = host.slurm !== null && productionOf(input).state === 'in';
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
        {canTakeOut && (
          <Menu.Group label="Production">
            <Menu.Item
              icon={LogOut}
              disabled={running !== null}
              description={
                running === null
                  ? 'Drains it in Slurm, then starts maintenance. Asks a reason first.'
                  : stillRunning(running)
              }
              onSelect={() => onOpen('takeOut')}
            >
              Take out of production…
            </Menu.Item>
          </Menu.Group>
        )}
        <Menu.Group label="Supervision">
          <Menu.Item
            icon={Check}
            disabled={!host.latched}
            description={
              host.latched ? menuDescription('ack') : 'Nothing to acknowledge: no latched error.'
            }
            badge={host.latched && supervisionFresh ? <ToHandle /> : undefined}
            onSelect={() => onOpen('ack')}
          >
            {menuLabel('ack')}
          </Menu.Item>
          {inMaintenance(host) ? (
            <Menu.Item
              icon={Wrench}
              description={menuDescription('maintStop')}
              badge={<ToHandle />}
              onSelect={() => onOpen('maintStop')}
            >
              {menuLabel('maintStop')}
            </Menu.Item>
          ) : (
            <Menu.Item
              icon={Wrench}
              description={menuDescription('maintStart')}
              onSelect={() => onOpen('maintStart')}
            >
              {menuLabel('maintStart')}
            </Menu.Item>
          )}
          <Menu.Item
            icon={MessageSquare}
            description={menuDescription('note')}
            onSelect={() => onOpen('note')}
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
                onSelect={() => onOpen('drain')}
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
