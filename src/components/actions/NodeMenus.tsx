// The node menus: Probe now, Power ▾ and Actions ▾ (N), for one node or many. The host
// page passes its one host and gets its own menu; more nodes get every item, each said for the
// nodes it acts on.
import { Badge, HealthDot, Menu, Tooltip } from '@sckyzo/cosmos-react';
import {
  Bell,
  BellOff,
  Check,
  CircleOff,
  CirclePause,
  CirclePlay,
  Cpu,
  DoorOpen,
  Ellipsis,
  HardDrive,
  Layers,
  LogOut,
  type LucideIcon,
  MessageSquare,
  Network,
  Power,
  RefreshCw,
  RotateCw,
  Settings,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import type { Host, Snapshot } from '../../data/model';
import { selectSilences, selectSources, useSnapshot, useSource } from '../../data/source';
import { PROBE_TOOLTIP, menuLabel, type NodeActionKey } from '../actionAsks';
import { OperatorButton } from '../OperatorButton';
import { useWindow } from '../table/widths';
import { NO_NODE_CHECKED, OPERATOR_NEEDED } from './guards';
import { handleCount, menuItems, type MenuGroup, type MenuItem } from './menuItems';
import { useNodeAction } from './useNodeAction';

// Each item has the icon of its action in the menus and the Back to production card.
const ICONS: Record<NodeActionKey, LucideIcon> = {
  powerOn: Power,
  powerOff: CircleOff,
  powerReset: RotateCw,
  bootPxe: Network,
  bootDisk: HardDrive,
  bootBios: Settings,
  takeOut: LogOut,
  silence: BellOff,
  expireSilence: Bell,
  ack: Check,
  maintStart: Wrench,
  maintStop: Wrench,
  note: MessageSquare,
  drain: CirclePause,
  resume: CirclePlay,
  editInventory: Layers,
};

/** Power off and reset kill the running jobs: their items are red. */
const DANGER = new Set<NodeActionKey>(['powerOff', 'powerReset']);

const GROUP_LABELS: Record<MenuGroup, string> = {
  power: 'Through bluebanquise-power (BMC)',
  boot: 'Next boot device',
  production: 'Production',
  alertmanager: 'Alertmanager',
  supervision: 'Supervision',
  slurm: 'Slurm',
  inventory: 'Inventory',
};

/** The icons of the Actions menu's groups. The Power menu's two groups have none. */
const GROUP_ICONS: Partial<Record<MenuGroup, LucideIcon>> = {
  production: DoorOpen,
  alertmanager: Bell,
  supervision: ShieldCheck,
  slurm: Cpu,
  inventory: Layers,
};

const POWER_GROUPS: MenuGroup[] = ['power', 'boot'];
const ACTION_GROUPS: MenuGroup[] = [
  'production',
  'alertmanager',
  'supervision',
  'slurm',
  'inventory',
];

const POWER_TOOLTIP =
  'Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs.';

/** The dot of an item that N counts: a bare dot, named for a screen reader. */
function ToHandle() {
  return <HealthDot status="WARN" size="sm" label="to handle" />;
}

/**
 * What an item says under its label: why it is disabled, else its sentence. On a set, an item that
 * leaves nodes out says on how many it acts: "On 2 of the 4."
 */
function descriptionOf(item: MenuItem, total: number): string {
  if (item.disabled !== null || item.hosts.length === total) return item.description;
  return `${item.description} On ${item.hosts.length} of the ${total}.`;
}

/**
 * The tooltip of a menu's trigger. With no node to act on, the trigger is disabled and takes no
 * focus: its wrapper does, so the tooltip that says why can be reached, as `OperatorButton` does.
 */
function TriggerTooltip({
  none,
  content,
  children,
}: {
  none: boolean;
  content: string;
  children: ReactNode;
}) {
  if (none) {
    return (
      <Tooltip content={NO_NODE_CHECKED}>
        <span tabIndex={0}>{children}</span>
      </Tooltip>
    );
  }
  return <Tooltip content={content}>{children}</Tooltip>;
}

/** The groups of a menu, in this order, that have an item, with a line between two of them. */
function MenuGroups({
  items,
  groups,
  total,
  onPick,
}: {
  items: MenuItem[];
  groups: MenuGroup[];
  total: number;
  onPick(item: MenuItem): void;
}) {
  const shown = groups.flatMap((group) => {
    const list = items.filter((item) => item.group === group);
    return list.length === 0 ? [] : [{ group, list }];
  });
  return shown.flatMap(({ group, list }, i) => {
    const element = (
      <Menu.Group key={group} label={GROUP_LABELS[group]} icon={GROUP_ICONS[group]}>
        {list.map((item) => {
          const danger = DANGER.has(item.key);
          return (
            <Menu.Item
              key={item.key}
              icon={ICONS[item.key]}
              intent={danger ? 'danger' : undefined}
              disabled={item.disabled !== null}
              description={descriptionOf(item, total)}
              badge={
                // Edit inventory is not there yet: its "Coming next" is a tag, its sentence stays.
                item.key === 'editInventory' ? (
                  <Badge size="sm">{item.disabled}</Badge>
                ) : item.dot ? (
                  <ToHandle />
                ) : undefined
              }
              onSelect={() => onPick(item)}
            >
              {item.label}
            </Menu.Item>
          );
        })}
      </Menu.Group>
    );
    return i === 0 ? [element] : [<Menu.Separator key={`line-${group}`} />, element];
  });
}

/**
 * Power ▾, Actions ▾ (N) and Probe now for `hosts`, as the host page draws them: the items of
 * `menuItems`, a dot on each state to handle, N their count. Probe now sends at once, with no
 * dialog: it changes nothing, and reads "Probing…" while a probe job holds one of the nodes. A
 * viewer gets it disabled with why, as every item. Any other item goes to `onOpen` with the trigger
 * of its menu, where its dialog gives the focus back. With no host, as the issue panel's nodes are
 * all unchecked, the three are disabled and say why. A control the source cannot serve is absent, as
 * is a menu with none of its items. Probe now is the host page's primary action, and comes last
 * there, as every filled button; the issue panel, whose claim button is, asks for it `secondary`,
 * and it comes first.
 */
export function NodeMenus({
  hosts,
  onOpen,
  running = null,
  probeVariant = 'primary',
  isInFoot = false,
}: {
  hosts: readonly Host[];
  onOpen(item: MenuItem, returnFocus: RefObject<HTMLElement | null>): void;
  /** While the host page's run goes on its node, why Take out of production is disabled. */
  running?: string | null;
  probeVariant?: 'primary' | 'secondary';
  /** In the foot of a drawer: no icons, and on a phone, one menu that holds the three. */
  isInFoot?: boolean;
}) {
  const { role } = useRole();
  const isOneMenu = useWindow().phone && isInFoot;
  const { can } = useSource();
  const sources = useSnapshot(selectSources);
  const silences = useSnapshot(selectSilences);
  const send = useNodeAction();
  const powerTrigger = useRef<HTMLButtonElement>(null);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  const names = hosts.map((h) => h.name);
  const nodes = names.join(' ');
  // A Supervision probe job that runs on one of the nodes holds Probe now.
  const probing = useSnapshot(
    useCallback(
      (s: Snapshot) => {
        const held = new Set(nodes.split(' '));
        return s.actions.some(
          (j) =>
            j.pack === 'supervision' &&
            j.action === 'probe' &&
            j.state === 'running' &&
            j.hosts.some((h) => held.has(h))
        );
      },
      [nodes]
    )
  );
  // Probe now disables itself while the job runs: the focus goes to the heading, not to <body>.
  useEffect(() => {
    if (probing) focusIfLost();
  }, [probing]);

  const items = menuItems(hosts, { role, can, sources, running, silences });
  const n = handleCount(items);
  const total = hosts.length;
  const none = total === 0;
  const one = total === 1;
  const toHandle = n > 0 ? ` ${n} to handle: their items carry a dot.` : '';
  const probeDoes = one
    ? PROBE_TOOLTIP
    : `Runs the probes of these ${total} nodes now, outside the regular loop.`;
  let does = one
    ? 'Alertmanager, Supervision, Slurm and inventory actions on this host.'
    : `Alertmanager, Supervision and Slurm actions on these ${total} nodes.`;
  if (!can.actions && !can.silences)
    does = `Writes in the journal of ${one ? 'this host' : `these ${total} nodes`}.`;

  // Probe now changes nothing, yet a viewer cannot send it: disabled with why, as every item.
  const probe = !isOneMenu && (
    <OperatorButton
      needs="actions"
      variant={probeVariant}
      icon={isInFoot ? undefined : RefreshCw}
      loading={probing}
      why={none ? NO_NODE_CHECKED : null}
      tooltip={probeDoes}
      onClick={() => send('probe', names, '')}
    >
      {probing ? 'Probing…' : menuLabel('probe')}
    </OperatorButton>
  );
  return (
    <>
      {probeVariant === 'secondary' && probe}
      {can.actions && !isOneMenu && (
        <Menu>
          <TriggerTooltip none={none} content={POWER_TOOLTIP}>
            <Menu.Trigger
              ref={powerTrigger}
              variant="secondary"
              icon={isInFoot ? undefined : Power}
              disabled={none}
            >
              Power
            </Menu.Trigger>
          </TriggerTooltip>
          {/* The width of the Actions menu: each description holds on one line. */}
          <Menu.Content
            aria-label="Power actions"
            width="w-[27rem]"
            className="max-w-[calc(100vw-1rem)]"
          >
            <MenuGroups
              items={items}
              groups={POWER_GROUPS}
              total={total}
              onPick={(item) => onOpen(item, powerTrigger)}
            />
          </Menu.Content>
        </Menu>
      )}
      <Menu>
        <TriggerTooltip none={none} content={does + toHandle}>
          <Menu.Trigger
            ref={actionsTrigger}
            variant="secondary"
            icon={isInFoot ? undefined : Ellipsis}
            disabled={none}
            aria-label={n > 0 ? `Actions, ${n} to handle` : 'Actions'}
          >
            Actions{' '}
            {/* The space keeps the filled counter a word apart from the label: "Actions 2". */}
            {n > 0 && (
              <Badge size="sm" intent="brand" appearance="solid" className="ms-2">
                {n}
              </Badge>
            )}
          </Menu.Trigger>
        </TriggerTooltip>
        {/* Wide enough that each description holds on one line; never past a phone's. */}
        <Menu.Content
          aria-label="Host actions"
          width="w-[27rem]"
          className="max-w-[calc(100vw-1rem)]"
        >
          {isOneMenu && can.actions && (
            <>
              <Menu.Item
                icon={RefreshCw}
                disabled={probing || role === 'viewer'}
                description={role === 'viewer' ? OPERATOR_NEEDED : probeDoes}
                onSelect={() => send('probe', names, '')}
              >
                {menuLabel('probe')}
              </Menu.Item>
              <Menu.Separator />
            </>
          )}
          <MenuGroups
            items={items}
            groups={isOneMenu ? [...POWER_GROUPS, ...ACTION_GROUPS] : ACTION_GROUPS}
            total={total}
            onPick={(item) => onOpen(item, actionsTrigger)}
          />
        </Menu.Content>
      </Menu>
      {probeVariant === 'primary' && probe}
    </>
  );
}
