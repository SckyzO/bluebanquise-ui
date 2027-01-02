import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Navigate, Outlet, useLocation, useParams, useSearchParams } from 'react-router';
import { focusHeading, focusIsLost } from '../app/focus';
import { scrollToTop } from '../app/routeFocus';
import { useRole } from '../app/role';
import { ToolsContext } from '../app/site';
import { formatWhen, useTimeZone } from '../app/time';
import { useConfig } from '../config';
import { menuItems, type MenuItem } from '../components/actions/menuItems';
import { useNodeAction } from '../components/actions/useNodeAction';
import { hostEvents } from '../data/hostEvents';
import { journalOf, lastDay } from '../data/hostJournal';
import type { HostDetail, Snapshot } from '../data/model';
import { isInstalled } from '../data/packs';
import { productionOf, productionSteps } from '../data/production';
import {
  selectNow,
  selectReads,
  selectSilences,
  selectSources,
  useHostDetail,
  useSnapshot,
  useSource,
} from '../data/source';
import { useGpuNow } from '../data/useGpuQuery';
import { CURRENT_RANGE_MS } from '../data/useRangeQuery';
import { verdictOf } from '../data/verdict';
import { HANDS_ON } from '../components/frame';
import { attentionRows, attentionText } from './host/attention';
import {
  HostActionDialogs,
  type DialogRequest,
  type OpenDialog,
  type OpenLogbook,
} from './host/HostActionDialogs';
import { HostCharts } from './host/HostCharts';
import { HostPageHeader } from './host/HostPageHeader';
import { gpusInTrouble, gpuTempThreshold, hostHasGpus, type GpuPresence } from './host/gpus';
import { createJobsOn } from './host/jobsOn';
import { NextLine } from './host/NextLine';
import { TodoCard } from './host/TodoCard';
import { runStepsOf } from './host/production';
import { SectionLinks } from './host/SectionLinks';
import { SystemTiles } from './host/SystemTiles';
import {
  HOST_SECTIONS,
  redirectOf,
  sectionOf,
  sectionPath,
  type HostSection,
} from './host/sections';
import type { HostOutlet } from './host/SectionPage';
import { UnknownHost } from './host/UnknownHost';
import { useStepRun } from './host/useStepRun';
import { PageFrame } from '../components/PageFrame';

const selectEvents = (s: Snapshot) => s.events;

function HostPage({ detail, section }: { detail: HostDetail; section: HostSection }) {
  const { name } = detail.host;
  const now = useSnapshot(selectNow);
  const sources = useSnapshot(selectSources);
  const reads = useSnapshot(selectReads);
  const silences = useSnapshot(selectSilences);
  const alerts = useSnapshot(
    useCallback((s: Snapshot) => s.alerts.filter((a) => a.host === name), [name])
  );
  const allEvents = useSnapshot(selectEvents);
  const events = useMemo(() => hostEvents(allEvents, detail), [allEvents, detail]);
  const actions = useSnapshot(
    useCallback((s: Snapshot) => s.actions.filter((j) => j.hosts.includes(name)), [name])
  );
  const jobsOn = useMemo(() => createJobsOn(), []);
  const running = useSnapshot(
    useCallback((s: Snapshot) => jobsOn(s.jobs.running, name), [jobsOn, name])
  );
  // The host's GPUs now: the link and its count read them live, whatever the section and the pause.
  const gpuNow = useGpuNow(name, CURRENT_RANGE_MS, false);
  // A host has GPUs when its inventory lists them or when they answer: null hides the link and the
  // section. Before the first answer the inventory gives the count.
  const gpus: GpuPresence | null = hostHasGpus(detail.inventory.gpus, gpuNow.value)
    ? {
        inTrouble: gpusInTrouble(
          gpuNow.value ?? [],
          gpuTempThreshold(detail.supervision?.config ?? null)
        ).length,
        total: gpuNow.value?.length ?? detail.inventory.gpus?.length ?? 0,
      }
    : null;
  // What this site or this host does not have: no link, no card, no section.
  const noProbes = !isInstalled(sources.supervision);
  const noGpus = gpus === null;
  const noJobs = !isInstalled(sources.slurm);
  const noLogs = !useContext(ToolsContext).has('loki');
  const noConsole = !isInstalled(sources.operation);
  const absent = useMemo<ReadonlySet<HostSection>>(() => {
    const lacks: Partial<Record<HostSection, boolean>> = {
      probes: noProbes,
      gpus: noGpus,
      jobs: noJobs,
      logs: noLogs,
      console: noConsole,
    };
    return new Set(HOST_SECTIONS.filter((s) => lacks[s] === true));
  }, [noProbes, noGpus, noJobs, noLogs, noConsole]);
  const input = { detail, alerts, events, sources, reads, now };
  const timeZone = useTimeZone();
  const { hosts } = useConfig();
  const { role } = useRole();
  const { can } = useSource();

  // The way back to production, computed from the state, and the page's one run: it goes on
  // whatever the section, and the next line and the card read it.
  const production = productionOf(input).state;
  // While nothing has given the jobs, or without their section, the page says nothing of them.
  const known = noJobs || reads.jobs.asOf === null ? null : running;
  const verdict = verdictOf(input, known, hosts.verdictColor, (t) => formatWhen(t, now, timeZone));
  const out = production === 'out';
  const steps = productionSteps(input);
  const run = useStepRun(
    input,
    runStepsOf(steps, (t) => formatWhen(t, now, timeZone))
  );
  const going = run.view?.going === true ? run.view : null;

  // The pause belongs to this page: the range is the only thing that carries to another.
  const [paused, setPaused] = useState(false);

  // The page's one open dialog, whoever asks for it: the header's menus or the card. An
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
    // The card shows a button only while its action applies, as the menu does:
    // host/buttonItems.test.tsx checks that each state that shows a button gives its item.
    const item = menuItems([detail.host], { role, can, sources, silences }).find(
      (i) => i.key === kind
    );
    if (item !== undefined && item.disabled === null) openItem(item, returnFocus);
  };
  const openLogbook: OpenLogbook = useCallback(
    (text, onAdded, returnFocus) => setRequest({ kind: 'logbook', text, onAdded, returnFocus }),
    []
  );
  const close = useCallback(() => setRequest(null), []);
  const send = useNodeAction();
  const probe = () => send('probe', [name], '');

  // The section is the route. The card's heading is the target of the way back to production, and
  // the links row holds the link that takes the focus when the section changes.
  const row = useRef<HTMLDivElement>(null);
  const cardHeading = useRef<HTMLHeadingElement>(null);
  const { hash, search } = useLocation();

  // A link to #back-to-production, to a host out of production: once the card has rendered on the
  // Overview, its heading takes the focus, which brings it into view. The hash counts only on a
  // page loaded on the Overview. On a live site the host may come before its packs: while one has
  // not answered, an unknown state waits. A state that then says not out, or a reader gone to another
  // section, drops the hash for good, so that it does not take the focus later, when the node goes
  // out. A state that came late takes the focus only from where the load left it. Once only: the
  // card going and coming back does not call the focus again.
  const hashAsked = useRef(hash === '#back-to-production' && section === 'overview');
  const hashWaited = useRef(false);
  const waiting =
    production === 'unknown' &&
    (['supervision', 'slurm'] as const).some(
      (pack) => isInstalled(sources[pack]) && reads[`${pack}Summary`].asOf === null
    );
  useEffect(() => {
    if (!hashAsked.current) return;
    if (section === 'overview' && waiting) {
      hashWaited.current = true;
      return;
    }
    hashAsked.current = false;
    if (section !== 'overview' || !out) return;
    const moved = !focusIsLost() && document.activeElement?.matches('h1') !== true;
    if (!hashWaited.current || !moved) focusHeading(cardHeading.current);
  }, [section, waiting, out]);

  // A change of section within the host: the way back to production goes to the card's heading,
  // any other link to its own link in the row. Not on mount: the page's first render is a load.
  const shown = useRef(section);
  useEffect(() => {
    if (shown.current === section) return;
    const from = shown.current;
    shown.current = section;
    // Sent to the Overview from the address of a section the host does not have, its GPUs or its
    // console: as for a section the page does not know, the route focus takes the page's heading.
    if (absent.has(from)) return;
    // A dialog holds the focus: Cosmos leaves the page behind it focusable, so do not take it.
    if (document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') != null) return;
    // The scroll first, so that the link takes the focus without moving the page again.
    const main = document.querySelector<HTMLElement>('main');
    if (main !== null) scrollToTop(main);
    if (section === 'overview' && hash === '#back-to-production' && out) {
      focusHeading(cardHeading.current);
    } else {
      // `Tabs` brings the link of a new section into the row's own view.
      row.current
        ?.querySelector<HTMLElement>('[aria-current="page"]')
        ?.focus({ preventScroll: true });
    }
  }, [section, hash, out, absent]);

  // Before the details of the host, the summary says what fails, and not of how many.
  const probes = detail.supervision?.probes ?? null;
  const failed =
    probes === null ? detail.host.failed.length : probes.filter((p) => p.ok === false).length;
  const journal = lastDay(journalOf(input), now).length;

  // The reason of an action opens with the first thing to handle: the title of its attention row.
  const rows = attentionRows(input);
  // A comma goes on from it.
  const prefill =
    rows.length === 0 ? '' : `${attentionText(rows[0]!, (t) => formatWhen(t, now, timeZone))}, `;

  // The next step, under the links row: the card holds the run's line on the Overview while it
  // shows, one live region per screen.
  const next =
    (out || run.view !== null) && !(section === 'overview' && out) ? (
      <NextLine steps={steps} out={out} view={run.view} onStop={run.stop} />
    ) : null;

  // A section the host does not have, for its GPUs once Prometheus says so: its Overview, as for a
  // section the page does not know, with the range and the hash.
  if (absent.has(section) && (section !== 'gpus' || gpuNow.value !== null)) {
    return <Navigate replace to={{ pathname: sectionPath(name, 'overview'), search, hash }} />;
  }

  // The columns of the Overview go down to the end of the screen; the other sections are as high as
  // they are.
  const filled = section === 'overview';
  return (
    <PageFrame fills={filled} isTight={filled}>
      <HostPageHeader
        input={input}
        verdict={verdict}
        paused={paused}
        onPaused={setPaused}
        onOpen={open}
        onAction={openItem}
        running={going?.kind ?? null}
      />
      {/* The top stays the same on every section: the header, the tiles and the links row. The
          tiles read the page's width (rem is 16 px): one column on a phone, whose tiles are too
          narrow for a label, two from 30 rem, four from 48 rem. */}
      <div className="@container/top">
        <SystemTiles
          input={input}
          running={known}
          className="grid-cols-1 @min-[30rem]/top:grid-cols-2 @min-[48rem]/top:grid-cols-4"
        />
      </div>
      <SectionLinks
        ref={row}
        current={section}
        failed={failed}
        total={probes?.length ?? null}
        running={known?.length ?? null}
        journal={journal}
        gpus={gpus}
        absent={absent}
      />
      {/* 20 px under the links, as under the tabs of the other pages: 24, less 4, and the 20 of the
          Overview as they are. */}
      {next !== null && <div className={filled ? undefined : '-mt-1'}>{next}</div>}
      <div
        data-host-section={section}
        className={`${next === null && !filled ? '-mt-1' : ''} ${filled ? HANDS_ON : ''}`}
      >
        <Outlet
          context={
            {
              section,
              input,
              jobs: running,
              jobsRead: reads.jobs,
              actions,
              paused,
              onPaused: setPaused,
              gpus,
              gpusError: gpuNow.error,
              absent,
              onLogbook: openLogbook,
              todo: out
                ? (isNarrow) => (
                    <TodoCard
                      isNarrow={isNarrow}
                      input={input}
                      steps={steps}
                      intent={verdict.intent}
                      view={run.view}
                      onOpen={open}
                      onProbe={probe}
                      onRun={() => open('run')}
                      onStop={run.stop}
                      headingRef={cardHeading}
                    />
                  )
                : undefined,
            } satisfies HostOutlet
          }
        />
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
    </PageFrame>
  );
}

/**
 * The host page's layout, at `/hosts/<name>` and its sections: one host's header, its four system
 * tiles, the row of section links and the next step, the same on every section, then the section
 * the URL names in the outlet. The run, the dialogs and the pause stay here, so they go on from
 * one section to the next.
 */
export function Host() {
  const { name = '', '*': rest } = useParams();
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const { watchHosts } = useSource();
  useEffect(() => watchHosts([name], 'page'), [watchHosts, name]);
  const detail = useHostDetail(name);
  // An old `?tab=` link, or a section that does not exist, replaces its entry with the right one.
  const target = redirectOf(name, rest, params);
  if (target !== null) return <Navigate replace to={{ ...target, hash }} />;
  if (detail === null) return <UnknownHost name={name} />;
  if (detail.status === 'loading') return <HostCharts key={name} name={name} />;
  // A key per host: the pause, the open dialog, the focus request and the run of one host do not
  // carry to the next. Its run ends with its page, after the step in flight.
  return <HostPage key={name} detail={detail} section={sectionOf(rest) ?? 'overview'} />;
}
