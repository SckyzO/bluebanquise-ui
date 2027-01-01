import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../app/ConfigOverridesProvider';
import { DirectorProvider, useDirector } from '../app/directorContext';
import { Palette } from '../app/Palette';
import { BatchRunner } from '../components/actions/BatchRunner';
import { useGlobalShortcuts } from '../app/shortcuts';
import { DataSourceProvider } from '../data/source';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { useRole, type Role } from '../app/role';
import { RoleProvider } from '../app/RoleProvider';
import { applyOverrides, loadOverrides } from '../app/configOverrides';
import { DEFAULT_CONFIG, useConfig } from '../config';
import { createSimulatorSource } from '../sim';
import { Settings } from './Settings';

// A few icons in the shape of the full set (src/app/linkIcons.test.tsx loads the real one), an
// alias included: bar-chart-3 stands for chart-column.
vi.mock('../app/lucideIcons.a-l', async () => {
  const { AArrowDown, ChartColumn } = await import('lucide-react');
  const at = '/node_modules/lucide-react/dist/esm/icons';
  return {
    default: {
      [`${at}/a-arrow-down.mjs`]: AArrowDown,
      [`${at}/bar-chart-3.mjs`]: ChartColumn,
      [`${at}/chart-column.mjs`]: ChartColumn,
    },
  };
});
vi.mock('../app/lucideIcons.m-z', () => ({ default: {} }));

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  applyAppearance: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn() }),
}));

beforeEach(() => {
  localStorage.clear();
  // The tab list scrolls the picked tab into view, and cmdk its pick; jsdom has no layout.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The download tests stub the object URLs: the last test of the file checks they are back.
const OBJECT_URLS = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

// Spies, not an assignment: vi.restoreAllMocks() puts the real functions back after the test.
function stubObjectUrls() {
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:config');
}

// What the rest of the UI sees of the config, and where the router is, next to the page.
function Probe() {
  const { clusterName, links } = useConfig();
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  return (
    <>
      <p data-testid="navtype">{navigationType}</p>
      <p data-testid="where">{pathname + search}</p>
      <p data-testid="cluster">{clusterName}</p>
      <p data-testid="grafana">{links.grafana}</p>
    </>
  );
}

// The role switch of the user menu, through the real provider and its guard.
function RoleButtons() {
  const { setRole } = useRole();
  return (
    <>
      {(['viewer', 'operator', 'admin'] as const).map((role) => (
        <button key={role} type="button" onClick={() => setRole!(role)}>
          become {role}
        </button>
      ))}
    </>
  );
}

// The ways the tests move: open the page under test, Back, and two links within Settings. And the
// Director's switch of Prometheus.
function Links({ path }: { path: string }) {
  const navigate = useNavigate();
  const director = useDirector();
  return (
    <>
      <button type="button" onClick={() => void navigate(path)}>
        open the page
      </button>
      <button type="button" onClick={() => void navigate(-1)}>
        go back
      </button>
      <button type="button" onClick={() => void navigate('/settings?tab=general#links')}>
        go to #links
      </button>
      <button type="button" onClick={() => void navigate('/settings?tab=general&x=1')}>
        go to x=1
      </button>
      <button type="button" onClick={() => director?.stopPrometheus(true)}>
        stop Prometheus
      </button>
    </>
  );
}

// What the Shell mounts: the palette, which a test opens with its button, inside the batches its
// actions go to, and the global keys.
function Navigation() {
  const [open, setOpen] = useState(false);
  useGlobalShortcuts(() => {});
  return (
    <BatchRunner>
      <button type="button" onClick={() => setOpen(true)}>
        open palette
      </button>
      <Palette open={open} onOpenChange={setOpen} onShowShortcuts={() => {}} />
    </BatchRunner>
  );
}

function Harness({
  path,
  withDirector,
  previous,
}: {
  path: string;
  withDirector: boolean;
  /** A page visited before: Back from the form leads to it. */
  previous?: string;
}) {
  const source = useState(() => createSimulatorSource())[0];
  // `useBlocker`, which the leave guard uses, needs a data router. The page is opened once the
  // role is set: the provider starts as operator, whom Settings sends to Profile.
  const router = useState(() =>
    createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <>
              <RoleButtons />
              <Links path={path} />
              <Navigation />
              <Outlet />
              <Probe />
            </>
          ),
          children: [
            { path: 'settings', element: <Settings /> },
            { path: 'profile', element: <h1>Profile</h1> },
            { path: '*', element: null },
          ],
        },
      ],
      { initialEntries: [previous ?? '/'] }
    )
  )[0];
  const page = <RouterProvider router={router} useTransitions={false} />;
  return (
    <DataSourceProvider source={source}>
      <RoleProvider>
        <PreferencesProvider>
          <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
            {withDirector ? (
              <DirectorProvider director={source.director}>{page}</DirectorProvider>
            ) : (
              page
            )}
          </ConfigOverridesProvider>
        </PreferencesProvider>
      </RoleProvider>
    </DataSourceProvider>
  );
}

const become = (role: Role) =>
  fireEvent.click(screen.getByRole('button', { name: `become ${role}` }));

function show(
  role: Role = 'admin',
  path = '/settings?tab=general',
  withDirector = true,
  previous?: string
) {
  const view = render(<Harness path={path} withDirector={withDirector} previous={previous} />);
  become(role);
  fireEvent.click(screen.getByRole('button', { name: 'open the page' }));
  return view;
}

const field = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });

// A tab is named by its label, then "Unsaved changes" while it holds some.
const tab = (label: string) => screen.getByRole('tab', { name: (name) => name.startsWith(label) });
// The header's indicator, apart from the tabs that also say "Unsaved changes".
const unsaved = () =>
  screen.queryAllByText('Unsaved changes').filter((el) => el.closest('[role="tab"]') === null);
// Save reads Save Changes, then Saved after a save.
const saveButton = () => screen.getByRole('button', { name: /^(Save Changes|Saved)$/ });
const discardButton = () => screen.queryByRole('button', { name: 'Discard' });
const FIX = 'Fix the fields in red to save';
const selected = (label: string) => tab(label).getAttribute('aria-selected') === 'true';
const open = (label: string) => fireEvent.click(tab(label));
const where = () => screen.getByTestId('where').textContent;
const asked = () => screen.queryByRole('alertdialog', { name: 'Discard unsaved changes?' });
const cards = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

const TABS: [key: string, label: string, cards: string[]][] = [
  ['general', 'General', ['Cluster', 'Services', 'Custom links']],
  ['pages', 'Pages', ['Overview', 'Cluster map', 'Slurm', 'Alerts', 'Host page']],
  ['node-map', 'Node map', ['Node map style']],
  ['operations', 'Operations', ['Grouping', 'Age colours']],
  ['data', 'Data & deployment', ['Tile expressions', 'Data sources', 'config.json', 'Reset']],
];

const partitionsTable = () =>
  within(screen.getByRole('radiogroup', { name: 'Partitions layout' })).getByRole('radio', {
    name: 'Table',
  });

describe('the Settings page', () => {
  it('opens on General, and each tab from its ?tab=', () => {
    const first = show('admin', '/settings');
    expect(selected('General')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Cluster' })).toBeInTheDocument();
    first.unmount();
    for (const [key, label, [card]] of TABS) {
      const view = show('admin', `/settings?tab=${key}`);
      expect(selected(label), key).toBe(true);
      expect(screen.getByRole('heading', { level: 2, name: card })).toBeInTheDocument();
      view.unmount();
    }
  });

  it('falls back to General for ?tab=nope', () => {
    show('admin', '/settings?tab=nope');
    expect(selected('General')).toBe(true);
  });

  it('has the title Settings and says what it holds', () => {
    show('admin');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(
      screen.getByText('The site configuration, for everyone who uses this UI')
    ).toBeInTheDocument();
  });

  it("names the link to Loki as the sidebar does, and keeps config.json's key, explore", () => {
    show('admin', '/settings?tab=general');
    expect(field('Loki')).toHaveValue(DEFAULT_CONFIG.links.explore);
    expect(screen.queryByRole('textbox', { name: 'Explore' })).toBeNull();
  });

  it('switching tabs replaces the history entry and keeps the other parameters', () => {
    show('admin', '/settings?alert=a1&range=6h');
    open('Pages');
    expect(where()).toContain('tab=pages');
    expect(where()).toContain('alert=a1');
    expect(where()).toContain('range=6h');
    expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE');
  });

  it('each tab holds its cards, in order', () => {
    show('admin');
    for (const [key, label, names] of TABS) {
      open(label);
      expect(cards(), key).toEqual(names);
    }
  });

  it('shows the demo banner on every tab', () => {
    show('admin');
    for (const [, label] of TABS) {
      open(label);
      expect(screen.getAllByText(/Changes are saved in this browser only/)).toHaveLength(1);
    }
  });

  it.each<Role>(['viewer', 'operator'])(
    'a viewer or an operator who opens /settings lands on /profile (%s)',
    (role) => {
      show(role);
      expect(where()).toBe('/profile');
      expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE');
      expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    }
  );

  it.each<Role>(['viewer', 'operator', 'admin'])(
    '/settings?tab=preferences lands on /profile?tab=preferences, for every role (%s)',
    (role) => {
      show(role, '/settings?tab=preferences');
      expect(where()).toBe('/profile?tab=preferences');
      expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
    }
  );

  it('/settings?tab=configuration#operations opens Operations', () => {
    show('admin', '/settings?tab=configuration#operations');
    expect(where()).toBe('/settings?tab=operations');
    expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE');
    expect(selected('Operations')).toBe(true);
  });

  it('a switch away from admin lands on /profile, at once when clean', () => {
    show('admin');
    become('viewer');
    expect(asked()).toBeNull();
    expect(where()).toBe('/profile');
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  it('with a dirty draft, a switch away from admin asks; Keep editing stays, Discard lands on /profile', () => {
    show('admin');
    type('Cluster name', 'orion');
    become('operator');
    expect(asked()).toBeInTheDocument();
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Keep editing' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=general');
    expect(field('Cluster name')).toHaveValue('orion');
    become('operator');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/profile');
    expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  it('Unsaved changes and Discard show in the header only while the draft differs', () => {
    show('admin');
    const header = screen.getByRole('heading', { level: 1, name: 'Settings' }).parentElement!
      .parentElement!;
    expect(unsaved()).toHaveLength(0);
    expect(discardButton()).not.toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Save Changes' })).toBeInTheDocument();
    type('Cluster name', 'orion');
    expect(unsaved()).toHaveLength(1);
    expect(header).toContainElement(unsaved()[0]);
    expect(header).toContainElement(discardButton());
    // No footer under the form.
    expect(document.querySelector('form')).not.toContainElement(discardButton());
    type('Cluster name', DEFAULT_CONFIG.clusterName);
    expect(unsaved()).toHaveLength(0);
    expect(discardButton()).not.toBeInTheDocument();
  });

  it('an edit changes the draft, and Save applies it', () => {
    show('admin');
    type('Cluster name', 'orion');
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    fireEvent.click(saveButton());
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion');
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      clusterName: 'orion',
    });
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('Save keeps the focus on the field last edited, and announces the save', () => {
    show('admin');
    type('Cluster name', 'orion');
    field('Cluster name').focus();
    const save = saveButton();
    save.focus();
    fireEvent.click(save);
    expect(document.activeElement).toBe(field('Cluster name'));
    expect(toast.success).toHaveBeenCalledWith('Configuration saved');
  });

  it('Save and Discard move the focus to the first card heading of the open tab when no field was edited', () => {
    show('admin', '/settings?tab=pages');
    fireEvent.click(partitionsTable());
    const save = saveButton();
    save.focus();
    fireEvent.click(save);
    const first = screen.getByRole('heading', { name: 'Overview' });
    expect(document.activeElement).toBe(first);
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }));
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(first);
  });

  it('Discard keeps the focus on the field last edited', () => {
    show('admin', '/settings?tab=data');
    type('Loki API', 'http://loki:3100');
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(field('Loki API'));
  });

  it('Enter in a field saves, but not while an input method composes', () => {
    show('admin');
    type('Cluster name', 'orion');
    // `fireEvent` returns false once the default is prevented.
    expect(fireEvent.keyDown(field('Cluster name'), { key: 'Enter', isComposing: true })).toBe(
      true
    );
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(fireEvent.keyDown(field('Cluster name'), { key: 'Enter' })).toBe(false);
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion');
    expect(toast.success).toHaveBeenCalledWith('Configuration saved');
  });

  it('Enter that confirms an input method, as Safari sends it (keyCode 229), does not save', () => {
    show('admin');
    type('Cluster name', 'orion');
    expect(fireEvent.keyDown(field('Cluster name'), { key: 'Enter', keyCode: 229 })).toBe(true);
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
  });

  it.each(['checkbox', 'radio', 'button', 'submit'])(
    'Enter on an input of type %s does not save',
    (kind) => {
      show('admin');
      type('Cluster name', 'orion');
      const input = document.createElement('input');
      input.type = kind;
      field('Cluster name').closest('form')!.append(input);
      expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
      expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
      input.remove();
    }
  );

  it('Enter with a field in error saves nothing and focuses the first field in red', () => {
    show('admin');
    type('Cluster name', 'orion');
    type('Grafana', 'ftp://nope');
    field('Cluster name').focus();
    fireEvent.keyDown(field('Cluster name'), { key: 'Enter' });
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(document.activeElement).toBe(field('Grafana'));
    expect(unsaved()).toHaveLength(0);
    expect(saveButton()).toHaveAccessibleDescription('Fix the fields in red on General to save');
  });

  it('Discard restores the applied values', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(field('Cluster name')).toHaveValue(DEFAULT_CONFIG.clusterName);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('an invalid link shows its error, and Save leaves it unapplied', () => {
    show('admin');
    type('Grafana', 'ftp://nope');
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(screen.getByTestId('grafana')).toHaveTextContent(DEFAULT_CONFIG.links.grafana!);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    // The error state names what the click does next, not "Try again".
    expect(saveButton()).toHaveAccessibleName('Save Changes');
  });

  it('Save is described by the reason, which names the tab once Save opened it', () => {
    show('admin');
    type('Cluster name', 'orion');
    expect(screen.queryByText(FIX)).not.toBeInTheDocument();
    expect(saveButton()).not.toHaveAttribute('aria-describedby');
    expect(saveButton()).not.toHaveAccessibleDescription();
    type('Grafana', 'ftp://nope');
    expect(saveButton()).toHaveAccessibleDescription(FIX);
    fireEvent.click(saveButton());
    expect(saveButton()).toHaveAccessibleDescription('Fix the fields in red on General to save');
    // One reason, where the indicator was.
    expect(document.querySelectorAll('#save-reason')).toHaveLength(1);
    expect(unsaved()).toHaveLength(0);
    // The next edit starts over.
    type('Grafana', 'ftp://still-not');
    expect(saveButton()).toHaveAccessibleDescription(FIX);
    type('Grafana', 'http://g:3000');
    expect(screen.queryByText(FIX)).not.toBeInTheDocument();
    expect(saveButton()).not.toHaveAttribute('aria-describedby');
    expect(unsaved()).toHaveLength(1);
  });

  it('Save from the Data tab with a bad Grafana URL opens General and focuses that field', () => {
    show('admin');
    type('Grafana', 'ftp://nope');
    open('Data & deployment');
    expect(screen.queryByRole('textbox', { name: 'Grafana' })).not.toBeInTheDocument();
    saveButton().focus();
    fireEvent.click(saveButton());
    expect(selected('General')).toBe(true);
    expect(where()).toBe('/settings?tab=general');
    expect(document.activeElement).toBe(field('Grafana'));
    expect(saveButton()).toHaveAccessibleDescription('Fix the fields in red on General to save');
  });

  it('Save reads Saved after a save, and Save Changes after the next edit', () => {
    show('admin');
    expect(saveButton()).toHaveAccessibleName('Save Changes');
    type('Cluster name', 'orion');
    fireEvent.click(saveButton());
    expect(saveButton()).toHaveAccessibleName('Saved');
    type('Cluster name', 'orion2');
    expect(saveButton()).toHaveAccessibleName('Save Changes');
    fireEvent.click(saveButton());
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion2');
    expect(saveButton()).toHaveAccessibleName('Saved');
  });

  it('names the style as the reason Save does not save when only the style is in error', () => {
    // Saved earlier: Mixed and Allocated look the same, and Idle has its own look.
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({
        nodeMapStyle: {
          preset: 'bluebanquise',
          states: {
            slurm: {
              mix: { intent: 'success', fill: 'solid', shape: 'square' },
              idle: { intent: 'orange', fill: 'solid', shape: 'circle' },
            },
          },
        },
      })
    );
    show('admin', '/settings?tab=node-map');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Idle to the preset' }));
    const message = 'Two node map states look the same: change one of them to save.';
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(FIX)).not.toBeInTheDocument();
    expect(saveButton()).toHaveAccessibleDescription(message);
    // Save names the style still: it has no field in red to name a tab by.
    fireEvent.click(saveButton());
    expect(selected('Node map')).toBe(true);
    expect(saveButton()).toHaveAccessibleDescription(message);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Node map style' }));
    open('General');
    type('Grafana', 'ftp://nope');
    expect(screen.getByText('Fix the fields in red to save')).toBeInTheDocument();
  });

  it('Save with a same-look style and a red amber age opens Operations and focuses the age', () => {
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({
        nodeMapStyle: {
          preset: 'bluebanquise',
          states: {
            slurm: {
              mix: { intent: 'success', fill: 'solid', shape: 'square' },
              idle: { intent: 'orange', fill: 'solid', shape: 'circle' },
            },
          },
        },
      })
    );
    show('admin', '/settings?tab=node-map');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Idle to the preset' }));
    open('Operations');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Age turns amber at' }), {
      target: { value: '120' },
    });
    open('General');
    fireEvent.click(saveButton());
    expect(selected('Operations')).toBe(true);
    expect(document.activeElement).toBe(
      screen.getByRole('spinbutton', { name: 'Age turns amber at' })
    );
    expect(saveButton()).toHaveAccessibleDescription('Fix the fields in red on Operations to save');
  });

  it('tells an admin with a personal style that the site style is not on their maps', () => {
    const note =
      'You use your own style (Profile, Node map), so your maps do not show the site style.';
    const first = show('admin', '/settings?tab=node-map');
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    first.unmount();
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ nodeMapStyle: { preset: 'contrast', states: {} } })
    );
    show('admin', '/settings?tab=node-map');
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('trims a URL when it is saved', () => {
    show('admin');
    type('Alertmanager', ' http://am:9093 ');
    open('Data & deployment');
    type('Prometheus API', '  http://p:9090  ');
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      links: { alertmanager: 'http://am:9093' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      prometheus: 'http://p:9090',
    });
  });

  it('refuses a Cards limit above 999 and saves one of 999', () => {
    show('admin', '/settings?tab=pages');
    type('Cards limit', '1000');
    expect(screen.getByText('Enter a whole number from 1 to 999')).toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(localStorage.getItem('bbui.config')).toBeNull();
    type('Cards limit', '999');
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      slurm: { partitionsCardsMax: 999 },
    });
  });

  it('never blocks the form on a deployed value it did not edit', () => {
    // config.json takes any positive integer: the form's own 999 limit applies to what is typed.
    localStorage.setItem('bbui.config', JSON.stringify({ slurm: { partitionsCardsMax: 1000 } }));
    show('admin', '/settings?tab=pages');
    expect(field('Cards limit')).toHaveValue('1000');
    expect(screen.queryByText('Enter a whole number from 1 to 999')).not.toBeInTheDocument();
    open('General');
    type('Cluster name', 'orion');
    open('Pages');
    expect(screen.queryByText('Enter a whole number from 1 to 999')).not.toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      clusterName: 'orion',
      slurm: { partitionsCardsMax: 1000 },
    });
  });

  it('another tab saving updates a clean form, and keeps what is typed in a dirty one', () => {
    show('admin');
    const outside = (key: string, value: unknown) => {
      localStorage.setItem(key, JSON.stringify(value));
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key }));
      });
    };
    outside('bbui.config', { clusterName: 'elsewhere' });
    expect(field('Cluster name')).toHaveValue('elsewhere');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    type('Cluster name', 'orion');
    outside('bbui.config', { clusterName: 'again', links: { grafana: 'http://g:3000' } });
    expect(field('Cluster name')).toHaveValue('orion');
    expect(field('Grafana')).toHaveValue('http://g:3000');
  });

  // The row of a data source: its field, Test and the result of Test.
  const sourceRow = (label: string) =>
    screen.getByRole('textbox', { name: label }).closest<HTMLElement>('[data-source]')!;

  it('announces a source latency in a status that is there before the test runs', () => {
    show('admin', '/settings?tab=data');
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(status).toHaveTextContent(/\d+ ms, simulated/);
  });

  it('puts the Test result under the field, so that the row keeps its width', () => {
    show('admin', '/settings?tab=data');
    const test = screen.getByRole('button', { name: 'Test Prometheus API' });
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    // The field and Test share a line: the result is on a line of its own.
    expect(test.parentElement).not.toContainElement(status);
  });

  it('Test checks the value in the field, saved or not', () => {
    show('admin', '/settings?tab=data');
    const test = screen.getByRole('button', { name: 'Test Prometheus API' });
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    fireEvent.click(test);
    const before = status.textContent;
    type('Prometheus API', 'http://other-host:9090');
    expect(test).toBeEnabled();
    fireEvent.click(test);
    expect(status.textContent).not.toBe(before);
    expect(localStorage.getItem('bbui.sources')).toBeNull();
    type('Prometheus API', 'nope');
    expect(test).toBeDisabled();
  });

  it('Test says that a stopped Prometheus does not answer, and still times the others', () => {
    show('admin', '/settings?tab=data');
    fireEvent.click(screen.getByRole('button', { name: 'stop Prometheus' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test Loki API' }));
    expect(within(sourceRow('Prometheus API')).getByRole('status')).toHaveTextContent(
      /^Prometheus does not answer, simulated$/
    );
    expect(within(sourceRow('Loki API')).getByRole('status')).toHaveTextContent(/ms, simulated/);
  });

  it('clears a Test result once the field is edited', () => {
    show('admin', '/settings?tab=data');
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(status).toHaveTextContent(/ms, simulated/);
    type('Prometheus API', 'http://other-host:9090');
    expect(status).toBeEmptyDOMElement();
    // Another source keeps its own result.
    fireEvent.click(screen.getByRole('button', { name: 'Test Loki API' }));
    type('Prometheus API', 'http://again:9090');
    expect(within(sourceRow('Loki API')).getByRole('status')).toHaveTextContent(/ms, simulated/);
  });

  it('a field is named by its row and described by its description, with no hidden copy', () => {
    show('admin');
    expect(field('Cluster name')).toHaveAccessibleDescription('Shown in the sidebar');
    // Said once: no element is there only to be pointed at.
    expect(field('Cluster name').closest('form')!.querySelectorAll('[hidden]')).toHaveLength(0);
    open('Pages');
    expect(field('Cards limit')).toHaveAccessibleDescription(
      'With Auto, the most partitions shown as cards. More than that, a table.'
    );
  });

  it('Download config.json waits for a save, and says so', () => {
    show('admin', '/settings?tab=data');
    const download = screen.getByRole('button', { name: 'Download config.json' });
    const card = download.closest('section')!;
    expect(card).toHaveTextContent('The file a real deployment reads');
    expect(card).toHaveTextContent('The values saved here, in the shape of the deployed file');
    expect(download).toBeEnabled();
    type('Power', 'sum(my_watts)');
    expect(download).toBeDisabled();
    expect(download).toHaveAccessibleDescription(
      'Save first: the file holds the saved configuration'
    );
    fireEvent.click(saveButton());
    expect(download).toBeEnabled();
    expect(download).not.toHaveAccessibleDescription();
  });

  it('Back to the deployed config says that the unsaved changes go too, and looks like it', () => {
    show('admin', '/settings?tab=data');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    const clean = screen.getByRole('alertdialog', { name: 'Back to the deployed config?' });
    expect(
      within(clean).getByText(/^This clears every change saved in this browser\./)
    ).toBeTruthy();
    expect(clean).not.toHaveTextContent('not saved yet');
    expect(
      within(clean).getAllByRole('button', { name: 'Back to the deployed config' })[0].className
    ).toContain('bg-red-600');
    fireEvent.click(within(clean).getByRole('button', { name: 'Cancel' }));
    type('Power', 'sum(my_watts)');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'This clears every change saved in this browser, and the changes not saved yet. The data sources stay.'
    );
  });

  it('writes a description of two sentences with its periods, and a phrase without', () => {
    const rule = (text: string) => {
      const sentences = text.split(/(?<=\.) /);
      if (sentences.length > 1) expect(text.endsWith('.'), text).toBe(true);
      else expect(text.endsWith('.'), text).toBe(false);
    };
    show('admin');
    const descriptions: string[] = [];
    for (const [, label] of TABS) {
      open(label);
      const sections = screen
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.closest('section')!);
      for (const section of sections) {
        for (const d of [
          section.querySelector('h2')!.parentElement!.nextElementSibling?.textContent,
          ...[...section.querySelectorAll('[id$="-desc"]')].map((p) => p.textContent),
        ]) {
          if (d) descriptions.push(d);
        }
      }
    }
    expect(descriptions.length).toBeGreaterThan(5);
    for (const d of descriptions) rule(d);
  });

  it('gives each card its icon, hidden from assistive technology', () => {
    show('admin');
    for (const [, label] of TABS) {
      open(label);
      for (const h of screen.getAllByRole('heading', { level: 2 })) {
        const card = h.closest('section')!;
        // One hidden icon sits before the title in the card.
        const before = [...card.querySelectorAll('svg[aria-hidden="true"]')].filter(
          (svg) => svg.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        expect(before, h.textContent ?? '').toHaveLength(1);
      }
    }
  });

  it('Back to the deployed config is its own red card, last on Data', () => {
    show('admin', '/settings?tab=data');
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles.at(-1)).toBe('Reset');
    expect(titles.indexOf('Reset')).toBeGreaterThan(titles.indexOf('config.json'));
    const card = screen.getByRole('heading', { name: 'Reset' }).closest('section')!;
    expect(card.querySelector('svg[aria-hidden="true"]')!.parentElement!.className).toContain(
      'red'
    );
    expect(
      within(card).getByRole('button', { name: 'Back to the deployed config' })
    ).toBeInTheDocument();
    const file = screen.getByRole('heading', { name: 'config.json' }).closest('section')!;
    expect(
      within(file).queryByRole('button', { name: 'Back to the deployed config' })
    ).not.toBeInTheDocument();
  });

  it('Back to the deployed config asks first, clears the overrides and keeps the sources', () => {
    show('admin');
    type('Cluster name', 'orion');
    open('Data & deployment');
    type('Loki API', 'http://loki:3100');
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Back to the deployed config?' });
    expect(
      within(dialog).getByText(
        'This clears every change saved in this browser. The data sources stay.'
      )
    ).toBeInTheDocument();
    expect(localStorage.getItem('bbui.config')).not.toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(localStorage.getItem('bbui.config')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Back to the deployed config',
      })
    );
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(field('Loki API')).toHaveValue('http://loki:3100');
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      loki: 'http://loki:3100',
    });
    open('General');
    expect(field('Cluster name')).toHaveValue(DEFAULT_CONFIG.clusterName);
  });

  it('Download config.json produces the saved config', async () => {
    const create = stubObjectUrls();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(saveButton());
    open('Data & deployment');
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    expect(click).toHaveBeenCalledOnce();
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { clusterName: string };
    expect(file.clusterName).toBe('orion');
  });

  it('has no Test button when the data does not come from the simulator', () => {
    show('admin', '/settings?tab=data', false);
    expect(screen.getByRole('heading', { name: 'Data sources' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Test / })).not.toBeInTheDocument();
  });

  it('the data sources card says phase 2 and simulated', () => {
    show('admin', '/settings?tab=data');
    const card = screen.getByRole('heading', { name: 'Data sources' }).closest('section')!;
    expect(within(card).getByText('Phase 2')).toBeInTheDocument();
    expect(within(card).getByText(/Simulated/)).toBeInTheDocument();
    expect(
      within(card).getByText(/stay when you go back to the deployed config/)
    ).toBeInTheDocument();
  });
});

describe('the Tile expressions section', () => {
  const ROWS = [
    ['CPU allocated', 'sum(slurm_cpus_alloc) / sum(slurm_cpus_total)'],
    ['GPU allocated', 'sum(slurm_gpus_alloc) / sum(slurm_gpus_total)'],
    ['Power', 'sum(ipmi_dcmi_power_consumption_watts)'],
    ['Jobs running', 'sum(slurm_jobs_running)'],
    ['Jobs pending', 'sum(slurm_jobs_pending)'],
  ] as const;
  const stored = () => JSON.parse(localStorage.getItem('bbui.config') ?? '{}');
  const DATA = '/settings?tab=data';

  it('lists five rows, each described by its default expression', () => {
    show('admin', DATA);
    const section = screen.getByRole('heading', { name: 'Tile expressions' }).closest('section')!;
    expect(within(section).getAllByRole('textbox')).toHaveLength(5);
    for (const [label, expression] of ROWS) {
      expect(within(section).getByRole('textbox', { name: label })).toHaveValue(expression);
      expect(within(section).getByRole('textbox', { name: label })).toHaveAccessibleDescription(
        `The default is ${expression}`
      );
    }
  });

  it('edits each expression in a monospace textarea of two rows', () => {
    show('admin', DATA);
    for (const [label] of ROWS) {
      const box = field(label);
      expect(box.tagName).toBe('TEXTAREA');
      expect(box).toHaveClass('font-mono');
      expect(box).toHaveAttribute('rows', '2');
    }
    // The name fields stay one line.
    open('General');
    expect(field('Cluster name').tagName).toBe('INPUT');
  });

  it('says that it is for phase 2, and that the demo answers the defaults only', () => {
    show('admin', DATA);
    const section = screen.getByRole('heading', { name: 'Tile expressions' }).closest('section')!;
    expect(within(section).getByText('Phase 2')).toBeInTheDocument();
    expect(
      within(section).getByText(/draws its own data and answers the default expressions only/)
    ).toBeInTheDocument();
  });

  it('a blank row shows an error and blocks Save', () => {
    show('admin', DATA);
    type('GPU allocated', '   ');
    expect(screen.getByText('Enter an expression')).toBeInTheDocument();
    expect(saveButton()).toHaveAccessibleDescription(FIX);
    type('GPU allocated', 'x'.repeat(1001));
    expect(saveButton()).toHaveAccessibleDescription(FIX);
    type('GPU allocated', 'avg(gpu_util)');
    expect(saveButton()).not.toHaveAccessibleDescription();
  });

  it('Enter in an expression is a new line, not a Save', () => {
    show('admin', DATA);
    type('GPU allocated', 'avg(gpu_util)');
    expect(fireEvent.keyDown(field('GPU allocated'), { key: 'Enter' })).toBe(true);
    expect(localStorage.getItem('bbui.config')).toBeNull();
  });

  it('Save stores the override, trimmed, and the others stay unset', () => {
    show('admin', DATA);
    type('Power', '  sum(my_watts{rack="r1"})  ');
    fireEvent.click(saveButton());
    expect(stored()).toEqual({ kpis: { clusterPower: 'sum(my_watts{rack="r1"})' } });
    expect(field('Power')).toHaveValue('sum(my_watts{rack="r1"})');
  });

  it('Back to the deployed config clears it', () => {
    show('admin', DATA);
    type('CPU allocated', 'avg(cpu_busy)');
    fireEvent.click(saveButton());
    expect(stored().kpis.cpuAllocated).toBe('avg(cpu_busy)');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Back to the deployed config',
      })
    );
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(field('CPU allocated')).toHaveValue(ROWS[0][1]);
  });

  it('Download config.json carries the saved expressions', async () => {
    const create = stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin', DATA);
    type('GPU allocated', 'avg(gpu_util)');
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { kpis: Record<string, string> };
    expect(file.kpis.gpuAllocated).toBe('avg(gpu_util)');
  });

  it.each([
    ['a non-string', 7, false],
    ['whitespace only', '   ', false],
    ['1000 characters', 'x'.repeat(1000), true],
    ['1001 characters', 'x'.repeat(1001), false],
  ])('a stored expression of %s, kept: %s', (_name, stored, kept) => {
    localStorage.setItem('bbui.config', JSON.stringify({ kpis: { gpuAllocated: stored } }));
    const expected = kept ? (stored as string) : DEFAULT_CONFIG.kpis.gpuAllocated;
    expect(applyOverrides(DEFAULT_CONFIG, loadOverrides()).kpis.gpuAllocated).toBe(expected);
    show('admin', DATA);
    expect(field('GPU allocated')).toHaveValue(expected);
    expect(screen.queryByText(/^Enter an expression/)).not.toBeInTheDocument();
    expect(discardButton()).not.toBeInTheDocument();
  });
});

describe('the Operations thresholds', () => {
  const GROUP = 'Group the same cause within';
  const AMBER = 'Age turns amber at';
  const RED = 'Age turns red at';
  const OPERATIONS = '/settings?tab=operations';
  const number = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement;
  // What a NumberInput gets as it is typed into, before it is left.
  const typeNumber = (name: string, value: string) =>
    fireEvent.change(number(name), { target: { value } });
  const saved = () =>
    (JSON.parse(localStorage.getItem('bbui.config') ?? '{}') as { operations?: object }).operations;

  it('Grouping then Age colours: five NumberInputs with their unit, range in words and defaults', () => {
    show('admin', OPERATIONS);
    expect(cards()).toEqual(['Grouping', 'Age colours']);
    const rows: [
      label: string,
      card: string,
      unit: string,
      min: string,
      max: string,
      value: string,
      description: string,
    ][] = [
      [GROUP, 'Grouping', 'min', '1', '60', '5', 'From 1 to 60 minutes'],
      [
        'A rack counts as whole past',
        'Grouping',
        '%',
        '50',
        '99',
        '75',
        'From 50 to 99 percent of the rack',
      ],
      [AMBER, 'Age colours', 'min', '1', '1440', '30', 'From 1 to 1440 minutes, below the red age'],
      [RED, 'Age colours', 'min', '2', '2880', '120', 'From 2 to 2880 minutes'],
      ['No update after', 'Age colours', 'min', '10', '2880', '120', 'From 10 to 2880 minutes'],
    ];
    for (const [label, card, unit, min, max, value, description] of rows) {
      const input = number(label);
      expect(input.closest('section')!.querySelector('h2')).toHaveTextContent(card);
      // The whole control, its unit inside, is w-44 wide.
      expect(input.closest('.w-44')).toHaveTextContent(unit);
      expect([input.min, input.max, input.value]).toEqual([min, max, value]);
      expect(input).toHaveAccessibleDescription(description);
    }
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('a value over the range is clamped on blur and saved: 999 in Group the same cause within saves 60', () => {
    show('admin', OPERATIONS);
    typeNumber(GROUP, '999');
    fireEvent.blur(number(GROUP));
    expect(number(GROUP)).toHaveValue(60);
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ stormWindowMin: 60 });
  });

  it('Enter on 0 in Group the same cause within saves 1, and the field shows 1', () => {
    show('admin', OPERATIONS);
    number(GROUP).focus();
    typeNumber(GROUP, '0');
    fireEvent.keyDown(number(GROUP), { key: 'Enter' });
    expect(saved()).toEqual({ stormWindowMin: 1 });
    expect(number(GROUP)).toHaveValue(1);
    expect(document.activeElement).toBe(number(GROUP));
  });

  it('7.5 saves 8', () => {
    show('admin', OPERATIONS);
    number(GROUP).focus();
    typeNumber(GROUP, '7.5');
    fireEvent.keyDown(number(GROUP), { key: 'Enter' });
    expect(saved()).toEqual({ stormWindowMin: 8 });
    expect(number(GROUP)).toHaveValue(8);
  });

  it('a decimal that rounds to the value already there reads that value once the field is left', () => {
    show('admin', OPERATIONS);
    typeNumber(GROUP, '5.4');
    fireEvent.blur(number(GROUP));
    expect(number(GROUP).value).toBe('5');
    // Enter: the field reads 120 again, there is nothing to save, and the focus stays in it.
    number(RED).focus();
    typeNumber(RED, '120.3');
    fireEvent.keyDown(number(RED), { key: 'Enter' });
    expect(number(RED).value).toBe('120');
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(document.activeElement).toBe(number(RED));
  });

  it('12.5 in Group the same cause within reads 13 once the field is left, and the draft holds 13', () => {
    show('admin', OPERATIONS);
    typeNumber(GROUP, '12.5');
    fireEvent.blur(number(GROUP));
    expect(number(GROUP).value).toBe('13');
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ stormWindowMin: 13 });
  });

  it('a number that parses to the value already there reads it plainly once the field is left', () => {
    show('admin', OPERATIONS);
    typeNumber(GROUP, '7.0');
    fireEvent.blur(number(GROUP));
    expect(number(GROUP).value).toBe('7');
    typeNumber(RED, '1e2');
    fireEvent.blur(number(RED));
    expect(number(RED).value).toBe('100');
  });

  it('an emptied field saves what it shows once left: never empty, nor below its range', () => {
    show('admin', OPERATIONS);
    number(GROUP).focus();
    typeNumber(GROUP, '10');
    typeNumber(GROUP, '');
    fireEvent.keyDown(number(GROUP), { key: 'Enter' });
    expect(number(GROUP).value).toBe('10');
    expect(saved()).toEqual({ stormWindowMin: 10 });
    typeNumber(RED, '300');
    typeNumber(RED, '');
    fireEvent.blur(number(RED));
    expect(number(RED).value).toBe('300');
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ stormWindowMin: 10, ageRedMin: 300 });
  });

  it('Enter in a NumberInput saves', () => {
    show('admin', OPERATIONS);
    number(RED).focus();
    typeNumber(RED, '240');
    // `fireEvent` returns false once the default is prevented.
    expect(fireEvent.keyDown(number(RED), { key: 'Enter' })).toBe(false);
    expect(saved()).toEqual({ ageRedMin: 240 });
    expect(toast.success).toHaveBeenCalledWith('Configuration saved');
    expect(document.activeElement).toBe(number(RED));
  });

  // 240.4 guards the commit of NumberInput 0.17 on Enter: `integer` keeps it out of the draft, so
  // only the commit turns it into 240 (on 0.16 it was stored as 240.4). 9999 guards the clamp on
  // Enter: it already passed on 0.16, through the form's blur. Each must write and toast once.
  it.each([
    ['240.4', 240],
    ['9999', 2880],
  ])('Enter on %s in a NumberInput saves %i, once', async (typed, stored) => {
    const write = vi.spyOn(Storage.prototype, 'setItem');
    vi.mocked(toast.success).mockClear();
    show('admin', OPERATIONS);
    number(RED).focus();
    typeNumber(RED, typed);
    fireEvent.keyDown(number(RED), { key: 'Enter' });
    await waitFor(() => expect(saved()).toEqual({ ageRedMin: stored }));
    // Let every render and effect that follow run: a second save would write or toast again.
    await act(async () => {
      await Promise.resolve();
    });
    expect(write.mock.calls.filter(([key]) => key === 'bbui.config')).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(number(RED).value).toBe(String(stored));
  });

  it('the admin edits Operations and saves', () => {
    show('admin', OPERATIONS);
    typeNumber(GROUP, '10');
    typeNumber(RED, '240');
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ stormWindowMin: 10, ageRedMin: 240 });
    expect(number(GROUP)).toHaveValue(10);
  });

  it('says under the amber age that it stays below the red one', () => {
    show('admin', OPERATIONS);
    expect(screen.getByText('From 1 to 1440 minutes, below the red age')).toBeInTheDocument();
    expect(screen.queryByText('From 1 to 1440 minutes')).not.toBeInTheDocument();
    expect(screen.getByText('From 2 to 2880 minutes')).toBeInTheDocument();
  });

  it('Save with the amber age at or above the red one opens Operations and applies nothing', () => {
    show('admin', OPERATIONS);
    typeNumber(AMBER, '120');
    expect(number(AMBER)).toHaveAccessibleDescription('Enter a number below the red age');
    expect(number(AMBER)).toHaveAttribute('aria-invalid', 'true');
    open('General');
    fireEvent.click(saveButton());
    expect(selected('Operations')).toBe(true);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(document.activeElement).toBe(number(AMBER));
    expect(saveButton()).toHaveAccessibleDescription('Fix the fields in red on Operations to save');
    typeNumber(RED, '121');
    expect(saveButton()).not.toHaveAccessibleDescription();
    expect(number(AMBER)).toHaveAccessibleDescription('From 1 to 1440 minutes, below the red age');
  });

  it('Download config.json carries the saved thresholds', async () => {
    const create = stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin', OPERATIONS);
    typeNumber('No update after', '60');
    fireEvent.click(saveButton());
    open('Data & deployment');
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { operations: Record<string, number> };
    expect(file.operations.noUpdateMin).toBe(60);
  });
});

describe('when the Overview turns red', () => {
  const PAGES = '/settings?tab=pages';
  const percent = () => screen.getByRole('spinbutton', { name: 'Overview turns red at' });
  const rack = (name: 'Yes' | 'No') =>
    within(screen.getByRole('radiogroup', { name: 'A whole rack down turns it red' })).getByRole(
      'radio',
      { name }
    );
  const saved = () =>
    (JSON.parse(localStorage.getItem('bbui.config') ?? '{}') as { overview?: object }).overview;

  it('is a section of Pages, with its range and its defaults', () => {
    show('admin', PAGES);
    expect(cards()[0]).toBe('Overview');
    expect(percent()).toHaveValue(5);
    expect(percent()).toHaveAttribute('min', '1');
    expect(percent()).toHaveAttribute('max', '100');
    expect(percent()).toHaveAccessibleDescription('From 1 to 100 percent of the nodes down');
    expect(rack('Yes')).toBeChecked();
  });

  it('saves 1 for Enter on 0', () => {
    show('admin', PAGES);
    percent().focus();
    fireEvent.change(percent(), { target: { value: '0' } });
    fireEvent.keyDown(percent(), { key: 'Enter' });
    expect(saved()).toEqual({ downRedPercent: 1 });
    expect(percent()).toHaveValue(1);
  });

  it('keeps both through a reload, and gives back the deployed ones on Reset', () => {
    const first = show('admin', PAGES);
    fireEvent.change(percent(), { target: { value: '20' } });
    fireEvent.click(rack('No'));
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ downRedPercent: 20, downRedRack: false });
    first.unmount();
    show('admin', PAGES);
    expect(percent()).toHaveValue(20);
    expect(rack('No')).toBeChecked();
    open('Data & deployment');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Back to the deployed config',
      })
    );
    open('Pages');
    expect(percent()).toHaveValue(5);
    expect(rack('Yes')).toBeChecked();
  });
});

describe('how the first row of the Overview starts', () => {
  const PAGES = '/settings?tab=pages';
  const look = () => screen.getByRole('combobox', { name: 'Charts in the tiles' });
  const choice = (group: string, name: string) =>
    within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name });
  const saved = () =>
    (JSON.parse(localStorage.getItem('bbui.config') ?? '{}') as { overview?: object }).overview;

  it("says how the tiles tell their state in the site's style, not in the admin's own", () => {
    const style = (preset: string) => ({ nodeMapStyle: { preset, states: {} } });
    localStorage.setItem('bbui.config', JSON.stringify(style('contrast')));
    localStorage.setItem('bbui.preferences', JSON.stringify({ version: 1, ...style('shapes') }));
    show('admin', PAGES);
    expect(screen.getByText('Red or orange, by their state')).toBeInTheDocument();
  });

  it('is saved, downloaded in config.json, and given back on Reset', async () => {
    const create = stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin', PAGES);
    expect(look()).toHaveValue('bars');
    expect(
      within(look())
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Bars', 'Rings', 'Mixed', 'Bars compact', 'Rings compact']);
    expect(choice('CPU and GPU tile', 'Yes')).toBeChecked();
    expect(choice('Colored tiles', 'All')).toBeChecked();
    expect(choice('Rows in What needs someone', 'Auto')).toBeChecked();

    fireEvent.change(look(), { target: { value: 'rings' } });
    fireEvent.click(choice('CPU and GPU tile', 'No'));
    fireEvent.click(choice('Colored tiles', 'Alerts'));
    fireEvent.click(choice('Rows in What needs someone', '5'));
    fireEvent.click(saveButton());
    const chosen = { tilesLook: 'rings', cpuGpuTile: false, tilesColor: 'alerts', needsRows: 5 };
    expect(saved()).toEqual(chosen);

    open('Data & deployment');
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { overview: object };
    expect(file.overview).toMatchObject(chosen);

    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Back to the deployed config',
      })
    );
    open('Pages');
    expect(look()).toHaveValue('bars');
    expect(choice('Rows in What needs someone', 'Auto')).toBeChecked();
  });
});

describe('the nodes out of production of the Slurm page', () => {
  const view = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Nodes out of production' })).getByRole('radio', {
      name,
    });

  it('starts as Auto, and keeps By reason through a reload', () => {
    const first = show('admin', '/settings?tab=pages');
    expect(view('Auto')).toBeChecked();
    fireEvent.click(view('By reason'));
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config')!)).toEqual({
      slurm: { outOfProduction: 'reason' },
    });
    first.unmount();
    show('admin', '/settings?tab=pages');
    expect(view('By reason')).toBeChecked();
  });
});

describe('what groups the alerts', () => {
  const by = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Group the alerts' })).getByRole('radio', {
      name,
    });

  it('starts by name, and keeps by cause through a reload', () => {
    const first = show('admin', '/settings?tab=pages');
    expect(by('By name')).toBeChecked();
    fireEvent.click(by('By cause'));
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config')!)).toEqual({
      alerts: { groupBy: 'cause' },
    });
    first.unmount();
    show('admin', '/settings?tab=pages');
    expect(by('By cause')).toBeChecked();
  });
});

describe('the nodes of a small cluster on the Slurm page', () => {
  const layout = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Nodes of a small cluster' })).getByRole(
      'radio',
      { name }
    );

  it('starts as Auto, and keeps Tiles through a reload', () => {
    const first = show('admin', '/settings?tab=pages');
    expect(layout('Auto')).toBeChecked();
    fireEvent.click(layout('Tiles'));
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config')!)).toEqual({
      slurm: { nodesLayout: 'tiles' },
    });
    first.unmount();
    show('admin', '/settings?tab=pages');
    expect(layout('Tiles')).toBeChecked();
  });
});

describe('the cluster map', () => {
  const PAGES = '/settings?tab=pages';
  const layout = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Layout' })).getByRole('radio', { name });
  const number = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement;
  const HOSTS = 'A tile per host up to';
  const MARKS = 'A mark per host up to';
  const saved = () =>
    (JSON.parse(localStorage.getItem('bbui.config') ?? '{}') as { maps?: object }).maps;

  it('is a section of Pages, with its layouts, its ranges and its defaults', () => {
    show('admin', PAGES);
    expect(number(HOSTS).closest('section')!.querySelector('h2')).toHaveTextContent('Cluster map');
    expect(
      within(screen.getByRole('radiogroup', { name: 'Layout' }))
        .getAllByRole('radio')
        .map((radio) => radio.textContent)
    ).toEqual(['Auto', 'Hosts', 'Marks', 'Racks', 'Bars', 'Dots']);
    expect(layout('Auto')).toBeChecked();
    for (const [label, min, max, value, description] of [
      [HOSTS, '0', '200', '60', 'From 0 to 200 hosts, 0 for never'],
      [MARKS, '100', '20000', '1000', 'From 100 to 20000 hosts'],
    ] as const) {
      const input = number(label);
      expect([input.min, input.max, input.value]).toEqual([min, max, value]);
      expect(input).toHaveAccessibleDescription(description);
    }
  });

  it('clamps a number out of its range when the field is left', () => {
    show('admin', PAGES);
    for (const [label, typed, kept] of [
      [HOSTS, '201', 200],
      [MARKS, '99', 100],
    ] as const) {
      fireEvent.change(number(label), { target: { value: typed } });
      fireEvent.blur(number(label));
      expect(number(label)).toHaveValue(kept);
    }
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ hostsMax: 200, marksMax: 100 });
  });

  it('keeps the three through a reload, and gives back the deployed ones on Reset', () => {
    const first = show('admin', PAGES);
    fireEvent.click(layout('Bars'));
    fireEvent.change(number(HOSTS), { target: { value: '20' } });
    fireEvent.change(number(MARKS), { target: { value: '500' } });
    fireEvent.click(saveButton());
    expect(saved()).toEqual({ layout: 'bars', hostsMax: 20, marksMax: 500 });
    first.unmount();
    show('admin', PAGES);
    expect(layout('Bars')).toBeChecked();
    expect(number(HOSTS)).toHaveValue(20);
    expect(number(MARKS)).toHaveValue(500);
    open('Data & deployment');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Back to the deployed config',
      })
    );
    open('Pages');
    expect(layout('Auto')).toBeChecked();
    expect(number(HOSTS)).toHaveValue(60);
    expect(number(MARKS)).toHaveValue(1000);
  });
});

describe('leaving Settings with unsaved changes', () => {
  const palette = (query: string, option: RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: 'open palette' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: query } });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  it('through the palette asks first, and Keep editing keeps the draft', () => {
    show('admin');
    type('Cluster name', 'orion');
    palette('alerts', /Alerts/);
    const dialog = asked()!;
    expect(dialog).toBeInTheDocument();
    expect(where()).toBe('/settings?tab=general');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=general');
    expect(field('Cluster name')).toHaveValue('orion');
    // The palette, where the focus was, is gone: it falls back to the tab, not to the page.
    expect(document.activeElement).toBe(tab('General'));
    palette('alerts', /Alerts/);
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(where()).toBe('/alerts');
  });

  it('through g a asks first, and Discard leaves', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.keyDown(document.body, { key: 'g' });
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(asked()).toBeInTheDocument();
    expect(where()).toBe('/settings?tab=general');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(where()).toBe('/alerts');
  });

  it('switching tabs while dirty asks nothing, keeps the draft and dots the tab', () => {
    show('admin');
    type('Cluster name', 'orion');
    open('Pages');
    expect(asked()).toBeNull();
    expect(selected('Pages')).toBe(true);
    // The dot: the tab with the change says so in its name, the others do not.
    expect(tab('General')).toHaveAccessibleName(/^General\s*Unsaved changes$/);
    expect(tab('Pages')).toHaveAccessibleName('Pages');
    expect(tab('Operations')).toHaveAccessibleName('Operations');
    fireEvent.click(partitionsTable());
    expect(tab('Pages')).toHaveAccessibleName(/^Pages\s*Unsaved changes$/);
    open('General');
    expect(field('Cluster name')).toHaveValue('orion');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(tab('General')).toHaveAccessibleName('General');
    expect(tab('Pages')).toHaveAccessibleName('Pages');
  });

  it('a clean form leaves without a question', () => {
    show('admin');
    palette('alerts', /Alerts/);
    expect(asked()).toBeNull();
    expect(where()).toBe('/alerts');
  });

  it('a hash on the same page is not a leave, when it is the router that goes there', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'go to #links' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=general');
    expect(field('Cluster name')).toHaveValue('orion');
  });

  it('another parameter on the same page is not a leave', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'go to x=1' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=general&x=1');
    expect(field('Cluster name')).toHaveValue('orion');
  });

  it('Back asks first, and Keep editing stays', async () => {
    show('admin', '/settings?tab=general', true, '/alerts');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'go back' }));
    expect(asked()).toBeInTheDocument();
    expect(where()).toBe('/settings?tab=general');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Keep editing' }));
    expect(field('Cluster name')).toHaveValue('orion');
    fireEvent.click(screen.getByRole('button', { name: 'go back' }));
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    // The router puts the history back first, then goes on: it takes a tick.
    await waitFor(() => expect(where()).toBe('/alerts'));
    expect(screen.getByTestId('navtype')).toHaveTextContent('POP');
  });

  it('the question looks like the risk it is: Discard is a danger button', () => {
    show('admin');
    type('Cluster name', 'orion');
    palette('alerts', /Alerts/);
    const confirm = within(asked()!).getByRole('button', { name: 'Discard' });
    expect(confirm.className).toContain('bg-red-600');
  });

  it('a reload or a closed tab asks through the browser', () => {
    show('admin');
    const quiet = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
    type('Cluster name', 'orion');
    const asking = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(asking);
    expect(asking.defaultPrevented).toBe(true);
  });
});

describe('the Host page setting', () => {
  it('shows its three options and its help text to an admin', () => {
    show('admin', '/settings?tab=pages');
    expect(screen.getByRole('heading', { name: 'Host page' })).toBeInTheDocument();
    const group = screen.getByRole('radiogroup', { name: 'Verdict colour out of production' });
    for (const name of ['By risk', 'Always amber', 'Worst system']) {
      expect(within(group).getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(within(group).getByRole('radio', { name: 'By risk' })).toBeChecked();
    const help =
      'By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise';
    expect(screen.getByText(help)).toBeInTheDocument();
    expect(group).toHaveAccessibleDescription(help);
  });

  it('stores the choice on Save', () => {
    show('admin', '/settings?tab=pages');
    fireEvent.click(screen.getByRole('radio', { name: 'Worst system' }));
    fireEvent.click(saveButton());
    expect(loadOverrides().hosts).toEqual({ verdictColor: 'worst' });
  });
});

describe('the Custom links card', () => {
  const add = () => screen.getByRole('button', { name: 'Add a link' });

  it('the empty state says the sidebar shows the services only', () => {
    show('admin');
    expect(
      screen.getByText('No custom link. The sidebar shows the services only.')
    ).toBeInTheDocument();
  });

  it('adds up to 20 rows, then Add a link is disabled', () => {
    show('admin');
    for (let i = 0; i < 20; i++) fireEvent.click(add());
    expect(screen.getAllByRole('textbox', { name: /^Name, / })).toHaveLength(20);
    expect(add()).toBeDisabled();
  });

  it("a row's errors show under its fields, and Save opens General", () => {
    show('admin', '/settings?tab=general');
    fireEvent.click(add());
    expect(screen.getByText('Enter a name')).toBeInTheDocument();
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    open('Pages');
    fireEvent.click(saveButton());
    expect(selected('General')).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('config-customLinks-0-name'));
    expect(localStorage.getItem('bbui.config')).toBeNull();
  });

  it('a custom-links edit puts the dirty dot on General only', () => {
    show('admin', '/settings?tab=pages');
    open('General');
    expect(tab('General')).toHaveAccessibleName('General');
    fireEvent.click(add());
    expect(tab('General')).toHaveAccessibleName(/^General\s*Unsaved changes$/);
    expect(tab('Pages')).toHaveAccessibleName('Pages');
  });

  it('a named row with a URL saves, operators only included', () => {
    show('admin');
    fireEvent.click(add());
    fireEvent.change(screen.getByRole('textbox', { name: 'Name, Link 1' }), {
      target: { value: 'Wiki' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'URL, Wiki' }), {
      target: { value: 'https://wiki.example.org' },
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Operators only, Wiki' }));
    fireEvent.click(saveButton());
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? 'null')).toEqual({
      customLinks: [
        { name: 'Wiki', url: 'https://wiki.example.org', icon: 'link', operatorsOnly: true },
      ],
    });
  });

  it('each row has an icon button named Icon, {row}, and a pick changes the draft', () => {
    show('admin');
    fireEvent.click(add());
    fireEvent.click(add());
    // A new row starts on Link; the trigger is named by the row, then the icon.
    expect(screen.getByRole('button', { name: 'Icon, Link 1 link' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name, Link 2' }), {
      target: { value: 'Wiki' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'URL, Wiki' }), {
      target: { value: 'https://wiki.example.org' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name, Link 1' }), {
      target: { value: 'Tickets' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'URL, Tickets' }), {
      target: { value: 'https://tickets.example.org' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Icon, Wiki link' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Icon, Wiki' })).getByRole('button', {
        name: 'book-open',
      })
    );
    expect(screen.getByRole('button', { name: 'Icon, Wiki book-open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Icon, Tickets link' })).toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(loadOverrides().customLinks).toEqual([
      { name: 'Tickets', url: 'https://tickets.example.org', icon: 'link', operatorsOnly: false },
      { name: 'Wiki', url: 'https://wiki.example.org', icon: 'book-open', operatorsOnly: false },
    ]);
  });

  it('a row stored with an alias shows the icon of its lucide name, picked in the grid', async () => {
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({
        customLinks: [{ name: 'Charts', url: 'https://charts.example.org', icon: 'bar-chart-3' }],
      })
    );
    show('admin');
    const trigger = await screen.findByRole('button', { name: 'Icon, Charts chart-column' });
    expect(trigger.querySelector('svg')?.getAttribute('class')).toContain('lucide-chart-column');
    fireEvent.click(trigger);
    const grid = within(screen.getByRole('dialog', { name: 'Icon, Charts' }));
    expect(grid.getByRole('button', { name: 'chart-column' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Shown under its lucide name, the alias stays in the draft until another icon is picked.
    expect(tab('General')).toHaveAccessibleName('General');
    // Save writes only the fields that changed: an edit to the row itself puts the links in
    // the save, so what is stored is the draft's row, icon included.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Icon, Charts' })).toBeNull());
    fireEvent.change(screen.getByRole('textbox', { name: 'URL, Charts' }), {
      target: { value: 'https://charts2.example.org' },
    });
    fireEvent.click(saveButton());
    expect(loadOverrides().customLinks).toEqual([
      {
        name: 'Charts',
        url: 'https://charts2.example.org',
        icon: 'bar-chart-3',
        operatorsOnly: false,
      },
    ]);
    // Once saved, the row still reads the alias as its lucide name, and nothing is unsaved.
    expect(screen.getByRole('button', { name: 'Icon, Charts chart-column' })).toBeInTheDocument();
    expect(tab('General')).toHaveAccessibleName('General');
  });

  it('picking an icon on a saved row marks the draft unsaved', () => {
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({ customLinks: [{ name: 'Wiki', url: 'https://wiki.example.org' }] })
    );
    show('admin');
    expect(tab('General')).toHaveAccessibleName('General');
    expect(unsaved()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Icon, Wiki link' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Icon, Wiki' })).getByRole('button', {
        name: 'book-open',
      })
    );
    expect(tab('General')).toHaveAccessibleName(/^General\s*Unsaved changes$/);
    expect(unsaved()).not.toHaveLength(0);
  });

  it('a name can hold a space while it is typed, and is saved trimmed', () => {
    show('admin');
    fireEvent.click(add());
    const name = () => screen.getByRole('textbox', { name: /^Name, / });
    fireEvent.change(name(), { target: { value: 'My ' } });
    expect(name()).toHaveValue('My ');
    fireEvent.change(name(), { target: { value: 'My W' } });
    expect(name()).toHaveValue('My W');
    fireEvent.change(name(), { target: { value: ' My Wiki ' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^URL, / }), {
      target: { value: 'https://w.example' },
    });
    fireEvent.click(saveButton());
    expect(loadOverrides().customLinks).toEqual([
      { name: 'My Wiki', url: 'https://w.example', icon: 'link', operatorsOnly: false },
    ]);
  });

  it('Save and Discard keep the focus on the link field last edited', () => {
    show('admin');
    fireEvent.click(add());
    const url = () => screen.getByRole('textbox', { name: /^URL, / });
    fireEvent.change(screen.getByRole('textbox', { name: /^Name, / }), {
      target: { value: 'Wiki' },
    });
    fireEvent.change(url(), { target: { value: 'https://w.example' } });
    const save = saveButton();
    save.focus();
    fireEvent.click(save);
    expect(document.activeElement).toBe(url());
    fireEvent.change(url(), { target: { value: 'https://w2.example' } });
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(url());
  });

  it('Discard of an added row, the field last edited, puts the focus on the first card heading', () => {
    show('admin');
    fireEvent.click(add());
    fireEvent.change(screen.getByRole('textbox', { name: /^Name, / }), {
      target: { value: 'Wiki' },
    });
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(screen.queryByRole('textbox', { name: /^Name, / })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Cluster' }));
  });
});

// Last in the file, so after every download test: a stub that outlived its test would stay on
// URL for every later test of the file.
describe('after the download tests', () => {
  it('leaves URL.createObjectURL and URL.revokeObjectURL as they were', () => {
    expect(URL.createObjectURL).toBe(OBJECT_URLS.create);
    expect(URL.revokeObjectURL).toBe(OBJECT_URLS.revoke);
  });
});
