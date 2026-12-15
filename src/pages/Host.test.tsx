import { toast } from '@sckyzo/cosmos-react';
import {
  act as reactAct,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { RequireOperator } from '../app/RoleProvider';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { probePass } from '../sim/supervision';
import { createWorld } from '../sim/world';
import { Host } from './Host';
import { createJobsOn } from './host/jobsOn';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

// The simulator, with the actions the page sends spied on.
function spied(source: DataSource = createSimulatorSource()) {
  const acts = {
    ...source.act,
    ack: vi.fn(source.act.ack),
    maintStop: vi.fn(source.act.maintStop),
    drain: vi.fn(source.act.drain),
    resume: vi.fn(source.act.resume),
  };
  return { source: { ...source, act: acts } as DataSource, acts };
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
      <button onClick={() => void navigate('/hosts/c018')}>Open c018</button>
    </>
  );
}

const at = () => screen.getByTestId('at').textContent;
const how = () => screen.getByTestId('how').textContent;

/** The page at `url`, behind the operator lock as the app routes it, with a role switch. */
function mount(
  url: string,
  { source = createSimulatorSource(), role = 'operator' }: { source?: DataSource; role?: Role } = {}
) {
  function Harness() {
    const [r, setR] = useState<Role>(role);
    return (
      <RoleContext value={{ role: r, setRole: setR, canAct: r !== 'viewer' }}>
        <button onClick={() => setR('viewer')}>Become viewer</button>
        <MemoryRouter initialEntries={['/hosts', url]} initialIndex={1}>
          <Location />
          <Routes>
            <Route path="/hosts" element={<p>Hosts list</p>} />
            <Route
              path="/hosts/:name"
              element={
                <RequireOperator what="Host pages">
                  <Host />
                </RequireOperator>
              }
            />
          </Routes>
        </MemoryRouter>
      </RoleContext>
    );
  }
  render(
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
  );
}

const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const selected = () => screen.getByRole('tab', { selected: true });
const band = () => within(screen.getByRole('region', { name: 'Needs attention' }));
const openActions = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
  return within(screen.getByRole('menu', { name: 'Host actions' }));
};

const TABS = ['Overview', 'Probes', 'Metrics', 'Jobs', 'Events', 'Logs', 'Console', 'Inventory'];

describe('the host page', () => {
  it('the tabs come in order, Probes with "1/9" when a check fails and Jobs with the running jobs', () => {
    const source = createSimulatorSource();
    mount('/hosts/c017', { source });
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent?.replace(/\d.*$/, ''))).toEqual(TABS);
    // The count is read out as a sentence, not as "1/9".
    expect(within(tab(/^Probes/)).getByText('1/9')).toBeInTheDocument();
    expect(tab(/^Probes/)).toHaveAccessibleName('Probes: 1 of 9 failed');
    for (const other of ['Overview', 'Metrics', 'Events', 'Logs', 'Console', 'Inventory']) {
      expect(tab(other)).toHaveAccessibleName(other);
    }
    cleanup();

    // g042 runs jobs: the tab counts what the Jobs card and the Jobs tab list.
    const running = createJobsOn()(source.getSnapshot().jobs.running, 'g042').length;
    expect(running).toBeGreaterThan(0);
    mount('/hosts/g042', { source });
    expect(within(tab(/^Jobs/)).getByText(String(running))).toBeInTheDocument();
    expect(tab(/^Jobs/)).toHaveAccessibleName(`Jobs: ${running} running`);
    cleanup();

    // Every check passes on c001: Probes has no count.
    mount('/hosts/c001', { source });
    expect(tab('Probes')).toHaveAccessibleName('Probes');
  });

  it('?tab=probes opens Probes; ?tab=nope opens the Overview', () => {
    mount('/hosts/c017?tab=probes');
    expect(selected()).toHaveAccessibleName(/^Probes/);
    expect(screen.getByRole('group', { name: 'Probes' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'State' })).toBeNull();
    cleanup();

    mount('/hosts/c017?tab=nope');
    expect(selected()).toHaveAccessibleName('Overview');
    expect(screen.getByRole('region', { name: 'State' })).toBeInTheDocument();
  });

  it('a tab change replaces the URL entry and keeps range; the Overview leaves tab out', () => {
    mount('/hosts/c017?range=6h');
    fireEvent.click(tab(/^Probes/));
    expect(at()).toBe('/hosts/c017?range=6h&tab=probes');
    expect(how()).toBe('REPLACE');
    fireEvent.click(tab('Overview'));
    expect(at()).toBe('/hosts/c017?range=6h');
    // No entry was added: one step back is the page before the host's.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(at()).toBe('/hosts');
  });

  it('All 9, Metrics tab, Jobs tab, Logs tab, All events and the drift row open their tab and focus its trigger', () => {
    const links = [
      ['All 9', /^Probes/, '?tab=probes'],
      ['Metrics tab', 'Metrics', '?tab=metrics'],
      ['Jobs tab', /^Jobs/, '?tab=jobs'],
      ['Logs tab', 'Logs', '?tab=logs'],
      ['All events', 'Events', '?tab=events'],
    ] as const;
    for (const [name, target, search] of links) {
      mount('/hosts/c017');
      fireEvent.click(screen.getByRole('link', { name }));
      expect(selected(), name).toHaveAccessibleName(target);
      expect(selected(), name).toHaveFocus();
      expect(at()).toBe(`/hosts/c017${search}`);
      cleanup();
    }

    // A drift the probe pass found on c001, through the world as the pack would see it.
    const world = createWorld(Date.now());
    const c001 = world.byName.get('c001')!;
    c001.faults.drift = 'cpu: expected 2 × AMD EPYC 9654, found 1';
    probePass(world, c001, world.now);
    mount('/hosts/c001', { source: createSimulatorSource(world) });
    fireEvent.click(screen.getByRole('link', { name: /^Differs: 1 finding/ }));
    expect(selected()).toHaveAccessibleName('Inventory');
    expect(selected()).toHaveFocus();
    expect(at()).toBe('/hosts/c001?tab=inventory');
    expect(screen.getByRole('region', { name: 'Drift' })).toBeInTheDocument();
  });

  it('a link to a tab keeps the range in its href, so a middle-click opens that tab on the same range', () => {
    const world = createWorld(Date.now());
    const c001 = world.byName.get('c001')!;
    c001.faults.drift = 'cpu: expected 2 × AMD EPYC 9654, found 1';
    probePass(world, c001, world.now);
    mount('/hosts/c001?range=6h', { source: createSimulatorSource(world) });
    const hrefs = ['All 9', 'Metrics tab', 'Jobs tab', 'Logs tab', 'All events', /^Differs/].map(
      (name) => screen.getByRole('link', { name }).getAttribute('href')
    );
    expect(hrefs).toEqual(
      ['probes', 'metrics', 'jobs', 'logs', 'events', 'inventory'].map(
        (t) => `/hosts/c001?range=6h&tab=${t}`
      )
    );
    // A plain click stays on the page; a click with a modifier is the browser's, as on any link.
    const logs = screen.getByRole('link', { name: 'Logs tab' });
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
      fireEvent.click(logs);
      expect(prevented).toBe(true);
      expect(at()).toBe('/hosts/c001?range=6h&tab=logs');
    } finally {
      document.removeEventListener('click', after);
    }
  });

  it('the band shows on every tab, and its Acknowledge error… opens the dialog the menu opens', () => {
    const { source, acts } = spied();
    mount('/hosts/c017', { source });
    for (const name of TABS) {
      fireEvent.click(tab(new RegExp(`^${name}`)));
      expect(band().getByRole('heading', { name: 'Needs attention' })).toBeInTheDocument();
    }
    // From the menu, then from the band on the Logs tab: the same dialog.
    fireEvent.click(openActions().getByRole('menuitem', { name: /Acknowledge error…/ }));
    const fromMenu = screen.getByRole('dialog');
    const title = fromMenu.getAttribute('aria-labelledby');
    expect(title).not.toBeNull();
    const name = document.getElementById(title!)!.textContent;
    fireEvent.click(within(fromMenu).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(band().getByRole('button', { name: 'Acknowledge error…' }));
    const fromBand = within(screen.getByRole('dialog', { name: name! }));
    fireEvent.change(fromBand.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'fixed' },
    });
    fireEvent.click(fromBand.getByRole('button', { name: 'Acknowledge error' }));
    expect(acts.ack).toHaveBeenCalledWith(['c017'], 'fixed', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Acknowledge error c017', expect.anything());
  });

  it("the band's End maintenance… opens the dialog the menu opens", () => {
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

    fireEvent.click(band().getByRole('button', { name: 'End maintenance…' }));
    const fromBand = within(screen.getByRole('dialog', { name: name! }));
    fireEvent.change(fromBand.getByRole('textbox', { name: /Reason/ }), {
      target: { value: 'RAID rebuilt' },
    });
    fireEvent.click(fromBand.getByRole('button', { name: 'End maintenance' }));
    expect(acts.maintStop).toHaveBeenCalledWith(['io01'], 'RAID rebuilt', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('End maintenance io01', expect.anything());
  });

  it("the band's Resume runs at once, as the menu's does", () => {
    const { source, acts } = spied();
    mount('/hosts/c017', { source });
    fireEvent.click(band().getByRole('button', { name: 'Resume' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(acts.resume).toHaveBeenCalledWith(['c017'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Resume c017', expect.anything());
  });

  it("hands the focus to the next row's action once the band's Resume takes its row away", () => {
    vi.useFakeTimers();
    try {
      mount('/hosts/c017');
      const resume = band().getByRole('button', { name: 'Resume' });
      reactAct(() => resume.focus());
      fireEvent.click(resume);
      // Slurm shows the node back at its next read, at most one refresh later.
      reactAct(() => void vi.advanceTimersByTime(60_000));
      expect(band().queryByRole('button', { name: 'Resume' })).toBeNull();
      // c017's rows were latched, drained, then its alert: the alert's action took the place.
      expect(band().getByRole('button', { name: /^Alertmanager: / })).toHaveFocus();
      cleanup();

      // c098 has the drain alone: with no row left, the band goes and the h1 takes the focus.
      mount('/hosts/c098');
      const only = band().getByRole('button', { name: 'Resume' });
      expect(band().getAllByRole('button')).toEqual([only]);
      reactAct(() => only.focus());
      fireEvent.click(only);
      reactAct(() => void vi.advanceTimersByTime(60_000));
      expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
      expect(screen.getByRole('heading', { name: 'c098', level: 1 })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the controls come in the spec's tab order: breadcrumb, time range, Pause, Probe now, Power, Actions, band actions, tab list", () => {
    mount('/hosts/c017');
    const controls = [
      within(screen.getByRole('navigation', { name: /breadcrumb/i })).getByRole('link', {
        name: 'Hosts',
      }),
      screen.getByLabelText('Time range'),
      screen.getByRole('button', { name: 'Pause' }),
      screen.getByRole('button', { name: 'Probe now' }),
      screen.getByRole('button', { name: 'Power' }),
      screen.getByRole('button', { name: /^Actions/ }),
      ...band().getAllByRole('button'),
      selected(),
    ];
    // The order is the DOM's: no control moves itself with a positive tabindex.
    const tabbable = [
      ...document.querySelectorAll<HTMLElement>('a[href], button, select, input, [tabindex]'),
    ].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled'));
    expect(tabbable.filter((el) => el.tabIndex > 0)).toEqual([]);
    const at = controls.map((el) => tabbable.indexOf(el));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // The band holds Acknowledge error… and Resume on c017.
    expect(
      band()
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(expect.arrayContaining(['Acknowledge error…', 'Resume']));
  });

  it("the Overview puts the left column's cards first, then the right column's", () => {
    mount('/hosts/c017');
    const panel = screen.getByRole('tabpanel');
    const regions = within(panel)
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-labelledby'))
      .map((id) => document.getElementById(id!)!.textContent);
    expect(regions).toEqual([
      'Probes',
      'Metrics',
      'Jobs',
      'Latest logs',
      'State',
      'Identity',
      'Open in',
      'Notes',
      'Timeline',
    ]);
  });

  it('locks the page at once on a downgrade, closing the open dialog and sending nothing', () => {
    const { source, acts } = spied();
    mount('/hosts/c001', { source });
    fireEvent.click(openActions().getByRole('menuitem', { name: 'Drain…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    expect(within(dialog).getByRole('button', { name: 'Drain' })).toBeEnabled();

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
    expect(screen.getByText('No host named zz9')).toBeInTheDocument();
    expect(screen.getByText('It is not in the inventory.')).toBeInTheDocument();
  });
});
