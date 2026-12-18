import { EmptyState, Link, Tabs } from '@sckyzo/cosmos-react';
import { ArrowDown, CircleHelp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { focusHeading } from '../app/focus';
import { useRole } from '../app/role';
import { formatWhen, useTimeZone } from '../app/time';
import { Console } from '../components/Console';
import { menuItems, type MenuItem } from '../components/actions/menuItems';
import { useNodeAction } from '../components/actions/useNodeAction';
import type { HostDetail, Snapshot } from '../data/model';
import { useHostDetail, useSnapshot } from '../data/source';
import { attentionRows, attentionText } from './host/attention';
import {
  HostActionDialogs,
  type DialogRequest,
  type OpenDialog,
  type OpenLogbook,
} from './host/HostActionDialogs';
import { HostLogs } from './host/HostLogs';
import { HostPageHeader } from './host/HostPageHeader';
import { InventoryTab } from './host/InventoryTab';
import { JobsTab } from './host/JobsTab';
import { JournalPage } from './host/JournalPage';
import { createJobsOn } from './host/jobsOn';
import { Metrics } from './host/Metrics';
import { NeedsAttention } from './host/NeedsAttention';
import { OverviewTab } from './host/OverviewTab';
import { Probes } from './host/Probes';
import { TodoCard } from './host/TodoCard';
import { productionOf, productionSteps, runStepsOf, stepsDone } from './host/production';
import { RunLine } from './host/RunLine';
import { TabLink } from './host/TabLink';
import { hostTabOf, withTab, type HostTab } from './host/tabs';
import { useStepRun } from './host/useStepRun';

const selectNow = (s: Snapshot) => s.now;
const selectSources = (s: Snapshot) => s.sources;

/** A tab's count: the digits for the eye, words for a screen reader ("Probes: 1 of 9 failed"). */
function Count({ shown, said }: { shown: string; said: string }) {
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{said}</span>
    </>
  );
}

function HostPage({ detail }: { detail: HostDetail }) {
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  const sources = useSnapshot(selectSources);
  const alerts = useSnapshot(
    useCallback((s: Snapshot) => s.alerts.filter((a) => a.host === name), [name])
  );
  const events = useSnapshot(
    useCallback((s: Snapshot) => s.events.filter((e) => e.host === name), [name])
  );
  const logs = useSnapshot(
    useCallback((s: Snapshot) => s.logs.filter((l) => l.host === name), [name])
  );
  const actions = useSnapshot(
    useCallback((s: Snapshot) => s.actions.filter((j) => j.hosts.includes(name)), [name])
  );
  const jobsOn = useMemo(() => createJobsOn(), []);
  const running = useSnapshot(
    useCallback((s: Snapshot) => jobsOn(s.jobs.running, name), [jobsOn, name])
  );
  const input = { detail, alerts, events, sources, now };
  const timeZone = useTimeZone();
  const { role } = useRole();

  // The way back to production, computed from the state, and the page's one run: it goes on
  // whatever the tab, and the band and the card read it.
  const production = productionOf(input).state;
  const out = production === 'out';
  const steps = productionSteps(input);
  const run = useStepRun(
    input,
    runStepsOf(steps, (t) => formatWhen(t, now, timeZone))
  );
  const going = run.view?.going === true ? run.view : null;

  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);

  // The page's one open dialog, whoever asks for it: the header's menus, the band or the card. An
  // action on the host opens the dialog of its menu item, as the Actions menu would.
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const openItem = useCallback(
    (item: MenuItem, returnFocus?: RefObject<HTMLElement | null>) =>
      setRequest({ kind: 'item', item, returnFocus }),
    []
  );
  const open: OpenDialog = (kind, returnFocus) => {
    if (kind === 'run' || kind === 'logbook' || kind === 'takeOver') {
      return setRequest({ kind, returnFocus });
    }
    // The band and the card show a button only while its action applies, as the menu does:
    // host/buttonItems.test.tsx checks that each state that shows a button gives its item.
    const item = menuItems([detail.host], { role, sources }).find((i) => i.key === kind);
    if (item !== undefined && item.disabled === null) openItem(item, returnFocus);
  };
  const openLogbook: OpenLogbook = useCallback(
    (text, onAdded, returnFocus) => setRequest({ kind: 'logbook', text, onAdded, returnFocus }),
    []
  );
  const close = useCallback(() => setRequest(null), []);
  const send = useNodeAction();
  const probe = () => send('probe', [name], '');

  // The tab lives in the URL. A change replaces the entry and keeps the other parameters (range).
  const [params, setParams] = useSearchParams();
  const tab = hostTabOf(params.get('tab'));
  const setTab = useCallback(
    (next: HostTab) => setParams((current) => withTab(current, next), { replace: true }),
    [setParams]
  );
  // A link to a tab moves the focus to the tab's trigger, once that tab is the selected one. The
  // band's link to the steps opens the Overview and moves it to the card's heading.
  const tabList = useRef<HTMLDivElement>(null);
  const cardHeading = useRef<HTMLHeadingElement>(null);
  const focusTo = useRef<{ tab: HostTab; target: 'trigger' | 'card' } | null>(null);
  const onTab = useCallback(
    (next: HostTab) => {
      focusTo.current = { tab: next, target: 'trigger' };
      setTab(next);
    },
    [setTab]
  );
  const toSteps = useCallback(() => {
    focusTo.current = { tab: 'overview', target: 'card' };
    setTab('overview');
  }, [setTab]);
  useEffect(() => {
    const pending = focusTo.current;
    if (pending?.tab !== tab) return;
    focusTo.current = null;
    if (pending.target === 'card') focusHeading(cardHeading.current);
    else tabList.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  });

  // A link to #back-to-production, on the Overview and out of production: once the card has
  // rendered, its heading takes the focus, which brings it into view. Once only: the card going and
  // coming back does not call the focus again.
  const { hash } = useLocation();
  const hashFocused = useRef(false);
  useEffect(() => {
    if (hashFocused.current || hash !== '#back-to-production' || tab !== 'overview' || !out) return;
    hashFocused.current = true;
    focusHeading(cardHeading.current);
  }, [hash, tab, out]);

  const { probes } = detail.supervision;
  const failed = probes.filter((p) => p.ok === false).length;

  // The band's status: the run's line, its live region on the page whenever the band shows; out
  // of production, with no run to tell of, the link to the steps left.
  const rows = attentionRows(input);
  const left = steps.length - stepsDone(steps);
  const status =
    rows.length > 0 || run.view !== null || out ? (
      <div className="flex flex-wrap items-center gap-2">
        <RunLine view={run.view} onStop={run.stop} alone={rows.length === 0} />
        {run.view === null && out && (
          // The mockup's link: small, light, with an arrow down to the card.
          <TabLink tab="overview" onTab={toSteps} variant="opacity-hover" className="text-xs">
            {`${left} ${left === 1 ? 'step' : 'steps'} to production`}
            <ArrowDown aria-hidden className="size-3.5" />
          </TabLink>
        )}
      </div>
    ) : undefined;
  // An action's reason opens with the title of the first row, and a comma to go on from.
  const prefill =
    rows.length === 0 ? '' : `${attentionText(rows[0]!, (t) => formatWhen(t, now, timeZone))}, `;

  return (
    <div className="flex flex-col gap-4">
      <HostPageHeader
        input={input}
        alerts={alerts}
        paused={paused}
        onPaused={setPaused}
        onOpen={open}
        onAction={openItem}
        running={going?.kind ?? null}
      />
      <NeedsAttention
        rows={rows}
        now={now}
        onAction={open}
        status={status}
        tone={
          run.view === null
            ? undefined
            : run.view.going
              ? 'info'
              : run.view.done
                ? 'success'
                : 'danger'
        }
      />
      <div ref={tabList}>
        <Tabs value={tab} onChange={(next) => setTab(hostTabOf(next))}>
          <Tabs.List>
            <Tabs.Trigger value="overview">Overview</Tabs.Trigger>
            <Tabs.Trigger
              value="probes"
              badge={
                failed > 0 ? (
                  <Count
                    shown={`${failed}/${probes.length}`}
                    said={`: ${failed} of ${probes.length} failed`}
                  />
                ) : undefined
              }
            >
              Probes
            </Tabs.Trigger>
            <Tabs.Trigger value="metrics">Metrics</Tabs.Trigger>
            <Tabs.Trigger
              value="jobs"
              badge={<Count shown={String(running.length)} said={`: ${running.length} running`} />}
            >
              Jobs
            </Tabs.Trigger>
            <Tabs.Trigger value="journal">Journal</Tabs.Trigger>
            <Tabs.Trigger value="logs">Logs</Tabs.Trigger>
            <Tabs.Trigger value="console">Console</Tabs.Trigger>
            <Tabs.Trigger value="inventory">Inventory</Tabs.Trigger>
          </Tabs.List>
          {/* A panel renders only while its tab is selected: no query runs twice. */}
          <Tabs.Panel value="overview">
            <OverviewTab
              input={input}
              logs={logs}
              jobs={running}
              paused={paused}
              onTab={onTab}
              onLogbook={openLogbook}
              todo={
                out ? (
                  <TodoCard
                    input={input}
                    steps={steps}
                    intent="warning"
                    running={going === null ? null : { kind: going.kind, step: going.step }}
                    onOpen={open}
                    onProbe={probe}
                    onRun={() => open('run')}
                    onStop={run.stop}
                    headingRef={cardHeading}
                  />
                ) : undefined
              }
            />
          </Tabs.Panel>
          <Tabs.Panel value="probes">
            <Probes supervision={detail.supervision} group={detail.inventory.group} now={now} />
          </Tabs.Panel>
          <Tabs.Panel value="metrics">
            <Metrics host={name} paused={paused} />
          </Tabs.Panel>
          <Tabs.Panel value="jobs">
            <JobsTab input={input} jobs={running} />
          </Tabs.Panel>
          <Tabs.Panel value="journal">
            <JournalPage input={input} actions={actions} onLogbook={openLogbook} />
          </Tabs.Panel>
          <Tabs.Panel value="logs">
            <HostLogs host={name} logs={logs} />
          </Tabs.Panel>
          <Tabs.Panel value="console">
            <Console host={name} lines={detail.console} />
          </Tabs.Panel>
          <Tabs.Panel value="inventory">
            <InventoryTab detail={detail} />
          </Tabs.Panel>
        </Tabs>
      </div>
      <HostActionDialogs
        detail={detail}
        steps={steps}
        production={production}
        record={steps.find((s) => s.id === 'record')?.record ?? null}
        request={request}
        prefill={prefill}
        onClose={close}
        onRun={run.start}
      />
    </div>
  );
}

/** The host page at `/hosts/<name>`: one host's header, what needs attention, and eight tabs. */
export function Host() {
  const { name = '' } = useParams();
  const detail = useHostDetail(name);
  if (detail === null) {
    return (
      <EmptyState
        icon={CircleHelp}
        title={`No host named ${name}`}
        description="It is not in the inventory."
        action={<Link href="/">Back to the overview</Link>}
      />
    );
  }
  // A key per host: the pause, the open dialog, the focus request and the run of one host do not
  // carry to the next. Its run ends with its page, after the step in flight.
  return <HostPage key={name} detail={detail} />;
}
