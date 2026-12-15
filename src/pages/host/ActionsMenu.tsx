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
  slurmOut,
  stillRunning,
  toHandle,
  type PackInput,
} from './production';

/** An item's name, in the weight and color of the mockup's menu. */
function Label({ children }: { children: string }) {
  return <span className="font-medium text-(--color-text-primary)">{children}</span>;
}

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
  const outOfProduction = slurmOut(host);
  const canTakeOut = host.slurm !== null && productionOf(input).state === 'in';
  // The groups this host has, with a line between two of them.
  const groups = [
    canTakeOut && (
      <Menu.Group key="production" label="Production">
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
          <Label>Take out of production…</Label>
        </Menu.Item>
      </Menu.Group>
    ),
    <Menu.Group key="supervision" label="Supervision">
      <Menu.Item
        icon={Check}
        disabled={!host.latched}
        description={
          host.latched ? menuDescription('ack') : 'Nothing to acknowledge: no latched error.'
        }
        badge={host.latched && supervisionFresh ? <ToHandle /> : undefined}
        onSelect={() => onOpen('ack')}
      >
        <Label>{menuLabel('ack')}</Label>
      </Menu.Item>
      {inMaintenance(host) ? (
        <Menu.Item
          icon={Wrench}
          description={menuDescription('maintStop')}
          badge={<ToHandle />}
          onSelect={() => onOpen('maintStop')}
        >
          <Label>{menuLabel('maintStop')}</Label>
        </Menu.Item>
      ) : (
        <Menu.Item
          icon={Wrench}
          description={menuDescription('maintStart')}
          onSelect={() => onOpen('maintStart')}
        >
          <Label>{menuLabel('maintStart')}</Label>
        </Menu.Item>
      )}
      <Menu.Item
        icon={MessageSquare}
        description={menuDescription('note')}
        onSelect={() => onOpen('note')}
      >
        <Label>{menuLabel('note')}</Label>
      </Menu.Item>
    </Menu.Group>,
    host.slurm !== null && (
      <Menu.Group key="slurm" label="Slurm">
        {outOfProduction ? (
          <Menu.Item
            icon={CirclePlay}
            description={menuDescription('resume')}
            badge={slurmFresh ? <ToHandle /> : undefined}
            onSelect={() => onDirect('resume')}
          >
            <Label>{menuLabel('resume')}</Label>
          </Menu.Item>
        ) : (
          <Menu.Item
            icon={CirclePause}
            description={menuDescription('drain')}
            onSelect={() => onOpen('drain')}
          >
            <Label>{menuLabel('drain')}</Label>
          </Menu.Item>
        )}
      </Menu.Group>
    ),
    role === 'admin' && (
      <Menu.Group key="inventory" label="Inventory">
        <Menu.Item
          icon={Layers}
          disabled
          description="Edits this host in the BlueBanquise inventory."
          badge={<Badge size="sm">Coming next</Badge>}
        >
          <Label>Edit inventory</Label>
        </Menu.Item>
      </Menu.Group>
    ),
  ].filter((group) => group !== false);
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
      {/* The mockup's width, so that each description holds on one line; never past a phone's. */}
      <Menu.Content
        aria-label="Host actions"
        width="w-[27rem]"
        className="max-w-[calc(100vw-1rem)]"
      >
        {groups.flatMap((group, i) =>
          i === 0 ? [group] : [<Menu.Separator key={`line-${i}`} />, group]
        )}
      </Menu.Content>
    </Menu>
  );
}
