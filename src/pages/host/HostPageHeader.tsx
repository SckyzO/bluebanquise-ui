import { Badge, PageHeader } from '@sckyzo/cosmos-react';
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
import type { RefObject } from 'react';
import { alertmanagerHostUrl, exploreUrl, grafanaUrl, prometheusUrl } from '../../app/links';
import type { MenuItem } from '../../components/actions/menuItems';
import { NodeMenus } from '../../components/actions/NodeMenus';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { TimeRangeControls } from '../../components/TimeRangeControls';
import { useConfig } from '../../config';
import type { InventoryHost } from '../../data/model';
import { holdsClaim } from '../../data/production';
import type { Verdict } from '../../data/verdict';
import { ClaimLine } from './ClaimLine';
import type { OpenDialog } from './HostActionDialogs';
import { useTimeRange } from '../../app/timeRangeContext';
import { hostQuery } from '../../data/logql';
import { stillRunning, toHandle, type HostInput } from './production';

/** The verdict's icon: its words say the same, colour is never the only cue. */
const VERDICT_ICONS = {
  in: CircleCheck,
  unknown: CircleHelp,
  out: TriangleAlert,
  danger: OctagonAlert,
} as const satisfies Record<string, LucideIcon>;

const iconKey = ({ state, intent }: Verdict) =>
  state === 'out' && intent === 'danger' ? 'danger' : state;

/** "fn_compute · os_rocky9 · rack r01 · 10.10.4.17", without what the inventory does not say. */
const inventoryLine = ({ group, os, rack, ip }: InventoryHost) =>
  [group, os, rack === null ? null : `rack ${rack}`, ip]
    .filter((part) => part !== null)
    .join(' · ');

/**
 * Something to be on, for the claim line: a state the Actions menu counts, or an alert that
 * holds a claim, silenced or not (`holdsClaim`, the store's rule for keeping one).
 */
const somethingToHandle = (input: HostInput) =>
  toHandle(input) > 0 || input.alerts.some(holdsClaim);

/**
 * The header of the host page: Cosmos's `PageHeader`, as every other page has it, and the same on
 * every section. The title is the host's name, the description its inventory line, and the meta
 * says the verdict as a badge, why, who is on it, and Open in at the end of its row, on a site that
 * has set one of its links. The actions are the time range and the node menus on the host (Probe
 * now, Power and Actions). A menu item goes to `onAction`, Take over to `onOpen`: the dialogs are
 * the page's (`HostActionDialogs`).
 * `running`, the kind of the page's run while one goes, disables Take out of production.
 * `verdict` is what the page worked out of the host (`verdictOf`). `input.alerts` are the host's
 * own, whatever their state.
 */
export function HostPageHeader({
  input,
  verdict,
  paused,
  onPaused,
  onOpen,
  onAction,
  running,
}: {
  input: HostInput;
  verdict: Verdict;
  paused: boolean;
  onPaused: (paused: boolean) => void;
  onOpen: OpenDialog;
  onAction: (item: MenuItem, returnFocus: RefObject<HTMLElement | null>) => void;
  running?: 'back' | 'takeOut' | null;
}) {
  const { host, inventory: h, store } = input.detail;
  const claim = store?.claim ?? null;
  const { links, logs, hosts: rules } = useConfig();
  const { range } = useTimeRange();
  const grafana = grafanaUrl(links, host.name);
  const loki = exploreUrl(links, logs, hostQuery(host.name, logs), range);
  const prometheus = prometheusUrl(links, host.name, rules);
  const alertmanager = alertmanagerHostUrl(links, host.name, input.alerts, rules);
  const opens = [grafana, loki, prometheus, alertmanager].some((url) => url !== null);
  return (
    <PageHeader
      as="h1"
      title={host.name}
      description={inventoryLine(h)}
      // The meta runs long (the verdict, why, the claim, Open in): a line of its own under the
      // controls, Open in at its end, under them.
      metaPosition="below"
      meta={
        <>
          <Badge intent={verdict.intent} size="lg" icon={VERDICT_ICONS[iconKey(verdict)]}>
            {verdict.text}
          </Badge>
          {verdict.why !== '' && <span>{verdict.why}</span>}
          <ClaimLine
            host={host.name}
            claim={claim}
            // A claim the store holds shows whatever the packs say: stale data makes the state
            // unknown, it does not say that nobody is on it. The store ends a claim on its own.
            active={claim !== null || somethingToHandle(input)}
            onTakeOver={() => onOpen('takeOver')}
          />
          {opens && (
            <div className="ms-auto flex items-center gap-2">
              <span className="text-xs">Open in</span>
              <ExternalLinkButton
                icon={ChartLine}
                label="Grafana"
                aria-label="Open in Grafana"
                url={grafana}
              />
              <ExternalLinkButton
                icon={FileText}
                label="Loki"
                aria-label="Open in Loki"
                tooltip="Opens the host's logs in Grafana Explore."
                url={loki}
              />
              <ExternalLinkButton
                icon={Flame}
                label="Prometheus"
                aria-label="Open in Prometheus"
                url={prometheus}
              />
              <ExternalLinkButton
                icon={BellRing}
                label="Alertmanager"
                aria-label="Open in Alertmanager"
                url={alertmanager}
              />
            </div>
          )}
        </>
      }
      actions={
        <>
          <TimeRangeControls paused={paused} onPaused={onPaused} />
          <NodeMenus
            hosts={[host]}
            onOpen={onAction}
            running={running ? stillRunning(running) : null}
          />
        </>
      }
    />
  );
}
