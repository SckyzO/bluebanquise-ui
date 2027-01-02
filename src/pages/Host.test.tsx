import {
  Badge,
  LinkProvider,
  SectionCard,
  toast,
  type BadgeProps,
  type SectionCardProps,
} from '@sckyzo/cosmos-react';
import {
  act as reactAct,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { Fragment, useState, type ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigate, useNavigationType, useRoutes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../data/fixtures/hosts';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { AppLink } from '../app/AppLink';
import { hostRoute } from '../app/hostRoute';
import { RoleContext, roleValue, type Role } from '../app/role';
import { useRouteFocus } from '../app/routeFocus';
import { BatchRunner } from '../components/actions/BatchRunner';
import { formatWhen } from '../app/time';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../config';
import { drainReasonMax } from '../data/validate';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { silence } from '../sim/alerts';
import { addNote } from '../sim/bbui';
import { probePass } from '../sim/supervision';
import { createWorld } from '../sim/world';
import { createJobsOn } from './host/jobsOn';
import { HOST_SECTIONS } from './host/sections';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

// The simulator, with the actions and the claim and logbook writes the page sends spied on.
function spied(source: DataSource = createSimulatorSource()) {
  const acts = {
    ...source.act,
    probe: vi.fn(source.act.probe),
    ack: vi.fn(source.act.ack),
    maintStart: vi.fn(source.act.maintStart),
    maintStop: vi.fn(source.act.maintStop),
    drain: vi.fn(source.act.drain),
    resume: vi.fn(source.act.resume),
  };
  const store = {
    ...source.store,
    claim: vi.fn(source.store.claim),
    release: vi.fn(source.store.release),
    addLogbookEntry: vi.fn(source.store.addLogbookEntry),
    recordAction: vi.fn(source.store.recordAction),
  };
  return { source: { ...source, act: acts, store } as DataSource, acts, store };
}

// A run plays a minute of the simulated cluster, a tick a second, with the page on it.
const RUN_TIMEOUT = 30_000;
const MIN = 60_000;

/** A click, and what the store's answer to it changes. */
const click = (button: HTMLElement) => reactAct(async () => void fireEvent.click(button));

/** Plays the cluster `ms` further, a tick at a time. */
const play = (ms: number) => reactAct(() => void vi.advanceTimersByTime(ms));

/**
 * c211, drained and in maintenance since 2 h, its repair written down by jdoe 20 min ago, after
 * its last pass: three steps are left, Probe now, End maintenance and Resume.
 */
function c211Repaired() {
  const world = createWorld(Date.now());
  world.byName.get('c211')!.sup.last = world.now - 60 * MIN;
  addNote(world, ['c211'], 'DIMM B2 replaced', 'jdoe', world.now - 20 * MIN);
  return spied(createSimulatorSource(world));
}

/** Runs the remaining steps from the card, with the reason the dialog is prefilled with. */
function runSteps(confirm: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirm }));
}

/** Where the router is, and how it got there; buttons to go back and to open another host. */
function Location() {
  const location = useLocation();
  const type = useNavigationType();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="at">{location.pathname + location.search}</output>
      <output data-testid="how">{type}</output>
      <button onClick={() => void navigate(-1)}>Back</button>
      <button onClick={() => void navigate(1)}>Forward</button>
      <button onClick={() => void navigate('/hosts/c018')}>Open c018</button>
      <button onClick={() => void navigate('/hosts/c017#back-to-production')}>Finish c017</button>
    </>
  );
}

const at = () => screen.getByTestId('at').textContent;
const how = () => screen.getByTestId('how').textContent;

/** The app's route focus, inside a `<main>` as the Shell has it. */
function RouteFocus({ children }: { children: ReactNode }) {
  useRouteFocus();
  return <main>{children}</main>;
}

/** The app's routes for the host page, with a list page to come back to. */
function HostRoutes() {
  return useRoutes([{ path: '/hosts', element: <p>Hosts list</p> }, hostRoute]);
}

/** The verdict always amber, whatever the risk. */
const AMBER: Config = {
  ...DEFAULT_CONFIG,
  hosts: { ...DEFAULT_CONFIG.hosts, verdictColor: 'amber' },
};

/** The page at `url`, behind the operator lock as the app routes it, with a role switch. */
function mount(
  url: string,
  {
    source = createSimulatorSource(),
    role = 'operator',
    routeFocus = false,
    config = DEFAULT_CONFIG,
  }: { source?: DataSource; role?: Role; routeFocus?: boolean; config?: Config } = {}
) {
  const Frame = routeFocus ? RouteFocus : Fragment;
  function Harness() {
    const [r, setR] = useState<Role>(role);
    return (
      <RoleContext value={roleValue({ user: 'jdoe', role: r }, source.can, setR)}>
        <button onClick={() => setR('viewer')}>Become viewer</button>
        {/* The Shell's batches, which the actions on nodes go through. */}
        <BatchRunner>
          <MemoryRouter initialEntries={['/hosts', url]} initialIndex={1}>
            <LinkProvider component={AppLink}>
              <Location />
              <Frame>
                <HostRoutes />
              </Frame>
            </LinkProvider>
          </MemoryRouter>
        </BatchRunner>
      </RoleContext>
    );
  }
  render(
    <ConfigContext value={{ config, warning: null }}>
      <DataSourceProvider source={source}>
        <PreferencesContext
          value={{
            preferences: DEFAULT_PREFERENCES,
            setPreference: () => {},
            appearance: DEFAULT_APPEARANCE,
            setAppearance: () => {},
          }}
        >
          <Harness />
        </PreferencesContext>
      </DataSourceProvider>
    </ConfigContext>
  );
}

const sections = () => within(screen.getByRole('navigation', { name: 'Host sections' }));
/** A link of the row of section links. */
const tab = (name: string | RegExp) => sections().getByRole('link', { name });
/** The row's current link. */
const selected = () => sections().getByRole('link', { current: 'page' });
const nextLine = () => within(document.querySelector<HTMLElement>('[data-next-line]')!);
/** The live regions that say the run: one on the screen, in the card or in the next line. */
const runStatus = (message: RegExp) =>
  screen.getAllByRole('status').filter((el) => message.test(el.textContent ?? ''));
const card = () => within(screen.getByRole('region', { name: 'Back to production' }));
const doneLine = () => card().getByText(/^Done:/).parentElement!;
const openActions = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
  return within(screen.getByRole('menu', { name: 'Host actions' }));
};

const TABS = ['Overview', 'Probes', 'Metrics', 'Jobs', 'Journal', 'Logs', 'Console', 'Inventory'];

/** A card's link in the section, not the row's of the same name: on the Overview the row is in the section. */
const cardLink = (name: string | RegExp) =>
  within(document.querySelector<HTMLElement>('[data-host-section]')!)
    .getAllByRole('link', { name })
    .find((el) => el.closest('nav[aria-label="Host sections"]') === null)!;

/** Identity starts folded: the drift row is out of the page until its toggle is used. */
const openIdentity = () =>
  fireEvent.click(
    within(screen.getByRole('region', { name: 'Identity' })).getByRole('button', { name: /Toggle/ })
  );

/** The classes Cosmos draws the header's badge with in `intent`: its whole look, by no color's name. */
function badgeLook(intent: BadgeProps['intent']) {
  const { container, unmount } = render(
    <Badge intent={intent} size="lg">
      Look
    </Badge>
  );
  const look = (container.firstElementChild as HTMLElement).className;
  unmount();
  return look;
}

/** The classes of the band Cosmos draws atop a `SectionCard` of that accent. */
function bandLook(accent: SectionCardProps['accent']) {
  const { container, unmount } = render(<SectionCard title="Look" accent={accent} />);
  const look = container.querySelector('[data-accent-band]')!.className;
  unmount();
  return look;
}

describe('the host page', () => {
  it("tints c330's verdict by hosts.verdictColor: danger by risk, warning under amber", () => {
    // Without this, the checks below could pass on two intents Cosmos draws alike.
    expect(badgeLook('danger')).not.toBe(badgeLook('warning'));
    // Cosmos's Badge draws its intent as classes on the element that holds the text.
    const badge = () => screen.getByText(/^Out of production/).parentElement!;
    mount('/hosts/c330');
    expect(badge()).toHaveClass(badgeLook('danger'), { exact: true });
    cleanup();
    mount('/hosts/c330', { config: AMBER });
    expect(badge()).toHaveClass(badgeLook('warning'), { exact: true });
  });

  it("gives the to-do card the verdict's colour: c330 danger, c017 warning, c330 warning under amber", () => {
    expect(bandLook('danger')).not.toBe(bandLook('warning'));
    const band = () => document.querySelector('#back-to-production [data-accent-band]');
    mount('/hosts/c330');
    expect(band()).toHaveClass(bandLook('danger'), { exact: true });
    cleanup();
    mount('/hosts/c017');
    expect(band()).toHaveClass(bandLook('warning'), { exact: true });
    cleanup();
    mount('/hosts/c330', { config: AMBER });
    expect(band()).toHaveClass(bandLook('warning'), { exact: true });
  });

  it('the row has the sections in order, Probes with "1/10" when a check fails, Jobs with the running jobs, Journal with the lines of 24 h', () => {
    const source = createSimulatorSource();
    mount('/hosts/c017', { source });
    const links = sections().getAllByRole('link');
    expect(links.map((l) => l.textContent?.replace(/\d.*$/, ''))).toEqual(TABS);
    // The count is read out as a sentence, not as "1/10".
    expect(within(tab(/^Probes/)).getByText('1/10')).toBeInTheDocument();
    expect(tab(/^Probes/)).toHaveAccessibleName('Probes: 1 of 10 failed');
    // The simulator is deterministic: c017 has 2 lines in the last 24 h, c001 none.
    expect(tab(/^Journal/)).toHaveAccessibleName('Journal: 2 in 24 h');
    for (const other of ['Overview', 'Metrics', 'Logs', 'Console', 'Inventory']) {
      expect(tab(other)).toHaveAccessibleName(other);
    }
    cleanup();

    // g042 runs jobs: the link counts what the Jobs card and the Jobs page list.
    const running = createJobsOn()(source.getSnapshot().jobs.running, 'g042').length;
    expect(running).toBeGreaterThan(0);
    mount('/hosts/g042', { source });
    expect(within(tab(/^Jobs/)).getByText(String(running))).toBeInTheDocument();
    expect(tab(/^Jobs/)).toHaveAccessibleName(`Jobs: ${running} running`);
    cleanup();

    // Every check passes on c001: Probes has no count.
    mount('/hosts/c001', { source });
    expect(tab('Probes')).toHaveAccessibleName('Probes');
    expect(tab(/^Journal/)).toHaveAccessibleName('Journal');
  });

  it('the Overview has the four system tiles and no "Federated state"', () => {
    mount('/hosts/c017');
    expect(screen.getByRole('region', { name: 'Systems' })).toBeInTheDocument();
    expect(screen.queryByText('Federated state')).toBeNull();
  });

  it('each sub-page renders at its URL, with its link current and its panel', async () => {
    const panels = [
      ['probes', () => screen.getByRole('group', { name: 'Probes' })],
      ['metrics', () => screen.getByRole('heading', { name: 'Metrics' })],
      ['jobs', () => screen.getByRole('region', { name: 'Jobs' })],
      ['journal', () => screen.getByRole('region', { name: 'Actions' })],
      ['logs', () => screen.findByRole('log', { name: 'Logs of c017' })],
      ['console', () => screen.getByLabelText('Console of c017')],
      ['inventory', () => screen.getByRole('region', { name: 'Drift' })],
    ] as const;
    for (const [section, panel] of panels) {
      mount(`/hosts/c017/${section}`);
      expect(selected(), section).toHaveAccessibleName(
        new RegExp(`^${section[0]!.toUpperCase()}${section.slice(1)}`)
      );
      expect(await panel(), section).toBeInTheDocument();
      expect(document.querySelector('[data-host-section]')).toHaveAttribute(
        'data-host-section',
        section
      );
      expect(screen.getByRole('region', { name: 'Systems' }), section).toBeInTheDocument();
      cleanup();
    }
    mount('/hosts/c017');
    expect(selected()).toHaveAccessibleName('Overview');
    expect(screen.getByRole('region', { name: 'Systems' })).toBeInTheDocument();
  });

  it('draws the charts, whatever the section, until the source knows whether it has the host', () => {
    const source: DataSource = {
      ...createSimulatorSource(),
      hostDetail: () => ({ status: 'loading' }),
    };
    mount('/hosts/c017/console', { source });
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Metrics' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Host sections' })).toBeNull();
    expect(screen.queryByText(/No host named/)).toBeNull();
  });

  it('draws each section of a host whose parts are missing, and says of none that it is well', () => {
    const real = createSimulatorSource();
    const source: DataSource = {
      ...real,
      hostDetail: (name) => {
        const detail = wholeDetail(real.hostDetail(name));
        return {
          ...detail,
          supervision: null,
          events: [],
          store: { claim: null, notes: [], logbook: [] },
          reads: { ...detail.reads, store: { asOf: null, failure: null } },
        };
      },
      tailConsole: () => () => {},
    };
    for (const section of ['', ...HOST_SECTIONS.filter((s) => s !== 'overview' && s !== 'gpus')]) {
      mount(`/hosts/c017/${section}`, { source });
      expect(selected(), section).toBeInTheDocument();
      expect(screen.queryByText(/passed|not enabled|no drift check/i), section).toBeNull();
      expect(screen.queryByLabelText('Console of c017'), section).toBeNull();
      cleanup();
    }
  });

  it('an old ?tab= link replaces its entry with the section, keeping the range', () => {
    mount('/hosts/c017?tab=probes&range=6h');
    expect(at()).toBe('/hosts/c017/probes?range=6h');
    expect(how()).toBe('REPLACE');
    expect(selected()).toHaveAccessibleName(/^Probes/);
    // The old address left no entry: one step back is the page before the host's.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(at()).toBe('/hosts');
    cleanup();

    mount('/hosts/c001?tab=events&range=6h');
    expect(at()).toBe('/hosts/c001/journal?range=6h');
    expect(selected()).toHaveAccessibleName(/^Journal/);
    cleanup();

    mount('/hosts/c017?tab=nope');
    expect(at()).toBe('/hosts/c017');
    expect(selected()).toHaveAccessibleName('Overview');
  });

  it('an unknown segment replaces its entry with the Overview, keeping the range', () => {
    for (const rest of ['nope', 'overview', 'logs/x']) {
      mount(`/hosts/c017/${rest}?range=6h`);
      expect(at(), rest).toBe('/hosts/c017?range=6h');
      expect(how(), rest).toBe('REPLACE');
      expect(selected(), rest).toHaveAccessibleName('Overview');
      cleanup();
    }
  });

  it('?tab=overview#back-to-production lands on the Overview and focuses the card', () => {
    mount('/hosts/c017?tab=overview#back-to-production');
    expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
  });

  it('an unknown host has no row of links, on the Overview or on a sub-page', () => {
    mount('/hosts/nope/logs');
    expect(screen.getByText('No host named nope')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Host sections' })).toBeNull();
  });

  it('a link of the row pushes its entry and keeps the range, so Back comes back', () => {
    mount('/hosts/c017?range=6h');
    fireEvent.click(tab(/^Logs/));
    expect(at()).toBe('/hosts/c017/logs?range=6h');
    expect(how()).toBe('PUSH');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(at()).toBe('/hosts/c017?range=6h');
  });

  it('All 10, Metrics, Jobs, Logs, All journal lines and the drift row open their section and focus its link in the row', () => {
    const links = [
      ['All 10', /^Probes/, '/probes'],
      ['Metrics', 'Metrics', '/metrics'],
      ['Jobs', /^Jobs/, '/jobs'],
      // The lines of its card, which are those of 24 h.
      ['Logs', 'Logs', '/logs?range=24h'],
      ['All journal lines', /^Journal/, '/journal'],
    ] as const;
    for (const [name, target, path] of links) {
      mount('/hosts/c017');
      // The card's link, not the row's of the same name.
      fireEvent.click(cardLink(name));
      expect(selected(), name).toHaveAccessibleName(target);
      expect(selected(), name).toHaveFocus();
      expect(at()).toBe(`/hosts/c017${path}`);
      cleanup();
    }

    // A drift the probe pass found on c001, through the world as the pack would see it.
    const world = createWorld(Date.now());
    const c001 = world.byName.get('c001')!;
    c001.faults.drift = 'cpu: expected 2 × AMD EPYC 9654, found 1';
    probePass(world, c001, world.now);
    mount('/hosts/c001', { source: createSimulatorSource(world) });
    openIdentity();
    fireEvent.click(screen.getByRole('link', { name: /^Differs: 1 finding/ }));
    expect(selected()).toHaveAccessibleName('Inventory');
    expect(selected()).toHaveFocus();
    expect(at()).toBe('/hosts/c001/inventory');
    expect(screen.getByRole('region', { name: 'Drift' })).toBeInTheDocument();
  });

  it("a link to a section keeps the range in its href, but for the logs; a ctrl-click is the browser's", () => {
    const world = createWorld(Date.now());
    const c001 = world.byName.get('c001')!;
    c001.faults.drift = 'cpu: expected 2 × AMD EPYC 9654, found 1';
    probePass(world, c001, world.now);
    mount('/hosts/c001?range=6h', { source: createSimulatorSource(world) });
    openIdentity();
    const hrefs = ['All 10', 'Metrics', 'Jobs', 'Logs', 'All journal lines', /^Differs/].map(
      (name) => cardLink(name).getAttribute('href')
    );
    expect(hrefs).toEqual(
      ['probes', 'metrics', 'jobs', 'logs', 'journal', 'inventory'].map(
        // The Logs card has the lines of 24 h, whatever the range of the page.
        (t) => `/hosts/c001/${t}?range=${t === 'logs' ? '24h' : '6h'}`
      )
    );
    // A plain click moves; a click with a modifier is the browser's, as on any link.
    const logs = cardLink('Logs');
    let prevented: boolean | null = null;
    const after = (e: MouseEvent) => {
      prevented = e.defaultPrevented;
      e.preventDefault();
    };
    document.addEventListener('click', after);
    try {
      fireEvent.click(logs, { ctrlKey: true });
      expect(prevented).toBe(false);
      expect(selected()).toHaveAccessibleName('Overview');
      expect(at()).toBe('/hosts/c001?range=6h');
      fireEvent.click(logs);
      expect(at()).toBe('/hosts/c001/logs?range=24h');
    } finally {
      document.removeEventListener('click', after);
    }
  });

  it('on a sub-page the next line comes under the links row, out of the header', () => {
    mount('/hosts/c017/logs');
    const line = document.querySelector<HTMLElement>('[data-next-line]')!;
    const links = screen.getByRole('navigation', { name: 'Host sections' });
    const heading = screen.getByRole('heading', { level: 1, name: 'c017' });
    const section = document.querySelector<HTMLElement>('[data-host-section]')!;
    expect(heading.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section).not.toContainElement(line);
  });

  it('has no Needs attention band: the next line shows on the sections the card is not on', () => {
    mount('/hosts/c017');
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    // On the Overview the card holds the steps, and the next line stays out.
    expect(document.querySelector('[data-next-line]')).toBeNull();
    for (const name of TABS.slice(1)) {
      fireEvent.click(tab(new RegExp(`^${name}`)));
      expect(at()).toBe(`/hosts/c017/${name.toLowerCase()}`);
      expect(nextLine().getByText('Next')).toBeInTheDocument();
      expect(nextLine().getByText('Repair it, then write down what was done')).toBeInTheDocument();
      expect(nextLine().getByText('2 of 6 done')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    }
    // A healthy node has nothing next, on any section.
    cleanup();
    mount('/hosts/c001/logs');
    expect(document.querySelector('[data-next-line]')).toBeNull();
  });

  it("the card's End maintenance… opens the dialog the menu opens", () => {
    // As the other host tests do: io01 enters maintenance.
    const real = createSimulatorSource();
    real.act.maintStart(['io01'], 'RAID rebuild', 'jdoe');
    const { source, acts } = spied(real);
    mount('/hosts/io01', { source });
    fireEvent.click(openActions().getByRole('menuitem', { name: /End maintenance…/ }));
    const fromMenu = screen.getByRole('dialog');
    const name = document.getElementById(fromMenu.getAttribute('aria-labelledby')!)!.textContent;
    fireEvent.click(within(fromMenu).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(card().getByRole('button', { name: 'End maintenance…' }));
    const fromCard = within(screen.getByRole('dialog', { name: name! }));
    fireEvent.change(fromCard.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'RAID rebuilt' },
    });
    fireEvent.click(fromCard.getByRole('button', { name: 'End maintenance on io01' }));
    expect(acts.maintStop).toHaveBeenCalledWith(['io01'], 'RAID rebuilt', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('End maintenance io01', expect.anything());
  });

  it("Resume… from the card asks a reason, prefilled with the first problem's title, as the menu's does", () => {
    const { source, acts } = spied();
    // c098 has the drain alone: its Slurm row is the first, and the only one.
    mount('/hosts/c098', { source });
    fireEvent.click(card().getByRole('button', { name: 'Resume…' }));
    expect(acts.resume).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Resume c098' });
    const reason = within(dialog).getByRole('textbox', { name: /^Reason/ });
    expect(reason).toHaveValue('Slurm: drained by mlefevre, ');
    fireEvent.change(reason, { target: { value: 'Slurm: drained, node repaired' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resume c098' }));
    expect(acts.resume).toHaveBeenCalledWith(['c098'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Resume c098', expect.anything());
  });

  it('Resume… from the Actions menu goes through while a probe not checked holds the steps', () => {
    const { source, acts } = spied();
    // The drain of c098 comes from an error of its first check, that the last pass did not check.
    const hostDetail: DataSource['hostDetail'] = (name) => {
      const detail = wholeDetail(source.hostDetail(name));
      const [first, ...others] = detail.supervision!.probes;
      const error = {
        ...source.getSnapshot().events.find((e) => e.kind === 'Error')!,
        id: 'error-c098',
        host: name,
        ts: detail.host.slurmReasonAt!,
        text: `Failed: ${first!.id}`,
      };
      const probes = [{ ...first!, ok: null, notChecked: true }, ...others];
      const supervision = { ...detail.supervision!, probes };
      return { ...detail, events: [error], supervision };
    };
    mount('/hosts/c098', { source: { ...source, hostDetail } });
    expect(
      card().getByText('SSH reachable stopped this host, and the last pass did not check it.')
    ).toBeInTheDocument();
    expect(card().getByRole('button', { name: 'Resume…' })).toBeDisabled();

    const item = openActions().getByRole('menuitem', { name: /^Resume/ });
    expect(item).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
    const dialog = within(screen.getByRole('dialog', { name: 'Resume c098' }));
    fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'checked by hand' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Resume c098' }));
    expect(acts.resume).toHaveBeenCalledWith(['c098'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Resume c098', expect.anything());
  });

  it.each(['/hosts/c330', '/hosts/c330/logs'])(
    'a failed action on the host offers no "Open c330", at %s: its page is the one open',
    (url) => {
      vi.useFakeTimers();
      try {
        // c330's BMC does not answer: Operation fails it.
        mount(url);
        fireEvent.click(screen.getByRole('button', { name: 'Power' }));
        fireEvent.click(
          within(screen.getByRole('menu', { name: 'Power actions' })).getByRole('menuitem', {
            name: 'Power reset…',
          })
        );
        const dialog = within(screen.getByRole('dialog', { name: 'Power reset c330' }));
        fireEvent.change(dialog.getByRole('textbox', { name: /^Reason/ }), {
          target: { value: 'hung' },
        });
        fireEvent.click(dialog.getByRole('button', { name: 'Power reset c330' }));
        play(5_000);
        expect(screen.getByRole('dialog')).toHaveAccessibleName('Power reset c330: 0 of 1 done');
        expect(dialog.getByRole('button', { name: 'Retry c330' })).toBeInTheDocument();
        expect(dialog.queryByRole('button', { name: 'Open c330' })).toBeNull();
        expect(dialog.getByRole('button', { name: 'Close' })).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("the controls come in the order they are drawn: time range, Pause, Probe now, Power, Actions, then the meta line under them (claim button, Open in), the Alerts tile, the row of section links, then the next line's link", () => {
    mount('/hosts/c017/logs');
    // mlefevre is on c017: the claim button is Reassign…, the first stop of the meta line.
    const claim = screen.getByRole('button', { name: 'Reassign…' });
    const openIn = ['Grafana', 'Loki', 'Prometheus', 'Alertmanager'].map((tool) =>
      screen.getByRole('button', { name: `Open in ${tool}` })
    );
    const controls = [
      screen.getByLabelText('Time range'),
      screen.getByRole('button', { name: 'Pause' }),
      // The header's, first in the page: the card has its own for step 2.
      screen.getAllByRole('button', { name: 'Probe now' })[0]!,
      screen.getByRole('button', { name: 'Power' }),
      screen.getByRole('button', { name: /^Actions/ }),
      // The meta is a line of its own under the controls, read after them.
      claim,
      ...openIn,
      // The Alerts tile links to the host's alerts: the tiles come before the row.
      within(screen.getByRole('region', { name: 'Systems' })).getByRole('link'),
      selected(),
      // The link, or while a run goes its Stop, comes under the row.
      nextLine().getByRole('link', { name: 'Back to production on Overview' }),
    ];
    // The order is the DOM's: no control moves itself with a positive tabindex.
    const tabbable = [
      ...document.querySelectorAll<HTMLElement>('a[href], button, select, input, [tabindex]'),
    ].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled'));
    expect(tabbable.filter((el) => el.tabIndex > 0)).toEqual([]);
    const at = controls.map((el) => tabbable.indexOf(el));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('the Overview starts with the to-do card, then the cards of the left, middle and right columns', () => {
    mount('/hosts/c017');
    const panel = document.querySelector<HTMLElement>('[data-host-section="overview"]')!;
    const regions = within(panel)
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-labelledby'))
      .map((id) => document.getElementById(id!)!.textContent);
    // c017 is out of production: the card opens the section; the tiles are above, on every section.
    expect(regions).toEqual([
      'Back to production',
      'Probes',
      'Jobs',
      'Identity',
      'Metrics',
      'Journal',
      'Logs',
    ]);
  });

  it(
    'a run survives a change of section: its progress and Stop show in the next line on Logs',
    () => {
      vi.useFakeTimers();
      try {
        const { source, acts } = c211Repaired();
        mount('/hosts/c211', { source });
        runSteps('Run 3 steps');
        expect(acts.probe).toHaveBeenCalledWith(['c211'], 'jdoe');

        fireEvent.click(tab('Logs'));
        expect(at()).toBe('/hosts/c211/logs');
        expect(screen.queryByRole('region', { name: 'Back to production' })).toBeNull();
        // One live region on the screen, in the next line.
        const live = runStatus(/^Back to production/);
        expect(live).toHaveLength(1);
        expect(live[0]).toBe(nextLine().getByRole('status'));
        expect(live[0]).toHaveTextContent(/^Back to production: step 3 of 6, Probe now…$/);
        expect(nextLine().getByRole('button', { name: 'Stop' })).toBeInTheDocument();

        // The run goes on with no card on the page.
        play(5_000);
        expect(acts.maintStop).toHaveBeenCalledWith(['c211'], 'DIMM B2 replaced', 'jdoe');
        expect(nextLine().getByRole('status')).toHaveTextContent(
          /^Back to production: step 6 of 6, Resume…$/
        );
        play(35_000);
        expect(nextLine().getByRole('status')).toHaveTextContent(/^c211 is back in production$/);
        expect(screen.getByText('In production')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it(
    'a run ends on Stop, on another host, and on a downgrade, after the step in flight',
    () => {
      vi.useFakeTimers();
      try {
        // Stop, from the next line on the Journal: the probe in flight ends, nothing follows it.
        let { source, acts } = c211Repaired();
        mount('/hosts/c211', { source });
        runSteps('Run 3 steps');
        fireEvent.click(tab(/^Journal/));
        fireEvent.click(nextLine().getByRole('button', { name: 'Stop' }));
        play(5_000);
        expect(nextLine().getByRole('status')).toHaveTextContent(
          /^Stopped by you after Probe now\.$/
        );
        expect(nextLine().queryByRole('button', { name: 'Stop' })).toBeNull();
        expect(acts.maintStop).not.toHaveBeenCalled();
        cleanup();

        // Another host: the page of c211 goes, and its run with it. Its job is not cancelled.
        ({ source, acts } = c211Repaired());
        mount('/hosts/c211', { source });
        runSteps('Run 3 steps');
        fireEvent.click(screen.getByRole('button', { name: 'Open c018' }));
        expect(screen.getByRole('heading', { name: 'c018', level: 1 })).toBeInTheDocument();
        play(60_000);
        expect(screen.queryByText(/^Back to production: step/)).toBeNull();
        expect(acts.probe).toHaveBeenCalledTimes(1);
        expect(acts.maintStop).not.toHaveBeenCalled();
        expect(acts.resume).not.toHaveBeenCalled();
        const probe = source
          .getSnapshot()
          .actions.find((j) => j.action === 'probe' && j.hosts.includes('c211'));
        expect(probe?.state).toBe('success');
        cleanup();

        // A downgrade: the page lock takes the page, and nothing more is sent.
        ({ source, acts } = c211Repaired());
        mount('/hosts/c211', { source });
        runSteps('Run 3 steps');
        fireEvent.click(screen.getByText('Become viewer'));
        expect(screen.getByText('Host pages need the operator level')).toBeInTheDocument();
        play(60_000);
        expect(acts.probe).toHaveBeenCalledTimes(1);
        expect(acts.maintStop).not.toHaveBeenCalled();
        expect(acts.resume).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it('"Back to production on Overview" opens the Overview and focuses the card\'s heading', () => {
    // c017, latched and drained, goes into maintenance too: End maintenance is to do as well.
    const source = createSimulatorSource();
    source.act.maintStart(['c017'], 'disk swap', 'mlefevre');
    mount('/hosts/c017/logs?range=6h', { source });
    const link = nextLine().getByRole('link', { name: 'Back to production on Overview' });
    // A middle-click opens the Overview on the same range, at the card.
    expect(link).toHaveAttribute('href', '/hosts/c017?range=6h#back-to-production');
    fireEvent.click(link);
    expect(selected()).toHaveAccessibleName('Overview');
    expect(at()).toBe('/hosts/c017?range=6h');
    expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
    // The card is on the screen: the next line is not.
    expect(document.querySelector('[data-next-line]')).toBeNull();
  });

  it("#back-to-production on the Overview focuses the card's heading, out of production only", () => {
    mount('/hosts/c017#back-to-production');
    expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Back to production' })).toHaveAttribute(
      'id',
      'back-to-production'
    );
    cleanup();

    // In production there is no card: the hash is ignored, and the focus stays where it was.
    mount('/hosts/c001#back-to-production');
    expect(screen.getByText('In production')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Back to production' })).toBeNull();
    expect(document.body).toHaveFocus();
    cleanup();

    // Another section: the card is not on the page, and the hash waits for none.
    mount('/hosts/c017/logs#back-to-production');
    expect(screen.queryByRole('heading', { name: 'Back to production' })).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('#back-to-production of a host never probed leaves the focus alone when it goes out', () => {
    vi.useFakeTimers();
    try {
      const source = createSimulatorSource();
      mount('/hosts/c301#back-to-production', { source });
      expect(screen.getByText('State unknown')).toBeInTheDocument();
      const field = screen.getAllByRole('textbox')[0]!;
      reactAct(() => field.focus());
      reactAct(() => void source.act.drain(['c301'], 'disk swap', 'jdoe'));
      play(60_000);
      expect(screen.getByRole('region', { name: 'Back to production' })).toBeInTheDocument();
      expect(field).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("#back-to-production reached from another page in the app ends on the card's heading", async () => {
    // The route focus waits one animation frame, then would take the focus to the h1.
    mount('/hosts/c018/logs', { routeFocus: true });
    fireEvent.click(screen.getByRole('button', { name: 'Finish c017' }));
    await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
  });

  describe("the links row's place", () => {
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    for (const path of [
      '/hosts/c017',
      '/hosts/c004',
      '/hosts/c017/probes',
      '/hosts/c017/metrics',
      '/hosts/c017/logs',
    ]) {
      it(`on ${path}: the header, the tiles, the links row, then the section, none of them inside it`, () => {
        mount(path);
        const heading = screen.getByRole('heading', { level: 1 });
        const tiles = screen.getByRole('region', { name: 'Systems' });
        const nav = screen.getByRole('navigation', { name: 'Host sections' });
        const section = document.querySelector<HTMLElement>('[data-host-section]')!;
        expect(follows(heading, tiles)).toBe(true);
        expect(follows(tiles, nav)).toBe(true);
        expect(follows(nav, section)).toBe(true);
        for (const top of [heading, tiles, nav]) expect(section).not.toContainElement(top);
      });
    }

    it('out of production, the to-do card is the first block of the Overview, under the links row', () => {
      mount('/hosts/c017');
      const nav = screen.getByRole('navigation', { name: 'Host sections' });
      const card = screen.getByRole('region', { name: 'Back to production' });
      const overview = document.querySelector<HTMLElement>('[data-host-section="overview"]')!;
      expect(follows(nav, card)).toBe(true);
      expect(within(overview).getAllByRole('region')[0]).toBe(card);
      expect(follows(card, screen.getByRole('region', { name: 'Probes' }))).toBe(true);
    });

    it('Overview from a scrolled sub-page focuses its link in the row, at the top; Back focuses Logs', async () => {
      const frames = async () => {
        await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
        await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
      };
      mount('/hosts/c017/logs', { routeFocus: true });
      let top = 300;
      Object.defineProperty(document.querySelector('main')!, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (v: number) => {
          top = v;
        },
      });
      fireEvent.click(tab('Overview'));
      await frames();
      const link = screen
        .getByRole('navigation', { name: 'Host sections' })
        .querySelector<HTMLElement>('[aria-current="page"]')!;
      expect(link).toHaveTextContent('Overview');
      expect(link).toHaveFocus();
      expect(top).toBe(0);
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      await frames();
      expect(tab('Logs')).toHaveFocus();
      expect(document.querySelector('[data-host-section="logs"]')).not.toContainElement(
        tab('Logs')
      );
    });
  });

  describe('focus and scroll on a section change', () => {
    const frames = async () => {
      await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
      await reactAct(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    };
    /** A scrolled `<main>`: jsdom's `scrollTop` keeps what is written to it. */
    const scrolled = () => {
      let top = 300;
      Object.defineProperty(document.querySelector('main')!, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (v: number) => {
          top = v;
        },
      });
      return () => top;
    };

    it('a card link puts the focus on the row link, and scrolls to the top', async () => {
      mount('/hosts/c017', { routeFocus: true });
      const top = scrolled();
      fireEvent.click(screen.getByRole('link', { name: 'All 10' }));
      await frames();
      expect(tab(/^Probes/)).toHaveFocus();
      expect(top()).toBe(0);
    });

    it('a row link keeps the focus on itself, and scrolls to the top', async () => {
      mount('/hosts/c017', { routeFocus: true });
      const top = scrolled();
      fireEvent.click(tab('Logs'));
      await frames();
      expect(tab('Logs')).toHaveFocus();
      expect(top()).toBe(0);
    });

    it('Back and Forward leave the focus on the row link of the section shown', async () => {
      mount('/hosts/c017', { routeFocus: true });
      fireEvent.click(tab('Logs'));
      await frames();
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      await frames();
      expect(at()).toBe('/hosts/c017');
      expect(tab('Overview')).toHaveFocus();
      fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
      await frames();
      expect(at()).toBe('/hosts/c017/logs');
      expect(tab('Logs')).toHaveFocus();
    });

    it('another host still focuses its h1', async () => {
      mount('/hosts/c017/logs', { routeFocus: true });
      fireEvent.click(screen.getByRole('button', { name: 'Open c018' }));
      await frames();
      expect(screen.getByRole('heading', { name: 'c018', level: 1 })).toHaveFocus();
    });

    it("the Next line's link keeps the card's heading focused", async () => {
      mount('/hosts/c017/logs', { routeFocus: true });
      fireEvent.click(nextLine().getByRole('link', { name: 'Back to production on Overview' }));
      await frames();
      expect(screen.getByRole('heading', { name: 'Back to production' })).toHaveFocus();
    });
  });

  it('a page loaded with #back-to-production in production leaves the focus alone when the node goes out', () => {
    vi.useFakeTimers();
    try {
      const source = createSimulatorSource();
      mount('/hosts/c001#back-to-production', { source });
      expect(screen.getByText('In production')).toBeInTheDocument();
      // The Journal field is where the user is typing when the node goes out.
      const field = screen.getAllByRole('textbox')[0]!;
      reactAct(() => field.focus());
      reactAct(() => void source.act.drain(['c001'], 'disk swap', 'jdoe'));
      reactAct(() => void source.act.maintStart(['c001'], 'disk swap', 'jdoe'));
      play(60_000);
      expect(screen.getByRole('region', { name: 'Back to production' })).toBeInTheDocument();
      expect(field).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the run dialog applies Drain's rule to its reason when Drain is among the steps", () => {
    // c330 still takes jobs: Drain is the run's first step, and takes no leading "-" and 193
    // characters at most.
    const noteFor = (text: string) => {
      mount('/hosts/c330');
      fireEvent.click(card().getByRole('button', { name: 'Add note…' }));
      const note = within(screen.getByRole('dialog'));
      fireEvent.change(note.getByRole('textbox', { name: /Note/ }), { target: { value: text } });
      fireEvent.click(note.getByRole('button', { name: 'Add note' }));
      fireEvent.click(card().getByRole('button', { name: 'Run the remaining steps…' }));
      return within(screen.getByRole('dialog', { name: 'Back to production: c330' }));
    };
    const limit = drainReasonMax('jdoe');
    const dash = noteFor('- swapped the BMC board');
    expect(dash.getByText(`23/${limit}`)).toBeInTheDocument();
    expect(dash.getByRole('textbox', { name: /Reason/ })).toBeInvalid();
    expect(dash.getByRole('button', { name: /^Run \d+ steps$/ })).toBeDisabled();
    cleanup();

    const long = noteFor('Replaced the BMC board. '.repeat(10));
    expect(long.getByRole('textbox', { name: /Reason/ })).toBeInvalid();
    expect(long.getByRole('button', { name: /^Run \d+ steps$/ })).toBeDisabled();
    // At the limit, it goes.
    fireEvent.change(long.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'x'.repeat(limit) },
    });
    expect(long.getByRole('button', { name: /^Run \d+ steps$/ })).toBeEnabled();
    cleanup();

    // Without Drain among the steps (c211 is drained), the run's own limit holds.
    const { source } = c211Repaired();
    mount('/hosts/c211', { source });
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    const reason = within(screen.getByRole('dialog')).getByRole('textbox', { name: /Reason/ });
    fireEvent.change(reason, { target: { value: '- fine here' } });
    expect(reason).toBeValid();
  });

  it('the run dialog takes a note of several lines as a reason of one line', () => {
    mount('/hosts/c330');
    fireEvent.click(card().getByRole('button', { name: 'Add note…' }));
    const note = within(screen.getByRole('dialog'));
    fireEvent.change(note.getByRole('textbox', { name: /Note/ }), {
      target: { value: 'BMC board swapped\n\nfirmware 2.14' },
    });
    fireEvent.click(note.getByRole('button', { name: 'Add note' }));
    fireEvent.click(card().getByRole('button', { name: 'Run the remaining steps…' }));
    const reason = screen.getByRole('textbox', { name: /Reason/ });
    expect(reason).toHaveValue('BMC board swapped firmware 2.14');
    expect(reason).toBeValid();
  });

  it('the run dialog is prefilled from step 1 and says whose record and when', () => {
    const { source, acts } = c211Repaired();
    mount('/hosts/c211', { source });
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    const dialog = screen.getByRole('dialog', { name: 'Back to production: c211' });
    // It names the steps left only: c211 is not latched.
    expect(
      within(dialog).getByText(
        'Runs Probe now, End maintenance and Resume, in this order. It stops at the first step that fails. The reason goes to End maintenance and Resume.'
      )
    ).toBeInTheDocument();
    const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
    expect(reason).toHaveValue('DIMM B2 replaced');
    expect(reason).toHaveAccessibleDescription("From jdoe's note, 20 minutes ago");
    expect(within(dialog).getByText('16/1000')).toBeInTheDocument();
    fireEvent.change(reason, { target: { value: 'DIMM B2 replaced, memtest clean' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run 3 steps' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(acts.probe).toHaveBeenCalledWith(['c211'], 'jdoe');
    cleanup();

    // All four left: each is named, in order.
    const real = createSimulatorSource();
    real.act.maintStart(['c017'], 'disk swap', 'mlefevre');
    real.store.addNote(['c017'], 'Kernel updated', 'jdoe');
    mount('/hosts/c017', { source: real });
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    const four = screen.getByRole('dialog', { name: 'Back to production: c017' });
    expect(
      within(four).getByText(
        'Runs Probe now, Acknowledge error, End maintenance and Resume, in this order. It stops at the first step that fails. The reason goes to Acknowledge error, End maintenance and Resume.'
      )
    ).toBeInTheDocument();
    expect(within(four).getByRole('textbox', { name: /Reason/ })).toHaveValue('Kernel updated');
    expect(within(four).getByRole('button', { name: 'Run 4 steps' })).toBeEnabled();
  });

  it('the Resume dialog and the run dialog read the record by its id, with Drain first', () => {
    const real = createSimulatorSource();
    real.store.addNote(['c017'], 'Kernel updated', 'jdoe');
    mount('/hosts/c017', { source: real });
    // c017 is drained and its note is written: both are in the folded line, Drain first.
    expect(doneLine()).toHaveTextContent(/Drained .* · Written .* by jdoe: Kernel updated/);
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    const dialog = screen.getByRole('dialog', { name: 'Back to production: c017' });
    const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
    expect(reason).toHaveValue('Kernel updated');
    expect(reason).toHaveAccessibleDescription("From jdoe's note, now");
  });

  it(`the run dialog says "From jdoe's logbook entry, … ago"`, () => {
    // c211 as seeded: its repair is in the logbook, written by jdoe 90 minutes ago.
    mount('/hosts/c211');
    expect(doneLine()).toHaveTextContent(/Written .* ago by jdoe: DIMM B2 replaced/);
    fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
    const dialog = screen.getByRole('dialog', { name: 'Back to production: c211' });
    const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
    expect(reason).toHaveValue('DIMM B2 replaced');
    expect(reason).toHaveAccessibleDescription(/^From jdoe's logbook entry, .+ ago$/);
  });

  it(
    'the run dialog always asks a reason',
    () => {
      vi.useFakeTimers();
      try {
        // c098 is drained alone: once its repair is written down, Probe now and Resume are left.
        // No Supervision step takes the reason: it goes to Resume, and the journal keeps it.
        const { source, acts, store } = spied();
        source.store.addNote(['c098'], 'IB cable reseated', 'jdoe');
        mount('/hosts/c098', { source });
        fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
        const dialog = within(screen.getByRole('dialog', { name: 'Back to production: c098' }));
        expect(
          dialog.getByText(
            'Runs Probe now and Resume, in this order. It stops at the first step that fails. The reason goes to Resume.'
          )
        ).toBeInTheDocument();
        const reason = dialog.getByRole('textbox', { name: /Reason/ });
        expect(reason).toHaveValue('IB cable reseated');
        const run = dialog.getByRole('button', { name: 'Run 2 steps' });
        fireEvent.change(reason, { target: { value: '' } });
        expect(run).toBeDisabled();
        fireEvent.change(reason, { target: { value: 'IB cable reseated, link stable' } });
        fireEvent.click(run);
        expect(acts.probe).toHaveBeenCalledWith(['c098'], 'jdoe');
        play(5_000);
        expect(acts.resume).toHaveBeenCalledWith(['c098'], 'jdoe');
        expect(store.recordAction).toHaveBeenCalledWith(
          expect.objectContaining({
            hosts: ['c098'],
            action: 'Resume',
            text: 'IB cable reseated, link stable',
          }),
          'jdoe'
        );
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it(
    'the run dialog closes, and runs nothing, once someone else has done the steps',
    () => {
      vi.useFakeTimers();
      try {
        const { source, acts } = spied();
        source.store.addNote(['c098'], 'IB cable reseated', 'jdoe');
        mount('/hosts/c098', { source });
        fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        // A colleague probes it and resumes it from another page while the dialog is open.
        reactAct(() => {
          source.act.probe(['c098'], 'mlefevre');
          source.act.resume(['c098'], 'mlefevre');
        });
        play(35_000);
        expect(screen.getByText('In production')).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).toBeNull();
        // The card and its Run went with the dialog: the page's heading takes the focus.
        expect(screen.getByRole('heading', { name: 'c098', level: 1 })).toHaveFocus();
        expect(acts.probe).toHaveBeenCalledTimes(1);
        expect(toast.success).not.toHaveBeenCalledWith('c098 is back in production');
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it("Take out of production asks its reason with the drain's limit, then drains and starts maintenance", () => {
    vi.useFakeTimers();
    try {
      const { source, acts } = spied();
      mount('/hosts/c001', { source });
      // A healthy node: no next line yet.
      expect(document.querySelector('[data-next-line]')).toBeNull();
      fireEvent.click(openActions().getByRole('menuitem', { name: /^Take out of production…/ }));
      // The shared dialog: Slurm, then Supervision; the drain's impact, then the maintenance's.
      const dialog = screen.getByRole('dialog', { name: 'Take c001 out of production' });
      expect(within(dialog).getByText('Slurm')).toBeInTheDocument();
      expect(within(dialog).getByText('Supervision')).toBeInTheDocument();
      expect(within(dialog).getByRole('list', { name: 'Impact' })).toHaveTextContent(
        /Then maintenance starts if the drain succeeds: the probe loop skips it\.$/
      );
      const max = drainReasonMax('jdoe');
      expect(within(dialog).getByText(`0/${max}`)).toBeInTheDocument();
      const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
      const takeOut = within(dialog).getByRole('button', { name: 'Take out c001' });
      fireEvent.change(reason, { target: { value: '-disk swap' } });
      expect(takeOut).toBeDisabled();
      fireEvent.change(reason, { target: { value: 'x'.repeat(max + 1) } });
      expect(takeOut).toBeDisabled();
      fireEvent.change(reason, { target: { value: 'disk swap' } });
      fireEvent.click(takeOut);
      expect(acts.drain).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
      // The next line shows for the run alone, and holds its one live region.
      expect(runStatus(/^Taking out/)).toHaveLength(1);
      expect(nextLine().getByRole('status')).toHaveTextContent(
        /^Taking out of production: Drain…$/
      );
      expect(nextLine().getByRole('button', { name: 'Stop' })).toBeInTheDocument();
      // On the Overview too, it comes under the links row, before the cards.
      const line = document.querySelector<HTMLElement>('[data-next-line]')!;
      const after = (a: Element, b: Element) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect(after(screen.getByRole('navigation', { name: 'Host sections' }), line)).toBe(true);
      expect(after(line, document.querySelector('[data-host-section="overview"]')!)).toBe(true);

      // The drain job ends in 160 ms: Start maintenance goes on it, before Slurm shows it.
      play(1_000);
      expect(acts.maintStart).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
      expect(toast.success).toHaveBeenCalledWith('c001 is out of production');
      // Supervision shows the maintenance: the card is there, and holds the run's line.
      expect(card().getByRole('heading', { name: 'Back to production' })).toBeInTheDocument();
      expect(runStatus(/is out of production$/)).toEqual([card().getByRole('status')]);
      expect(document.querySelector('[data-next-line]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the run dialog, sending nothing, when a colleague takes the node back meanwhile', () => {
    vi.useFakeTimers();
    try {
      const { source, acts } = c211Repaired();
      mount('/hosts/c211', { source });
      fireEvent.click(screen.getByRole('button', { name: 'Run the remaining steps…' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      // A colleague resumes the node, then ends the maintenance, without probing: Probe now is
      // left, but the host is back in production.
      reactAct(() => void source.act.resume(['c211'], 'colleague'));
      play(35_000);
      reactAct(() => void source.act.maintStop(['c211'], 'DIMM B2 replaced', 'colleague'));
      play(500);
      expect(screen.getByText('In production')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(acts.probe).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the take-out dialog, sending nothing, when a colleague takes the node out first', () => {
    vi.useFakeTimers();
    try {
      const { source, acts } = spied();
      mount('/hosts/c001', { source });
      fireEvent.click(openActions().getByRole('menuitem', { name: /^Take out of production…/ }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      reactAct(() => {
        source.act.drain(['c001'], 'colleague', 'colleague');
      });
      play(35_000);
      expect(screen.queryByText('In production')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(acts.maintStart).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('Take out of production… stays in the menu, disabled with its reason, while a run goes', () => {
    vi.useFakeTimers();
    try {
      const { source, acts } = spied();
      mount('/hosts/c001', { source });
      fireEvent.click(openActions().getByRole('menuitem', { name: /^Take out of production…/ }));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), {
        target: { value: 'disk swap' },
      });
      fireEvent.click(dialog.getByRole('button', { name: 'Take out c001' }));
      // The drain job runs: Slurm does not show the drain yet, the node still reads in production.
      expect(screen.getByText('In production')).toBeInTheDocument();
      const item = openActions().getByRole('menuitem', { name: /^Take out of production…/ });
      expect(item).toBeDisabled();
      expect(item).toHaveAccessibleDescription('Taking out of production is still running.');
      fireEvent.click(item);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(acts.drain).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it(
    "when a card action resolves its step, the focus goes to the next step's button, else Run, else the heading",
    async () => {
      vi.useFakeTimers();
      try {
        // Probe now passes on c211: End maintenance… is next.
        const { source } = c211Repaired();
        mount('/hosts/c211', { source });
        const probe = card().getByRole('button', { name: 'Probe now' });
        reactAct(() => probe.focus());
        fireEvent.click(probe);
        play(5_000);
        expect(card().queryByRole('button', { name: 'Probe now' })).toBeNull();
        const endMaint = card().getByRole('button', { name: 'End maintenance…' });
        expect(endMaint).toHaveFocus();

        // Its dialog ends the maintenance, and its result is closed once the step is done: Resume
        // is next.
        fireEvent.click(endMaint);
        const dialog = within(screen.getByRole('dialog'));
        fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), {
          target: { value: 'DIMM B2 replaced' },
        });
        fireEvent.click(dialog.getByRole('button', { name: 'End maintenance on c211' }));
        play(1_000);
        fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
        expect(card().getByRole('button', { name: 'Resume…' })).toHaveFocus();
        cleanup();

        // With Supervision silent on c017, the note leaves no step to do and Run disabled: the
        // heading. (Run takes the focus when it is enabled: TodoCard.test.tsx pins it,
        // as no state of the simulator leaves Run enabled with no step button.) The cluster does
        // not tick here: the probe loop would take c017 back at once.
        const world = createWorld(Date.now());
        world.byName.get('c017')!.sup.last = world.now - 2 * 60 * MIN;
        mount('/hosts/c017', { source: createSimulatorSource(world) });
        fireEvent.click(card().getByRole('button', { name: 'Add note…' }));
        const note = within(screen.getByRole('dialog'));
        fireEvent.change(note.getByRole('textbox', { name: /Note/ }), {
          target: { value: 'Kernel updated' },
        });
        await click(note.getByRole('button', { name: 'Add note' }));
        expect(doneLine()).toHaveTextContent(/Written .* by jdoe: Kernel updated/);
        expect(card().getByRole('button', { name: 'Run the remaining steps…' })).toBeDisabled();
        expect(card().getByRole('heading', { name: 'Back to production' })).toHaveFocus();
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it(
    "a dialog step's button that folds after its result was closed hands the focus to the next step's button",
    () => {
      vi.useFakeTimers();
      try {
        // c330 still takes jobs: Drain… is the first step. Its result is closed at once, before
        // Slurm shows the drain, so the focus goes back to Drain…; the row folds at Slurm's next
        // read, with the focus on the button.
        mount('/hosts/c330');
        const drain = card().getByRole('button', { name: 'Drain…' });
        reactAct(() => drain.focus());
        fireEvent.click(drain);
        const dialog = within(screen.getByRole('dialog'));
        fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), {
          target: { value: 'bmc swap' },
        });
        fireEvent.click(dialog.getByRole('button', { name: 'Drain c330' }));
        fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
        expect(card().getByRole('button', { name: 'Drain…' })).toHaveFocus();
        play(60_000);
        expect(card().queryByRole('button', { name: 'Drain…' })).toBeNull();
        expect(card().getByRole('button', { name: 'Add note…' })).toHaveFocus();
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it(
    "the optional Start maintenance… that goes once the maintenance starts hands the focus to the card's next button",
    () => {
      vi.useFakeTimers();
      try {
        mount('/hosts/c017');
        const start = card().getByRole('button', { name: 'Start maintenance…' });
        reactAct(() => start.focus());
        fireEvent.click(start);
        const dialog = within(screen.getByRole('dialog'));
        fireEvent.change(dialog.getByRole('textbox', { name: /Reason/ }), {
          target: { value: 'disk swap' },
        });
        fireEvent.click(dialog.getByRole('button', { name: /^Start maintenance/ }));
        fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
        play(60_000);
        expect(card().queryByRole('button', { name: 'Start maintenance…' })).toBeNull();
        // The card stays, and so does the focus in it.
        const active = document.activeElement as HTMLElement;
        expect(active).not.toBe(document.body);
        expect(active.tagName).not.toBe('H1');
        expect(screen.getByRole('region', { name: 'Back to production' })).toContainElement(active);
      } finally {
        vi.useRealTimers();
      }
    },
    RUN_TIMEOUT
  );

  it('the claim line shows only while the host has something to handle', () => {
    const claimButton = () =>
      screen.queryByRole('button', { name: /^(Assign to me|Unassign|Reassign…)$/ });
    const source = createSimulatorSource();
    // c017 is latched and drained, and mlefevre is on it.
    mount('/hosts/c017', { source });
    expect(screen.getByText(/^Assigned to mlefevre since /)).toBeInTheDocument();
    expect(claimButton()).toHaveAccessibleName('Reassign…');
    cleanup();

    // An alert fires on login3, and nothing else: there is something to be on. svc4's is
    // silenced, and holds a claim all the same.
    mount('/hosts/login3', { source });
    expect(screen.getByText('In production')).toBeInTheDocument();
    expect(claimButton()).toHaveAccessibleName('Assign to me');
    cleanup();
    mount('/hosts/svc4', { source });
    expect(claimButton()).toHaveAccessibleName('Assign to me');
    cleanup();

    // mg1's alert is pending, c001 has none: nothing to be on.
    for (const name of ['mg1', 'c001']) {
      mount(`/hosts/${name}`, { source });
      expect(screen.getByRole('heading', { name, level: 1 })).toBeInTheDocument();
      expect(claimButton(), name).toBeNull();
      cleanup();
    }

    // The store's rule: a firing alert holds the claim, silenced or not. An alert that an
    // inhibition suppresses still fires: c001's BMC alert, under a NodeDown that is silenced.
    const world = createWorld(Date.now());
    const fires = { host: 'c001', since: world.now, state: 'firing', derived: false } as const;
    world.alerts.push(
      { ...fires, name: 'NodeDown', severity: 'critical', summary: 'c001 is not answering' },
      { ...fires, name: 'NodeBMCUnreachable', severity: 'warning', summary: 'BMC of c001' }
    );
    silence(
      world,
      { alertname: 'NodeDown', hosts: ['c001'], endsAt: world.now + 3600e3, comment: 'c' },
      'akim'
    );
    const inhibited = createSimulatorSource(world);
    expect(
      inhibited
        .getSnapshot()
        .alerts.filter((a) => a.host === 'c001')
        .map((a) => a.state)
        .sort()
    ).toEqual(['inhibited', 'silenced']);
    mount('/hosts/c001', { source: inhibited });
    expect(claimButton()).toHaveAccessibleName('Assign to me');
  });

  it('Reassign… asks first, then claims as jdoe', async () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    const { since } = wholeDetail(source.hostDetail('c017')).store.claim!;
    const at = formatWhen(since, source.getSnapshot().now, undefined);
    const takeOver = screen.getByRole('button', { name: 'Reassign…' });

    // Cancel writes nothing, and gives the focus back to Reassign….
    reactAct(() => takeOver.focus());
    fireEvent.click(takeOver);
    const ask = within(screen.getByRole('alertdialog'));
    expect(ask.getByText('Reassign c017 to you?')).toBeInTheDocument();
    expect(
      ask.getByText(`c017 has been assigned to mlefevre since ${at}. Reassign it to you?`)
    ).toBeInTheDocument();
    expect(store.claim).not.toHaveBeenCalled();
    fireEvent.click(ask.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.claim).not.toHaveBeenCalled();
    expect(takeOver).toHaveFocus();

    fireEvent.click(takeOver);
    await click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reassign' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.claim).toHaveBeenCalledWith(['c017'], 'jdoe', true);
    expect(toast.success).toHaveBeenCalledWith('c017 is assigned to you');
    expect(screen.getByText(/^Assigned to you since /)).toBeInTheDocument();
    // The line's one button stays where it was, now "Unassign", and keeps the focus.
    expect(screen.getByRole('button', { name: 'Unassign' })).toHaveFocus();
  });

  it('closes the Reassign… confirmation, writing nothing, when mlefevre is done meanwhile', () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    const takeOver = screen.getByRole('button', { name: 'Reassign…' });
    reactAct(() => takeOver.focus());
    fireEvent.click(takeOver);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    reactAct(() => void source.store.release(['c017'], 'mlefevre'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.claim).not.toHaveBeenCalled();
    // The line is still there, its one button now "Assign to me", and it keeps the focus.
    expect(screen.getByRole('button', { name: 'Assign to me' })).toHaveFocus();
  });

  it('closes the Reassign… confirmation, writing nothing, when someone else takes the claim meanwhile', () => {
    const real = createSimulatorSource();
    const { source, store } = spied(real);
    mount('/hosts/c017', { source });
    const takeOver = screen.getByRole('button', { name: 'Reassign…' });
    reactAct(() => takeOver.focus());
    fireEvent.click(takeOver);
    expect(
      within(screen.getByRole('alertdialog')).getByText(
        /^c017 has been assigned to mlefevre since /
      )
    ).toBeInTheDocument();
    // akim takes it over from another page: the question was about mlefevre.
    reactAct(() => void real.store.claim(['c017'], 'akim', true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(store.claim).not.toHaveBeenCalled();
    expect(wholeDetail(source.hostDetail('c017')).store.claim?.by).toBe('akim');
    expect(screen.getByText(/^Assigned to akim since /)).toBeInTheDocument();
    expect(takeOver).toHaveFocus();
  });

  it('hands the focus to the h1 when the store ends the claim, with nothing left to handle, under Reassign…', () => {
    vi.useFakeTimers();
    try {
      // mlefevre is on c001, which has nothing to handle: the store ends the claim at its next tick.
      const real = createSimulatorSource();
      real.store.claim(['c001'], 'mlefevre', true);
      const { source, store } = spied(real);
      mount('/hosts/c001', { source });
      const takeOver = screen.getByRole('button', { name: 'Reassign…' });
      reactAct(() => takeOver.focus());
      fireEvent.click(takeOver);
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      play(2_000);
      expect(wholeDetail(source.hostDetail('c001')).store.claim).toBeNull();
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(store.claim).not.toHaveBeenCalled();
      // The line went with its button: the page's heading takes the focus, not <body>.
      expect(screen.queryByRole('button', { name: /^(Assign to me|Reassign…)$/ })).toBeNull();
      expect(screen.getByRole('heading', { name: 'c001', level: 1 })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a downgrade with the Reassign… confirmation open closes it and writes nothing', () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    fireEvent.click(screen.getByRole('button', { name: 'Reassign…' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Become viewer'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('Host pages need the operator level')).toBeInTheDocument();
    expect(store.claim).not.toHaveBeenCalled();
    expect(wholeDetail(source.hostDetail('c017')).store.claim?.by).toBe('mlefevre');
  });

  it('the Overview has no Notes and no Timeline card, and Inventory no logbook', () => {
    mount('/hosts/c211');
    expect(screen.getByRole('region', { name: 'Journal' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Notes' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Timeline' })).toBeNull();
    cleanup();
    mount('/hosts/c211/inventory');
    expect(screen.getByRole('region', { name: 'Inventory' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Logbook' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Logbook of c211' })).toBeNull();
  });

  it("step 1's Logbook entry… opens the same dialog, and the entry ticks the step", async () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    fireEvent.click(card().getByRole('button', { name: 'Logbook entry…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add a logbook entry for c017' }));
    fireEvent.change(dialog.getByRole('textbox', { name: /^What was done/ }), {
      target: { value: 'NVMe drive swapped' },
    });
    fireEvent.change(dialog.getByRole('textbox', { name: /^Serial/ }), {
      target: { value: 'NV0017' },
    });
    await click(dialog.getByRole('button', { name: 'Add entry' }));
    expect(store.addLogbookEntry).toHaveBeenCalledWith(
      'c017',
      { text: 'NVMe drive swapped', part: null, serial: 'NV0017', ticket: null },
      'jdoe'
    );
    expect(doneLine()).toHaveTextContent(/by jdoe: NVMe drive swapped/);
    // Step 1's buttons went with it: the focus goes to the next step's.
    expect(card().getByRole('button', { name: 'Probe now' })).toHaveFocus();
  });

  it("the Journal's field hands its text to the logbook dialog, keeps it on Cancel, clears it once written", async () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    const journal = within(screen.getByRole('region', { name: 'Journal' }));
    fireEvent.change(journal.getByRole('combobox', { name: 'Kind of line' }), {
      target: { value: 'logbook' },
    });
    const field = journal.getByRole('textbox', { name: 'What was done' });
    fireEvent.change(field, { target: { value: 'PSU swapped' } });
    fireEvent.click(journal.getByRole('button', { name: 'Add' }));
    const open = () => within(screen.getByRole('dialog', { name: 'Add a logbook entry for c017' }));
    expect(open().getByRole('textbox', { name: /^What was done/ })).toHaveValue('PSU swapped');

    // Cancel keeps the text, and the focus goes back to the field.
    fireEvent.click(open().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field).toHaveValue('PSU swapped');
    expect(field).toHaveFocus();
    expect(store.addLogbookEntry).not.toHaveBeenCalled();

    // Add again, and write it: the field empties and has the focus.
    fireEvent.click(journal.getByRole('button', { name: 'Add' }));
    await click(open().getByRole('button', { name: 'Add entry' }));
    expect(store.addLogbookEntry).toHaveBeenCalledWith(
      'c017',
      { text: 'PSU swapped', part: null, serial: null, ticket: null },
      'jdoe'
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
  });

  it('a downgrade with the logbook dialog open closes it and writes nothing', () => {
    const { source, store } = spied();
    mount('/hosts/c017', { source });
    fireEvent.click(card().getByRole('button', { name: 'Logbook entry…' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add a logbook entry for c017' }));
    fireEvent.change(dialog.getByRole('textbox', { name: /^What was done/ }), {
      target: { value: 'NVMe drive swapped' },
    });
    expect(dialog.getByRole('button', { name: 'Add entry' })).toBeEnabled();

    fireEvent.click(screen.getByText('Become viewer'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Host pages need the operator level')).toBeInTheDocument();
    expect(store.addLogbookEntry).not.toHaveBeenCalled();
    expect(wholeDetail(source.hostDetail('c017')).store.logbook).toEqual([]);
  });

  it('locks the page at once on a downgrade, closing the open dialog and sending nothing', () => {
    const { source, acts } = spied();
    mount('/hosts/c001', { source });
    fireEvent.click(openActions().getByRole('menuitem', { name: 'Drain…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    expect(within(dialog).getByRole('button', { name: 'Drain c001' })).toBeEnabled();

    // The role drops while the dialog is open, its reason typed.
    fireEvent.click(screen.getByText('Become viewer'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Host pages need the operator level')).toBeInTheDocument();
    expect(acts.drain).not.toHaveBeenCalled();
  });

  it('lifts the pause when another host is opened', () => {
    mount('/hosts/c017');
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open c018' }));
    expect(screen.getByRole('heading', { name: 'c018', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('says so for a host the inventory does not have', () => {
    mount('/hosts/zz9');
    expect(screen.getByRole('heading', { level: 1, name: 'zz9' })).toBeInTheDocument();
    expect(screen.getByText('No host named zz9')).toBeInTheDocument();
    expect(screen.getByText('It is not in the inventory.')).toBeInTheDocument();
  });

  it('a dialog stays open when Back leaves the section it was opened on', () => {
    mount('/hosts/c330');
    fireEvent.click(tab('Logs'));
    fireEvent.click(openActions().getByRole('menuitem', { name: /^Drain…/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const field = within(screen.getByRole('dialog')).getByRole('textbox');
    expect(field).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(at()).toBe('/hosts/c330');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // The section effect leaves the focus where the dialog holds it.
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('a section address with a trailing slash shows the section, at the address without it', () => {
    mount('/hosts/c017/logs/?range=6h');
    expect(at()).toBe('/hosts/c017/logs?range=6h');
    expect(tab('Logs')).toHaveAttribute('aria-current', 'page');
  });

  it('a stray tab on a sub-page is not carried by the row: Overview stays on the Overview', () => {
    mount('/hosts/c017/logs?tab=probes&range=6h');
    expect(at()).toBe('/hosts/c017/logs?tab=probes&range=6h');
    expect(tab('Overview')).toHaveAttribute('href', '/hosts/c017?range=6h');
    fireEvent.click(tab('Overview'));
    expect(at()).toBe('/hosts/c017?range=6h');
    expect(tab('Overview')).toHaveAttribute('aria-current', 'page');
  });

  it('the Actions menu lists the same items on a sub-page as on the Overview', () => {
    const names = () =>
      openActions()
        .getAllByRole('menuitem')
        .map((i) => i.textContent);
    mount('/hosts/c017');
    const onOverview = names();
    expect(onOverview.length).toBeGreaterThan(0);
    cleanup();
    mount('/hosts/c017/logs');
    expect(names()).toEqual(onOverview);
  });
});
