import { EmptyState, Link, Tabs } from '@sckyzo/cosmos-react';
import { ArrowDown, CircleHelp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { focusHeading, focusIsLost } from '../app/focus';
import { formatWhen, useTimeZone } from '../app/time';
import { Console } from '../components/Console';
import type { HostDetail, Snapshot } from '../data/model';
import { useHostDetail, useSnapshot } from '../data/source';
import { attentionRows } from './host/attention';
import { BackToProduction } from './host/BackToProduction';
import { EventsTab } from './host/EventsTab';
import { HostActionDialogs, type DialogRequest, type OpenDialog } from './host/HostActionDialogs';
import { HostLogs } from './host/HostLogs';
import { HostPageHeader } from './host/HostPageHeader';
import { InventoryTab } from './host/InventoryTab';
import { JobsTab } from './host/JobsTab';
import { createJobsOn } from './host/jobsOn';
import { Metrics } from './host/Metrics';
import { NeedsAttention, type BandAction } from './host/NeedsAttention';
import { OverviewTab } from './host/OverviewTab';
import { Probes } from './host/Probes';
import {
  productionFacts,
  productionOf,
  productionSteps,
  runStepsOf,
  stepsDone,
} from './host/production';
import { RunLine } from './host/RunLine';
import { TabLink } from './host/TabLink';
import { hostTabOf, withTab, type HostTab } from './host/tabs';
import { useDirectAction } from './host/useDirectAction';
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

  // The page's one open dialog, whoever asks for it: the header's menus or the band.
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const open = useCallback<OpenDialog>(
    (kind, returnFocus) => setRequest({ kind, returnFocus }),
    []
  );
  const close = useCallback(() => setRequest(null), []);
  const direct = useDirectAction(name);
  // The band's Resume asks nothing, so no dialog gives the focus back: when Slurm shows the node
  // back, its row goes with the button that had the focus, and the focus goes where the band says.
  const resumed = useRef<{ opener: Element; returnFocus: RefObject<HTMLElement | null> } | null>(
    null
  );
  const onBand = (action: BandAction, returnFocus: RefObject<HTMLElement | null>) => {
    if (action !== 'resume') return open(action, returnFocus);
    const opener = document.activeElement;
    resumed.current = opener === null ? null : { opener, returnFocus };
    direct('resume');
  };
  useEffect(() => {
    const pending = resumed.current;
    if (pending === null) return;
    if (pending.opener.isConnected) {
      // Its row is still there: wait for it to go, unless the focus has moved on.
      if (document.activeElement !== pending.opener) resumed.current = null;
      return;
    }
    resumed.current = null;
    if (!focusIsLost()) return;
    const target = pending.returnFocus.current;
    if (target?.matches('h1')) focusHeading(target);
    else target?.focus();
  });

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
  const { facts, suggestions } = productionFacts(input, steps);

  return (
    <div className="flex flex-col gap-4">
      <HostPageHeader
        input={input}
        alerts={alerts}
        paused={paused}
        onPaused={setPaused}
        onOpen={open}
        onDirect={direct}
        running={going?.kind ?? null}
      />
      <NeedsAttention
        rows={rows}
        now={now}
        onAction={onBand}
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
            <Tabs.Trigger value="events">Events</Tabs.Trigger>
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
              backToProduction={
                out ? (
                  <BackToProduction
                    input={input}
                    steps={steps}
                    facts={facts}
                    suggestions={suggestions}
                    running={going === null ? null : { kind: going.kind, step: going.step }}
                    onOpen={open}
                    onDirect={direct}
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
          <Tabs.Panel value="events">
            <EventsTab events={events} jobs={actions} now={now} />
          </Tabs.Panel>
          <Tabs.Panel value="logs">
            <HostLogs host={name} logs={logs} />
          </Tabs.Panel>
          <Tabs.Panel value="console">
            <Console host={name} lines={detail.console} />
          </Tabs.Panel>
          <Tabs.Panel value="inventory">
            <InventoryTab detail={detail} onLogbook={() => open('logbook')} />
          </Tabs.Panel>
        </Tabs>
      </div>
      <HostActionDialogs
        detail={detail}
        steps={steps}
        production={production}
        record={steps[0]?.record ?? null}
        request={request}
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
