import { Badge, Breadcrumb, IconBox, Tooltip } from '@sckyzo/cosmos-react';
import { Server } from 'lucide-react';
import type { RefObject } from 'react';
import { useTimeZone, formatWhen } from '../../app/time';
import type { MenuItem } from '../../components/actions/menuItems';
import { NodeMenus } from '../../components/actions/NodeMenus';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import type { Alert, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { ClaimLine } from './ClaimLine';
import type { OpenDialog } from './HostActionDialogs';
import { holdsClaim } from '../../data/production';
import {
  dataAt,
  noFreshData,
  productionOf,
  stillRunning,
  toHandle,
  type PackInput,
} from './production';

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
 * Something to be on, for the claim line: a state the Actions menu counts, or an alert that
 * holds a claim, silenced or not (`holdsClaim`, the store's rule for keeping one).
 */
const somethingToHandle = (input: PackInput, alerts: Alert[]) =>
  toHandle(input) > 0 || alerts.some(holdsClaim);

/**
 * The header of the host page, as the mockup draws it: the breadcrumb, then the name and its
 * production pill on one line, the meta on the next, the claim line under it, and at the end of
 * the first line the time range and the node menus on the host: Probe now, Power and Actions. A
 * menu item goes to `onAction`, Take over to `onOpen`: the dialogs are the page's
 * (`HostActionDialogs`). `running`, the kind of the page's run while one goes, disables Take out
 * of production. `alerts` are the host's own, whatever their state.
 */
export function HostPageHeader({
  input,
  alerts,
  paused,
  onPaused,
  onOpen,
  onAction,
  running,
}: {
  input: PackInput;
  alerts: Alert[];
  paused: boolean;
  onPaused: (paused: boolean) => void;
  onOpen: OpenDialog;
  onAction: (item: MenuItem, returnFocus: RefObject<HTMLElement | null>) => void;
  running?: 'back' | 'takeOut' | null;
}) {
  const { host, inventory: h } = input.detail;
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
          <NodeMenus
            hosts={[host]}
            onOpen={onAction}
            running={running ? stillRunning(running) : null}
          />
        </div>
      </div>
    </div>
  );
}
