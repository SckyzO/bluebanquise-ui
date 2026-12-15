import { Badge, Breadcrumb, Button, PageHeader, Tooltip } from '@sckyzo/cosmos-react';
import { Cpu, Network, RefreshCw, Server } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { focusIfLost } from '../../app/focus';
import { useTimeZone, formatWhen } from '../../app/time';
import { POWER_KEYS, PROBE_TOOLTIP, menuLabel, type DirectKey } from '../../components/actionAsks';
import { PowerMenu } from '../../components/PowerMenu';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import type { Alert, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { ActionsMenu } from './ActionsMenu';
import { ClaimLine } from './ClaimLine';
import type { OpenDialog } from './HostActionDialogs';
import { dataAt, isStale, noFreshData, productionOf, toHandle, type PackInput } from './production';

const selectNow = (s: Snapshot) => s.now;

function ProductionPill({ input }: { input: PackInput }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const production = productionOf(input);
  if (production.state === 'in') return <Badge intent="success">In production</Badge>;
  if (production.state === 'out') {
    return (
      <Badge intent="warning">
        {production.toHandle > 0
          ? `Out of production: ${production.toHandle} to handle`
          : 'Out of production'}
      </Badge>
    );
  }
  const { pack } = production;
  return (
    <Tooltip content={noFreshData(pack, dataAt(input, pack), (t) => formatWhen(t, now, timeZone))}>
      <span tabIndex={0}>
        <Badge intent="neutral">State unknown</Badge>
      </span>
    </Tooltip>
  );
}

/**
 * Something to be on, for the claim line: a state the Actions menu counts, or an alert that fires
 * and that nobody silenced. It is the store's rule for keeping a claim: an inhibition is a rule's
 * doing, not a person's, so an inhibited alert still holds one.
 */
const somethingToHandle = (input: PackInput, alerts: Alert[]) =>
  toHandle(input) > 0 || alerts.some((a) => a.state === 'firing' || a.state === 'inhibited');

/**
 * The header of the host page: breadcrumb, name, production pill, meta, the claim line under it,
 * and at the end of the line the time range, Probe now, Power and Actions. The dialogs are the
 * page's (`HostActionDialogs`); `running`, the kind of the page's run while one goes, is the
 * Actions menu's. `alerts` are the host's own, whatever their state.
 */
export function HostPageHeader({
  input,
  alerts,
  paused,
  onPaused,
  onOpen,
  onDirect,
  running,
}: {
  input: PackInput;
  alerts: Alert[];
  paused: boolean;
  onPaused: (paused: boolean) => void;
  onOpen: OpenDialog;
  onDirect: (key: DirectKey) => void;
  running?: 'back' | 'takeOut' | null;
}) {
  const { host, inventory: h } = input.detail;
  // A Supervision probe job that runs on this host holds it.
  const probing = useSnapshot(
    useCallback(
      (s: Snapshot) =>
        s.actions.some(
          (j) =>
            j.pack === 'supervision' &&
            j.action === 'probe' &&
            j.state === 'running' &&
            j.hosts.includes(host.name)
        ),
      [host.name]
    )
  );
  // Probe now disables itself while the job runs: the focus goes to the heading, not to <body>.
  useEffect(() => {
    if (probing) focusIfLost();
  }, [probing]);
  // With stale Operation data nothing is disabled: the pack answers for itself.
  const power =
    !isStale(input, 'operation') && (host.power === 'on' || host.power === 'off')
      ? host.power
      : null;
  return (
    <PageHeader
      as="h1"
      title={host.name}
      icon={Server}
      breadcrumb={<Breadcrumb items={[{ label: 'Hosts', href: '/hosts' }, { label: host.name }]} />}
      meta={
        // The claim line on a line of its own, and before the controls in the tab order.
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <ProductionPill input={input} />
            <PageHeader.MetaItem icon={Cpu}>
              {h.group}, {h.hw}, {h.os}
            </PageHeader.MetaItem>
            <PageHeader.MetaItem icon={Network}>
              {h.ip}, rack {h.rack}
            </PageHeader.MetaItem>
          </div>
          <ClaimLine
            host={host.name}
            claim={input.detail.store.claim}
            // A claim the store holds shows whatever the packs say: stale data makes the state
            // unknown, it does not say that nobody is on it. The store ends a claim on its own.
            active={input.detail.store.claim !== null || somethingToHandle(input, alerts)}
            onTakeOver={() => onOpen('takeOver')}
          />
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangeControls paused={paused} onPaused={onPaused} />
          <Tooltip content={PROBE_TOOLTIP}>
            <Button icon={RefreshCw} loading={probing} onClick={() => onDirect('probe')}>
              {probing ? 'Probing…' : menuLabel('probe')}
            </Button>
          </Tooltip>
          <PowerMenu
            power={power}
            tooltip="Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs."
            onPick={(action) => {
              const key = POWER_KEYS[action];
              if (key === 'powerOff' || key === 'powerReset') onOpen(key);
              else onDirect(key);
            }}
          />
          <ActionsMenu input={input} onOpen={onOpen} onDirect={onDirect} running={running} />
        </div>
      }
    />
  );
}
