import { Badge, Breadcrumb, Button, IconBox, Tooltip } from '@sckyzo/cosmos-react';
import { RefreshCw, Server } from 'lucide-react';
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
 * The header of the host page, as the mockup draws it: the breadcrumb, then the name and its
 * production pill on one line, the meta on the next, the claim line under it, and at the end of
 * the first line the time range, Probe now, Power and Actions. The dialogs are the page's
 * (`HostActionDialogs`); `running`, the kind of the page's run while one goes, is the Actions
 * menu's. `alerts` are the host's own, whatever their state.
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
    // Cosmos's PageHeader has no slot after the title, and keeps its meta in the title's column,
    // beside the controls (docs/cosmos-ports.md). Here the meta and the claim line run under the
    // controls, so each holds on one line on a 1012 px page, as in the mockup. The switch is a
    // container query: the page's width decides, with the sidebar open or not. Below it, the
    // controls go under the claim line, at the start, in the DOM order the tab order follows.
    <div className="@container">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 @min-[56rem]:grid-cols-[auto_minmax(0,1fr)_auto]">
        <span aria-hidden="true">
          <IconBox
            icon={Server}
            size="xl"
            bg="bg-brand-50 dark:bg-brand-500/10"
            color="text-brand-600 dark:text-brand-400"
          />
        </span>
        <div className="min-w-0">
          <Breadcrumb items={[{ label: 'Hosts', href: '/hosts' }, { label: host.name }]} />
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-xl font-semibold text-(--color-text-primary)">
              <bdi>{host.name}</bdi>
            </h1>
            <ProductionPill input={input} />
          </div>
        </div>
        {/* The meta and the claim line come before the controls in the tab order. */}
        <div className="col-[2/-1] mt-0.5 flex min-w-0 flex-col gap-2">
          <p className="text-sm text-(--color-text-secondary)">
            {`${h.group}, ${h.hw}, ${h.os} · ${h.ip}, rack ${h.rack}`}
          </p>
          <ClaimLine
            host={host.name}
            claim={input.detail.store.claim}
            // A claim the store holds shows whatever the packs say: stale data makes the state
            // unknown, it does not say that nobody is on it. The store ends a claim on its own.
            active={input.detail.store.claim !== null || somethingToHandle(input, alerts)}
            onTakeOver={() => onOpen('takeOver')}
          />
        </div>
        <div className="col-[1/-1] mt-3 flex flex-wrap items-center gap-2 @min-[56rem]:col-[3] @min-[56rem]:row-start-1 @min-[56rem]:mt-0">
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
      </div>
    </div>
  );
}
