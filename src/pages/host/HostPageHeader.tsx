import { Breadcrumb, Tooltip } from '@sckyzo/cosmos-react';
import {
  BellRing,
  ChartLine,
  CircleCheck,
  CircleHelp,
  FileText,
  Flame,
  OctagonAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, type RefObject } from 'react';
import { alertmanagerUrl, exploreUrl, grafanaUrl, prometheusUrl } from '../../app/links';
import { useTimeZone, formatWhen } from '../../app/time';
import type { MenuItem } from '../../components/actions/menuItems';
import { NodeMenus } from '../../components/actions/NodeMenus';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { useConfig } from '../../config';
import type { SlurmJob } from '../../data/model';
import { holdsClaim } from '../../data/production';
import { verdictOf, type Verdict, type VerdictIntent } from '../../data/verdict';
import { ClaimLine } from './ClaimLine';
import type { OpenDialog } from './HostActionDialogs';
import { toLogQL } from '../logql';
import { stillRunning, toHandle, type HostInput } from './production';

const INTENT_TEXT: Record<VerdictIntent, string> = {
  success: 'text-green-700 dark:text-green-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-red-700 dark:text-red-400',
  neutral: 'text-(--color-text-secondary)',
};
const INTENT_TILE: Record<VerdictIntent, string> = {
  success: 'bg-green-500/15',
  warning: 'bg-amber-500/15',
  danger: 'bg-red-500/15',
  neutral: 'bg-(--color-border)/40',
};

/** The verdict's icon: its words say the same, colour is never the only cue. */
const VERDICT_ICONS = {
  in: CircleCheck,
  unknown: CircleHelp,
  out: TriangleAlert,
  danger: OctagonAlert,
} as const satisfies Record<string, LucideIcon>;

const iconKey = ({ state, intent }: Verdict) =>
  state === 'out' && intent === 'danger' ? 'danger' : state;

/**
 * Something to be on, for the claim line: a state the Actions menu counts, or an alert that
 * holds a claim, silenced or not (`holdsClaim`, the store's rule for keeping one).
 */
const somethingToHandle = (input: HostInput) =>
  toHandle(input) > 0 || input.alerts.some(holdsClaim);

/**
 * The header of the host page, as the mockup draws it (direction B): the breadcrumb, then the
 * verdict tile in its own column, the name, a divider and the verdict on one row with the claim
 * line, the why line under it, and the meta with Open in at the end; the time range and the node menus on the host
 * (Probe now, Power and Actions) at the end of the first row. A menu item goes to `onAction`,
 * Take over to `onOpen`: the dialogs are the page's (`HostActionDialogs`). `running`, the kind of
 * the page's run while one goes, disables Take out of production. `jobs` are the host's running
 * jobs, newest first. `input.alerts` are the host's own, whatever their state.
 */
export function HostPageHeader({
  input,
  jobs,
  paused,
  onPaused,
  onOpen,
  onAction,
  running,
}: {
  input: HostInput;
  jobs: SlurmJob[];
  paused: boolean;
  onPaused: (paused: boolean) => void;
  onOpen: OpenDialog;
  onAction: (item: MenuItem, returnFocus: RefObject<HTMLElement | null>) => void;
  running?: 'back' | 'takeOut' | null;
}) {
  const { host, inventory: h } = input.detail;
  const { links, hosts } = useConfig();
  const timeZone = useTimeZone();
  const verdict = useMemo(
    () => verdictOf(input, jobs, hosts.verdictColor, (t) => formatWhen(t, input.now, timeZone)),
    [input, jobs, hosts.verdictColor, timeZone]
  );
  const Icon = VERDICT_ICONS[iconKey(verdict)];
  return (
    // Cosmos's PageHeader has no slot after the title, and keeps its meta in the title's column,
    // beside the controls (docs/cosmos-ports.md). Here the rows run under the controls, so each
    // holds on one line on a 1012 px page, as in the mockup. The switch is a container query: the
    // page's width decides, with the sidebar open or not. Below it, the controls go under the
    // rows, at the start, in the DOM order the tab order follows.
    <div className="@container">
      <div className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 @min-[56rem]:grid-cols-[3.25rem_minmax(0,1fr)_auto]">
        <span
          aria-hidden="true"
          data-testid="verdict-tile"
          data-intent={verdict.intent}
          className={`col-1 row-span-4 row-start-1 grid size-13 place-items-center rounded-[14px] ${INTENT_TILE[verdict.intent]} ${INTENT_TEXT[verdict.intent]}`}
        >
          <Icon className="size-7" />
        </span>
        <div className="col-2 row-start-1 min-w-0">
          <Breadcrumb items={[{ label: 'Hosts', href: '/hosts' }, { label: host.name }]} />
        </div>
        <div className="col-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2 @min-[56rem]:col-[2/-1]">
          <h1 className="text-[26px] leading-8 font-semibold text-(--color-text-primary)">
            <bdi>{host.name}</bdi>
          </h1>
          <span
            aria-hidden="true"
            className="hidden h-7 w-px bg-(--color-border) @min-[56rem]:block"
          />
          <p
            data-intent={verdict.intent}
            className={`text-[26px] leading-8 font-semibold ${INTENT_TEXT[verdict.intent]}`}
          >
            {verdict.text}
          </p>
          <ClaimLine
            host={host.name}
            claim={input.detail.store.claim}
            // A claim the store holds shows whatever the packs say: stale data makes the state
            // unknown, it does not say that nobody is on it. The store ends a claim on its own.
            active={input.detail.store.claim !== null || somethingToHandle(input)}
            onTakeOver={() => onOpen('takeOver')}
          />
        </div>
        <p className="col-2 row-start-3 text-sm text-(--color-text-secondary) @min-[56rem]:col-[2/-1]">
          {verdict.why}
        </p>
        <div className="col-2 row-start-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 @min-[56rem]:col-[2/-1]">
          <p className="text-sm text-(--color-text-secondary)">
            {`${h.group} · ${h.os} · rack ${h.rack} · ${h.ip}`}
          </p>
          <div className="flex items-center gap-2">
            <span className="text-xs text-(--color-text-secondary)">Open in</span>
            <ExternalLinkButton
              icon={ChartLine}
              label="Grafana"
              aria-label="Open in Grafana"
              url={grafanaUrl(links, host.name)}
            />
            <Tooltip content="Opens the host's logs in Grafana Explore.">
              <ExternalLinkButton
                icon={FileText}
                label="Loki"
                aria-label="Open in Loki"
                url={exploreUrl(links, toLogQL({ host: host.name }))}
              />
            </Tooltip>
            <ExternalLinkButton
              icon={Flame}
              label="Prometheus"
              aria-label="Open in Prometheus"
              url={prometheusUrl(links, host.name)}
            />
            <ExternalLinkButton
              icon={BellRing}
              label="Alertmanager"
              aria-label="Open in Alertmanager"
              url={alertmanagerUrl(links, host.name)}
            />
          </div>
        </div>
        <div className="col-[1/-1] row-start-5 mt-1 flex flex-wrap items-center gap-2 @min-[56rem]:col-3 @min-[56rem]:row-start-1 @min-[56rem]:mt-0">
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
