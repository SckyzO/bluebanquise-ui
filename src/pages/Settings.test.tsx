import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
  useLocation,
  useNavigationType,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../app/ConfigOverridesProvider';
import { DirectorProvider } from '../app/directorContext';
import { Palette } from '../app/Palette';
import { BatchRunner } from '../components/actions/BatchRunner';
import { useGlobalShortcuts } from '../app/shortcuts';
import { DataSourceProvider } from '../data/source';
import { CustomizerContext } from '../app/customizerContext';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { usePreferences } from '../app/preferencesContext';
import { RoleContext, type Role } from '../app/role';
import { applyOverrides, loadOverrides } from '../app/configOverrides';
import { DEFAULT_CONFIG, useConfig } from '../config';
import { playAlertSound, soundState, unlockSound } from '../app/notify/sound';
import { createSimulatorSource } from '../sim';
import { Settings } from './Settings';

// The real sound, as spies: the page's calls are asserted, and a test picks the state it needs.
vi.mock('../app/notify/sound', async (importOriginal) => {
  const real = await importOriginal<typeof import('../app/notify/sound')>();
  return {
    ...real,
    soundState: vi.fn(),
    unlockSound: vi.fn(),
    playAlertSound: vi.fn(),
  };
});

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  applyAppearance: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn() }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(soundState).mockReset().mockReturnValue('running');
  vi.mocked(unlockSound).mockReset().mockResolvedValue();
  vi.mocked(playAlertSound).mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// What the rest of the UI sees of the config and of the preferences, next to the page.
function Probe() {
  const { clusterName, links } = useConfig();
  const { preferences, appearance } = usePreferences();
  const { pathname, search } = useLocation();
  const navigationType = useNavigationType();
  return (
    <>
      <p data-testid="navtype">{navigationType}</p>
      <p data-testid="where">{pathname + search}</p>
      <p data-testid="saved">{JSON.stringify(preferences.savedFilters.map((f) => f.name))}</p>
      <p data-testid="notif">{JSON.stringify(preferences.notifications)}</p>
      <p data-testid="cluster">{clusterName}</p>
      <p data-testid="grafana">{links.grafana}</p>
      <p data-testid="charts">{JSON.stringify(preferences.charts)}</p>
      <p data-testid="keyboard">{JSON.stringify(preferences.keyboard)}</p>
      <p data-testid="times">{preferences.times}</p>
      <p data-testid="accent">{appearance.accent}</p>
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
  initial,
  path,
  withDirector,
  previous,
}: {
  initial: Role;
  path: string;
  withDirector: boolean;
  /** A page visited before: Back from the form leads to it. */
  previous?: string;
}) {
  const [role, setRole] = useState<Role>(initial);
  const source = useState(() => createSimulatorSource())[0];
  // `useBlocker`, which the leave guard uses, needs a data router.
  const router = useState(() =>
    createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <>
              <button type="button" onClick={() => setRole('viewer')}>
                become viewer
              </button>
              <button type="button" onClick={() => void router.navigate(-1)}>
                go back
              </button>
              <button
                type="button"
                onClick={() => void router.navigate('/settings?tab=configuration#links')}
              >
                go to #links
              </button>
              <button
                type="button"
                onClick={() => void router.navigate('/settings?tab=configuration&x=1')}
              >
                go to x=1
              </button>
              <button type="button" onClick={() => setRole('operator')}>
                become operator
              </button>
              <button type="button" onClick={() => setRole('admin')}>
                become admin
              </button>
              <Navigation />
              <Outlet />
              <Probe />
            </>
          ),
          children: [
            { path: 'settings', element: <Settings /> },
            { path: '*', element: null },
          ],
        },
      ],
      previous === undefined
        ? { initialEntries: [path] }
        : { initialEntries: [previous, path], initialIndex: 1 }
    )
  )[0];
  const page = <RouterProvider router={router} useTransitions={false} />;
  return (
    <RoleContext value={{ role, setRole, canAct: role !== 'viewer' }}>
      <CustomizerContext value={{ openCustomizer }}>
        <PreferencesProvider>
          <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
            <DataSourceProvider source={source}>
              {withDirector ? (
                <DirectorProvider director={source.director}>{page}</DirectorProvider>
              ) : (
                page
              )}
            </DataSourceProvider>
          </ConfigOverridesProvider>
        </PreferencesProvider>
      </CustomizerContext>
    </RoleContext>
  );
}

function show(
  role: Role = 'admin',
  path = '/settings?tab=configuration',
  withDirector = true,
  previous?: string
) {
  return render(
    <Harness initial={role} path={path} withDirector={withDirector} previous={previous} />
  );
}

const field = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });

const openCustomizer = vi.fn();

const LOCK = 'Only an admin can change the configuration';
const selected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

describe('the Settings page', () => {
  it('opens on Preferences, and on Configuration with ?tab=configuration', () => {
    const first = show('admin', '/settings');
    expect(selected('Preferences')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Time' })).toBeInTheDocument();
    first.unmount();
    show('admin', '/settings?tab=configuration');
    expect(selected('Configuration')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Cluster' })).toBeInTheDocument();
  });

  it('falls back to Preferences for ?tab=nope', () => {
    show('admin', '/settings?tab=nope');
    expect(selected('Preferences')).toBe(true);
  });

  it('switching tabs replaces the history entry and keeps the other parameters', () => {
    // The tab list scrolls the picked tab into view; jsdom has no such method.
    Element.prototype.scrollIntoView = vi.fn();
    show('admin', '/settings?alert=a1&range=6h');
    fireEvent.click(screen.getByRole('tab', { name: 'Configuration' }));
    const where = screen.getByTestId('where').textContent ?? '';
    expect(where).toContain('tab=configuration');
    expect(where).toContain('alert=a1');
    expect(where).toContain('range=6h');
    expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE');
  });

  it('the Preferences tab lists Time, Notifications, Keyboard, Saved filters, Node map style, Appearance, in that order', () => {
    show('admin', '/settings');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Time',
      'Notifications',
      'Keyboard',
      'Saved filters',
      'Node map style',
      'Appearance',
    ]);
  });

  it('Time holds the times and the default chart range', () => {
    show('admin', '/settings');
    const card = screen.getByRole('heading', { name: 'Time' }).closest('section')!;
    expect(within(card).getByRole('radio', { name: 'UTC' })).toBeInTheDocument();
    expect(within(card).getByRole('combobox', { name: /Default chart range/ })).toBeInTheDocument();
  });

  it('Open Customize opens the Customize drawer', () => {
    openCustomizer.mockClear();
    show('admin', '/settings');
    expect(
      screen.getByText('Theme, colors, font, density and layout are in Customize, in the top bar')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Customize' }));
    expect(openCustomizer).toHaveBeenCalledOnce();
  });

  it('the section list lists the sections, and a button jumps to its section', () => {
    vi.stubGlobal('scrollBy', vi.fn());
    show('admin', '/settings');
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const names = within(nav)
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(names).toEqual([
      'Time',
      'Notifications',
      'Keyboard',
      'Saved filters',
      'Node map style',
      'Appearance',
    ]);
    fireEvent.click(within(nav).getByRole('button', { name: 'Keyboard' }));
    expect(window.scrollBy).toHaveBeenCalledOnce();
    // The jump moves the focus to the section, for a keyboard or a screen reader.
    expect(document.activeElement).toBe(document.getElementById('keyboard'));
  });

  it('the section list marks the section being read', () => {
    // jsdom has no layout: the page is laid out here, each section 100 px under the one before,
    // and the list at the top.
    const order = [
      'time',
      'notifications',
      'keyboard',
      'saved-filters',
      'node-map-style',
      'appearance',
    ];
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const top = order.includes(this.id) ? (order.indexOf(this.id) - scrolled) * 100 : 0;
        return {
          top,
          bottom: top,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: top,
          toJSON() {},
        };
      });
    let scrolled = 0;
    try {
      show('admin', '/settings');
      const reading = () =>
        within(screen.getByRole('navigation', { name: 'Sections' }))
          .getAllByRole('button')
          .filter((button) => button.getAttribute('aria-current') === 'location')
          .map((button) => button.textContent);
      expect(reading()).toEqual(['Time']);
      scrolled = 2;
      fireEvent.scroll(window);
      expect(reading()).toEqual(['Keyboard']);
    } finally {
      rect.mockRestore();
    }
  });

  it('there is no appearance control on the Settings page', () => {
    show('admin', '/settings');
    expect(screen.queryByRole('radio', { name: /Teal/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /theme|accent|density|motion/i })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /font|text size|density/i })).toBeNull();
  });

  it('Times switches the zone', () => {
    show('admin', '/settings');
    expect(screen.getByTestId('times')).toHaveTextContent('local');
    fireEvent.click(screen.getByRole('radio', { name: 'UTC' }));
    expect(screen.getByTestId('times')).toHaveTextContent('utc');
    fireEvent.click(screen.getByRole('radio', { name: 'Local' }));
    expect(screen.getByTestId('times')).toHaveTextContent('local');
  });

  it('Charts sets the default range', () => {
    show('admin', '/settings');
    expect(screen.getByTestId('charts')).toHaveTextContent('{"defaultRange":"30m"}');
    fireEvent.change(screen.getByRole('combobox', { name: /Default chart range/ }), {
      target: { value: '6h' },
    });
    expect(screen.getByTestId('charts')).toHaveTextContent('{"defaultRange":"6h"}');
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}')).toMatchObject({
      charts: { defaultRange: '6h' },
    });
  });

  it('Keyboard switches the single-key shortcuts, and Show all opens the list', () => {
    show('admin', '/settings');
    expect(screen.getByTestId('keyboard')).toHaveTextContent('{"single":true}');
    const toggle = screen.getByRole('switch', { name: /^Single-key shortcuts/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(screen.getByTestId('keyboard')).toHaveTextContent('{"single":false}');
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}')).toMatchObject({
      keyboard: { single: false },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it.each<Role>(['viewer', 'operator'])('a %s sees the admin lock on Configuration', (role) => {
    show(role);
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(
      screen.getByText(/^Switch to the admin role in the user menu to change the cluster name/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('switching from admin to viewer on Configuration shows the lock', () => {
    show('admin');
    expect(screen.queryByText(LOCK)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'become viewer' }));
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('a viewer sees the lock and no form', () => {
    show('viewer');
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download config.json' })).not.toBeInTheDocument();
  });

  it('shows the demo banner to an admin', () => {
    show('admin');
    expect(screen.getByText(/Changes are saved in this browser only/)).toBeInTheDocument();
  });

  it('the sections are rows in the frame of Preferences, with their own list', () => {
    show('admin');
    const names = [
      'Cluster',
      'Slurm',
      'Host page',
      'Node map style',
      'Operations',
      'Links',
      'Tile expressions',
      'Data sources',
      'config.json',
    ];
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual(names);
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    ).toEqual(names);
  });

  it('the footer shows only while the draft differs', () => {
    show('admin');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    type('Cluster name', 'orion');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    type('Cluster name', DEFAULT_CONFIG.clusterName);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('an edit changes the draft, and Save applies it', () => {
    show('admin');
    type('Cluster name', 'orion');
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    fireEvent.click(save);
    expect(document.activeElement).toBe(field('Cluster name'));
    expect(toast.success).toHaveBeenCalledWith('Configuration saved');
  });

  it('Save and Discard move the focus to the first section when no field was edited', () => {
    show('admin');
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }));
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    fireEvent.click(save);
    const first = screen.getByRole('heading', { name: 'Cluster' });
    expect(document.activeElement).toBe(first);
    fireEvent.click(screen.getByRole('radio', { name: 'Cards' }));
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(first);
  });

  it('Discard keeps the focus on the field last edited', () => {
    show('admin');
    type('Loki API', 'http://loki:3100');
    const discard = screen.getByRole('button', { name: 'Discard' });
    discard.focus();
    fireEvent.click(discard);
    expect(document.activeElement).toBe(field('Loki API'));
  });

  it('Enter in a field saves, as the form is a form', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.submit(field('Cluster name').closest('form')!);
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion');
    expect(toast.success).toHaveBeenCalledWith('Configuration saved');
  });

  it('Enter does nothing while a field is in error', () => {
    show('admin');
    type('Grafana', 'ftp://nope');
    fireEvent.submit(field('Grafana').closest('form')!);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });

  it('Discard restores the applied values', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(field('Cluster name')).toHaveValue(DEFAULT_CONFIG.clusterName);
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('an invalid link shows its error, disables Save, and is not applied', () => {
    show('admin');
    type('Grafana', 'ftp://nope');
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByTestId('grafana')).toHaveTextContent(DEFAULT_CONFIG.links.grafana);
  });

  it('Save is described by the reason it is disabled', () => {
    show('admin');
    type('Cluster name', 'orion');
    expect(screen.queryByText('Fix the fields in red to save')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-describedby');
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAccessibleDescription();
    type('Grafana', 'ftp://nope');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(
      'Fix the fields in red to save'
    );
    type('Grafana', 'http://g:3000');
    expect(screen.queryByText('Fix the fields in red to save')).not.toBeInTheDocument();
  });

  it('names the style as the reason Save is disabled when only the style is in error', () => {
    // Saved earlier: Mixed and Allocated look the same, and Idle has its own look.
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({
        nodeMapStyle: {
          preset: 'bluebanquise',
          states: {
            slurm: {
              mix: { intent: 'violet', fill: 'solid', shape: 'square' },
              idle: { intent: 'orange', fill: 'solid', shape: 'circle' },
            },
          },
        },
      })
    );
    show('admin');
    fireEvent.click(screen.getByRole('button', { name: 'Reset Idle to the preset' }));
    const message = 'Two node map states look the same: change one of them to save.';
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText('Fix the fields in red to save')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(message);
    type('Grafana', 'ftp://nope');
    expect(screen.getByText('Fix the fields in red to save')).toBeInTheDocument();
  });

  it('tells an admin with a personal style that the site style is not on their maps', () => {
    const note =
      'You use your own style (Settings, Preferences), so your maps do not show the site style.';
    const first = show('admin');
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    first.unmount();
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ nodeMapStyle: { preset: 'contrast', states: {} } })
    );
    show('admin');
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('trims a URL when it is saved', () => {
    show('admin');
    type('Alertmanager', ' http://am:9093 ');
    type('Prometheus API', '  http://p:9090  ');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      links: { alertmanager: 'http://am:9093' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      prometheus: 'http://p:9090',
    });
  });

  it('refuses a Cards limit above 999 and saves one of 999', () => {
    show('admin');
    type('Cards limit', '1000');
    expect(screen.getByText('Enter a whole number from 1 to 999')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    type('Cards limit', '999');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      slurm: { partitionsCardsMax: 999 },
    });
  });

  it('never blocks the form on a deployed value it did not edit', () => {
    // config.json takes any positive integer: the form's own 999 limit applies to what is typed.
    localStorage.setItem('bbui.config', JSON.stringify({ slurm: { partitionsCardsMax: 1000 } }));
    show('admin');
    expect(field('Cards limit')).toHaveValue('1000');
    expect(screen.queryByText('Enter a whole number from 1 to 999')).not.toBeInTheDocument();
    type('Cluster name', 'orion');
    expect(screen.queryByText('Enter a whole number from 1 to 999')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
    show('admin');
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(status).toHaveTextContent(/\d+ ms, simulated/);
  });

  it('puts the Test result under the field, so that the row keeps its width', () => {
    show('admin');
    const test = screen.getByRole('button', { name: 'Test Prometheus API' });
    const status = within(sourceRow('Prometheus API')).getByRole('status');
    // The field and Test share a line: the result is on a line of its own.
    expect(test.parentElement).not.toContainElement(status);
  });

  it('Test checks the value in the field, saved or not', () => {
    show('admin');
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

  it('clears a Test result once the field is edited', () => {
    show('admin');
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
    expect(field('Cards limit')).toHaveAccessibleDescription(
      'With Auto, the most partitions shown as cards. More than that, a table.'
    );
    // Said once: no element is there only to be pointed at.
    expect(field('Cluster name').closest('form')!.querySelectorAll('[hidden]')).toHaveLength(0);
  });

  it('Download config.json waits for a save, and says so', () => {
    show('admin');
    const download = screen.getByRole('button', { name: 'Download config.json' });
    expect(download).toBeEnabled();
    type('Cluster name', 'orion');
    expect(download).toBeDisabled();
    expect(download).toHaveAccessibleDescription(
      'Save first: the file holds the saved configuration'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(download).toBeEnabled();
    expect(download).not.toHaveAccessibleDescription();
  });

  it('Back to the deployed config says that the unsaved changes go too, and looks like it', () => {
    show('admin');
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
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'This clears every change saved in this browser, and the changes not saved yet. The data sources stay.'
    );
  });

  it('every section button of both tabs leads to a section', () => {
    vi.stubGlobal('scrollBy', vi.fn());
    const first = show('admin', '/settings');
    const check = () => {
      const buttons = within(screen.getByRole('navigation', { name: 'Sections' })).getAllByRole(
        'button'
      );
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        fireEvent.click(button);
        const target = document.activeElement as HTMLElement;
        expect(within(target).getByRole('heading', { name: button.textContent! })).toBeTruthy();
      }
    };
    check();
    first.unmount();
    show('admin');
    check();
  });

  it('writes a description of two sentences with its periods, and a phrase without', () => {
    const rule = (text: string) => {
      const sentences = text.split(/(?<=\.) /);
      if (sentences.length > 1) expect(text.endsWith('.'), text).toBe(true);
      else expect(text.endsWith('.'), text).toBe(false);
    };
    for (const path of ['/settings', '/settings?tab=configuration']) {
      const view = show('admin', path);
      const sections = screen
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.closest('section')!);
      const descriptions = sections.flatMap((section) => [
        section.querySelector('h2')!.parentElement!.nextElementSibling?.textContent,
        ...[...section.querySelectorAll('[id$="-desc"]')].map((p) => p.textContent),
      ]);
      expect(descriptions.filter((d) => d).length).toBeGreaterThan(5);
      for (const d of descriptions) if (d) rule(d);
      view.unmount();
    }
  });

  it('gives each card its icon, hidden from assistive technology', () => {
    for (const path of ['/settings', '/settings?tab=configuration']) {
      const view = show('admin', path);
      const headings = screen.getAllByRole('heading', { level: 2 });
      expect(headings.length).toBeGreaterThan(5);
      for (const h of headings) {
        const card = h.closest('section')!;
        // One hidden icon sits before the title in the card.
        const before = [...card.querySelectorAll('svg[aria-hidden="true"]')].filter(
          (svg) => svg.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        expect(before, h.textContent ?? '').toHaveLength(1);
      }
      view.unmount();
    }
  });

  it('Time says how times are shown and which range charts open with', () => {
    show('admin', '/settings');
    expect(
      screen.getByText('How times are shown, and the range charts open with')
    ).toBeInTheDocument();
  });

  it('Most used is a readable caption that names its list', () => {
    show('admin', '/settings');
    const list = screen.getByRole('list', { name: 'Most used' });
    expect(list).toBeInTheDocument();
    expect(screen.getByText('Most used').className).toContain('text-(--color-text-secondary)');
  });

  it('Back to the deployed config asks first, clears the overrides and keeps the sources', () => {
    show('admin');
    type('Cluster name', 'orion');
    type('Loki API', 'http://loki:3100');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
    expect(field('Cluster name')).toHaveValue(DEFAULT_CONFIG.clusterName);
    expect(localStorage.getItem('bbui.config')).toBeNull();
    expect(field('Loki API')).toHaveValue('http://loki:3100');
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      loki: 'http://loki:3100',
    });
  });

  it('Download config.json produces the saved config', async () => {
    const create = vi.fn(() => 'blob:config');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    expect(click).toHaveBeenCalledOnce();
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { clusterName: string };
    expect(file.clusterName).toBe('orion');
  });

  it('has no Test button when the data does not come from the simulator', () => {
    show('admin', '/settings?tab=configuration', false);
    expect(screen.queryByRole('button', { name: /^Test / })).not.toBeInTheDocument();
  });

  it('the data sources card says phase 2 and simulated', () => {
    show('admin');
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
    ['Cluster power', 'sum(ipmi_dcmi_power_consumption_watts)'],
  ] as const;
  const stored = () => JSON.parse(localStorage.getItem('bbui.config') ?? '{}');

  it('lists three rows, each described by its default expression', () => {
    show('admin');
    const section = screen.getByRole('heading', { name: 'Tile expressions' }).closest('section')!;
    expect(within(section).getAllByRole('textbox')).toHaveLength(3);
    for (const [label, expression] of ROWS) {
      expect(within(section).getByRole('textbox', { name: label })).toHaveValue(expression);
      expect(within(section).getByRole('textbox', { name: label })).toHaveAccessibleDescription(
        `The default is ${expression}`
      );
    }
  });

  it('edits each expression in a monospace textarea of two rows', () => {
    show('admin');
    for (const label of ['CPU allocated', 'GPU allocated', 'Cluster power']) {
      const box = field(label);
      expect(box.tagName).toBe('TEXTAREA');
      expect(box).toHaveClass('font-mono');
      expect(box).toHaveAttribute('rows', '2');
    }
    // The name fields stay one line.
    expect(field('Cluster name').tagName).toBe('INPUT');
  });

  it('says that it is for phase 2, and that the demo answers the defaults only', () => {
    show('admin');
    const section = screen.getByRole('heading', { name: 'Tile expressions' }).closest('section')!;
    expect(within(section).getByText('Phase 2')).toBeInTheDocument();
    expect(
      within(section).getByText(/draws its own data and answers the default expressions only/)
    ).toBeInTheDocument();
  });

  it('a blank row shows an error and blocks Save', () => {
    show('admin');
    type('GPU allocated', '   ');
    expect(screen.getByText('Enter an expression')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    type('GPU allocated', 'x'.repeat(1001));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    type('GPU allocated', 'avg(gpu_util)');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('Save stores the override, trimmed, and the others stay unset', () => {
    show('admin');
    type('Cluster power', '  sum(my_watts{rack="r1"})  ');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(stored()).toEqual({ kpis: { clusterPower: 'sum(my_watts{rack="r1"})' } });
    expect(field('Cluster power')).toHaveValue('sum(my_watts{rack="r1"})');
  });

  it('Back to the deployed config clears it', () => {
    show('admin');
    type('CPU allocated', 'avg(cpu_busy)');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
    const create = vi.fn(() => 'blob:config');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    type('GPU allocated', 'avg(gpu_util)');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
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
    show('admin');
    expect(field('GPU allocated')).toHaveValue(expected);
    expect(screen.queryByText(/^Enter an expression/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it.each<Role>(['viewer', 'operator'])('a %s does not see the section', (role) => {
    show(role);
    expect(screen.queryByRole('heading', { name: 'Tile expressions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'GPU allocated' })).not.toBeInTheDocument();
  });
});

describe('the Operations thresholds', () => {
  const AMBER = 'Age turns amber at (minutes)';
  const RED = 'Age turns red at (minutes)';

  it('shows the five fields with their defaults, in the order of the spec', () => {
    show('admin');
    const labels = [
      'Group the same cause within (minutes)',
      'Name a group by its rack past (percent of the rack)',
      AMBER,
      RED,
      'No update after (minutes)',
    ];
    expect(labels.map((label) => (field(label) as HTMLInputElement).value)).toEqual([
      '5',
      '75',
      '30',
      '120',
      '120',
    ]);
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings.indexOf('Operations')).toBeGreaterThan(headings.indexOf('Slurm'));
    expect(headings.indexOf('Operations')).toBeLessThan(headings.indexOf('Links'));
  });

  it('the admin edits Operations and saves', () => {
    show('admin');
    type('Group the same cause within (minutes)', '10');
    type(RED, '240');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toEqual({
      operations: { stormWindowMin: 10, ageRedMin: 240 },
    });
    expect(field('Group the same cause within (minutes)')).toHaveValue('10');
  });

  it('says under the amber age that it stays below the red one', () => {
    show('admin');
    expect(
      screen.getByText('A whole number from 1 to 1440, below the red age')
    ).toBeInTheDocument();
    expect(screen.queryByText('A whole number from 1 to 1440')).not.toBeInTheDocument();
    expect(screen.getByText('A whole number from 2 to 2880')).toBeInTheDocument();
  });

  it('keeps Save disabled while the amber age is not below the red one', () => {
    show('admin');
    type(AMBER, '120');
    expect(screen.getByText('Enter a number below the red age')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    type(RED, '121');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('Download config.json carries the saved thresholds', async () => {
    const create = vi.fn(() => 'blob:config');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    type('No update after (minutes)', '60');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { operations: Record<string, number> };
    expect(file.operations.noUpdateMin).toBe(60);
  });

  // Already true through the gate of the whole tab: kept as a guard.
  it('an operator sees the lock', () => {
    show('operator');
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Operations' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: AMBER })).not.toBeInTheDocument();
  });
});

describe('leaving the Configuration tab with unsaved changes', () => {
  const where = () => screen.getByTestId('where').textContent;
  const asked = () => screen.queryByRole('alertdialog', { name: 'Discard unsaved changes?' });
  const palette = (query: string, option: RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: 'open palette' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: query } });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  beforeEach(() => {
    // The tab list and cmdk scroll their pick into view; jsdom has no layout.
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('through the palette asks first, and Keep editing keeps the draft', () => {
    show('admin');
    type('Cluster name', 'orion');
    palette('alerts', /Alerts/);
    const dialog = asked()!;
    expect(dialog).toBeInTheDocument();
    expect(where()).toBe('/settings?tab=configuration');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=configuration');
    expect(field('Cluster name')).toHaveValue('orion');
    // The palette, where the focus was, is gone: it falls back to the tab, not to the page.
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Configuration' }));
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
    expect(where()).toBe('/settings?tab=configuration');
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(where()).toBe('/alerts');
  });

  it('switching to Preferences while dirty asks first', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('tab', { name: 'Preferences' }));
    expect(asked()).toBeInTheDocument();
    expect(selected('Configuration')).toBe(true);
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Keep editing' }));
    expect(selected('Configuration')).toBe(true);
    expect(field('Cluster name')).toHaveValue('orion');
    fireEvent.click(screen.getByRole('tab', { name: 'Preferences' }));
    fireEvent.click(within(asked()!).getByRole('button', { name: 'Discard' }));
    expect(selected('Preferences')).toBe(true);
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
    expect(where()).toBe('/settings?tab=configuration');
    expect(field('Cluster name')).toHaveValue('orion');
  });

  it('another parameter on the same page is not a leave', () => {
    show('admin');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'go to x=1' }));
    expect(asked()).toBeNull();
    expect(where()).toBe('/settings?tab=configuration&x=1');
    expect(field('Cluster name')).toHaveValue('orion');
  });

  it('Back asks first, and Keep editing stays', async () => {
    show('admin', '/settings?tab=configuration', true, '/alerts');
    type('Cluster name', 'orion');
    fireEvent.click(screen.getByRole('button', { name: 'go back' }));
    expect(asked()).toBeInTheDocument();
    expect(where()).toBe('/settings?tab=configuration');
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
    fireEvent.click(screen.getByRole('tab', { name: 'Preferences' }));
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

// A fake Notification, and whether the page counts as a secure context.
function stubNotification(permission: NotificationPermission, answer: NotificationPermission) {
  // As in a browser, the answer becomes the page's permission.
  const requestPermission = vi.fn(() => {
    FakeNotification.permission = answer;
    return Promise.resolve(answer);
  });
  const made: { title: string; options?: NotificationOptions }[] = [];
  class FakeNotification {
    static permission = permission;
    static requestPermission = requestPermission;
    onclick: unknown = null;
    constructor(title: string, options?: NotificationOptions) {
      made.push({ title, options });
    }
    close() {}
  }
  vi.stubGlobal('Notification', FakeNotification);
  return { requestPermission, made };
}
const secure = (value: boolean) => vi.stubGlobal('isSecureContext', value);
const saved = () =>
  JSON.parse(screen.getByTestId('notif').textContent ?? '{}') as Record<string, unknown>;
const browserSwitch = () => screen.getByRole('switch', { name: /^Browser notifications/ });

describe('the Notifications section', () => {
  it('turning browser notifications on asks permission in the click', async () => {
    secure(true);
    const { requestPermission } = stubNotification('default', 'granted');
    show('admin', '/settings');
    expect(browserSwitch()).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(browserSwitch());
    // Called by the click itself, not after an await: the browser wants a gesture.
    expect(requestPermission).toHaveBeenCalledOnce();
    await waitFor(() => expect(saved().browser).toBe(true));
    expect(browserSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Allowed')).toBeInTheDocument();
  });

  it('keeps the switch off when the browser answers no', async () => {
    secure(true);
    stubNotification('default', 'denied');
    show('admin', '/settings');
    fireEvent.click(browserSwitch());
    await screen.findByText(/Blocked by the browser/);
    expect(saved().browser).toBe(false);
    // Left focusable, off: a disabled switch under the keyboard focus drops the focus to the page.
    expect(browserSwitch()).not.toBeDisabled();
    expect(browserSwitch()).toHaveAttribute('aria-checked', 'false');
  });

  it('a blocked browser leaves the switch off when it is clicked', () => {
    secure(true);
    const { requestPermission } = stubNotification('denied', 'denied');
    show('admin', '/settings');
    fireEvent.click(browserSwitch());
    expect(requestPermission).not.toHaveBeenCalled();
    expect(saved().browser).toBe(false);
  });

  it('a Group change made while the permission prompt is open is kept', async () => {
    secure(true);
    const { requestPermission } = stubNotification('default', 'granted');
    let answer!: (value: NotificationPermission) => void;
    requestPermission.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    show('admin', '/settings');
    fireEvent.click(browserSwitch());
    fireEvent.click(screen.getByRole('switch', { name: /^Group bursts/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Warning and up' }));
    answer('granted');
    await waitFor(() => expect(saved().browser).toBe(true));
    expect(saved()).toMatchObject({ group: false, from: 'warning' });
  });

  it('a browser that cannot build a notification is said so after Send a test', async () => {
    secure(true);
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted';
        constructor() {
          throw new TypeError('Illegal constructor');
        }
      }
    );
    show('admin', '/settings');
    expect(screen.getByText('Allowed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    expect(await screen.findByText('Not supported by this browser')).toBeInTheDocument();
  });

  it('each Send a test has a tag of its own, so the second one shows', () => {
    secure(true);
    const { made } = stubNotification('granted', 'granted');
    show('admin', '/settings');
    const send = screen.getByRole('button', { name: 'Send a test' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(made).toHaveLength(2);
    expect(made[0].options?.tag).not.toBe(made[1].options?.tag);
  });

  it('the row says blocked, needs HTTPS or not supported', () => {
    secure(true);
    stubNotification('denied', 'denied');
    const blocked = show('admin', '/settings');
    expect(screen.getByText(/Blocked by the browser/)).toBeInTheDocument();
    blocked.unmount();

    secure(false);
    const http = show('admin', '/settings');
    expect(screen.getByText(/Needs HTTPS/)).toBeInTheDocument();
    expect(browserSwitch()).toBeDisabled();
    http.unmount();

    secure(true);
    vi.stubGlobal('Notification', undefined);
    show('admin', '/settings');
    expect(screen.getByText(/not supported/i)).toBeInTheDocument();
    expect(browserSwitch()).toBeDisabled();
  });

  it('turning sound on unlocks the sound', () => {
    secure(true);
    stubNotification('default', 'default');
    show('admin', '/settings');
    fireEvent.click(screen.getByRole('switch', { name: /^Sound/ }));
    expect(unlockSound).toHaveBeenCalledOnce();
    expect(saved().sound).toBe(true);
  });

  it('the Sound switch is named "Sound" and described by its sentence', () => {
    secure(true);
    stubNotification('default', 'default');
    show('admin', '/settings');
    const sound = screen.getByRole('switch', { name: 'Sound' });
    expect(sound).toHaveAccessibleDescription(
      'Two short tones for a critical alert, one for a warning'
    );
  });

  it('a suspended sound says "Sound starts after your first click on the page"', () => {
    secure(true);
    stubNotification('default', 'default');
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ version: 1, times: 'local', notifications: { sound: true } })
    );
    vi.mocked(soundState).mockReturnValue('suspended');
    show('admin', '/settings');
    expect(screen.getByText('Sound starts after your first click on the page')).toBeInTheDocument();
  });

  it('switches away from that line once the sound runs', async () => {
    secure(true);
    stubNotification('default', 'default');
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ version: 1, times: 'local', notifications: { sound: true } })
    );
    const real = await vi.importActual<typeof import('../app/notify/sound')>('../app/notify/sound');
    let state: 'running' | 'suspended' = 'suspended';
    class FakeAudio {
      get state() {
        return state;
      }
      resume() {
        state = 'running';
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', FakeAudio);
    vi.mocked(soundState).mockImplementation(() => state);
    show('admin', '/settings');
    expect(screen.getByText('Sound starts after your first click on the page')).toBeInTheDocument();
    // What a click anywhere on the page does after a reload: the real unlock.
    act(() => void real.unlockSound());
    await waitFor(() =>
      expect(
        screen.queryByText('Sound starts after your first click on the page')
      ).not.toBeInTheDocument()
    );
  });

  it('From and Group bursts save', () => {
    secure(true);
    stubNotification('default', 'default');
    show('admin', '/settings');
    expect(saved()).toMatchObject({ from: 'critical', group: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Warning and up' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Group bursts/ }));
    expect(saved()).toMatchObject({ from: 'warning', group: false });
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}')).toMatchObject({
      notifications: { from: 'warning', group: false },
    });
  });

  it('Send a test sends a notification and plays the sound', async () => {
    secure(true);
    const { made } = stubNotification('granted', 'granted');
    show('admin', '/settings');
    // Whatever the switches say: both are off.
    expect(saved()).toMatchObject({ browser: false, sound: false });
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    expect(made).toHaveLength(1);
    expect(unlockSound).toHaveBeenCalledOnce();
    await waitFor(() => expect(playAlertSound).toHaveBeenCalledWith('critical'));
  });

  it('Send a test plays the sound only once the audio has started', async () => {
    secure(true);
    stubNotification('default', 'default');
    let start!: () => void;
    vi.mocked(unlockSound).mockReturnValue(new Promise((resolve) => (start = resolve)));
    show('admin', '/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    await Promise.resolve();
    expect(playAlertSound).not.toHaveBeenCalled();
    start();
    await waitFor(() => expect(playAlertSound).toHaveBeenCalledWith('critical'));
  });

  it('Send a test sends no notification without the permission', async () => {
    secure(true);
    const { made } = stubNotification('default', 'default');
    show('admin', '/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    expect(made).toHaveLength(0);
    await waitFor(() => expect(playAlertSound).toHaveBeenCalledOnce());
  });
});

describe('the Saved filters section', () => {
  const seed = () =>
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({
        version: 1,
        savedFilters: [
          { id: '1', page: 'alerts', name: 'Disk', search: 'state=firing&q=disk', createdAt: 1 },
          {
            id: '2',
            page: 'logs',
            name: 'Boot errors',
            search: 'level=error&range=1h',
            createdAt: 2,
          },
        ],
      })
    );
  // A row is found by its visible name.
  const row = (name: string) => screen.getByText(name).closest('li')!;

  it.each([
    [
      'Saved filters',
      'Nothing saved yet',
      'Set filters on Alerts, Hosts or Logs, then use Save filter.',
    ],
  ])('says why %s is empty', (name, title, sentence) => {
    show('admin', '/settings');
    const card = screen.getByRole('heading', { name }).closest('section')!;
    expect(within(card).getByText(title)).toBeInTheDocument();
    expect(within(card).getByText(sentence)).toBeInTheDocument();
  });

  it('lists every saved filter with its page, and Open goes to it', () => {
    seed();
    show('operator', '/settings');
    expect(within(row('Disk')).getByText('Alerts')).toBeInTheDocument();
    expect(within(row('Boot errors')).getByText('Logs')).toBeInTheDocument();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Open/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/logs?level=error&range=1h');
  });

  it('Delete removes the filter and the storage forgets it', () => {
    seed();
    show('operator', '/settings');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(screen.queryByText('Disk')).not.toBeInTheDocument();
    expect(screen.getByTestId('saved')).toHaveTextContent('["Boot errors"]');
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}').savedFilters).toHaveLength(
      1
    );
  });

  it('Delete moves the focus to the next row, else the previous one, else the empty text', () => {
    seed();
    show('operator', '/settings');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Boot errors')).getByRole('button', { name: /^Open/ })).toHaveFocus();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(screen.getByRole('group', { name: 'Nothing saved yet' })).toHaveFocus();
  });

  it('Delete of the last row focuses the previous one', () => {
    seed();
    show('operator', '/settings');
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Disk')).getByRole('button', { name: /^Open/ })).toHaveFocus();
  });

  it('Delete focuses Delete of the next row when its Open is disabled', () => {
    seed();
    show('viewer', '/settings');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Boot errors')).getByRole('button', { name: /^Delete/ })).toHaveFocus();
  });

  it('a viewer sees a Logs filter, cannot open it, and can delete it', () => {
    seed();
    show('viewer', '/settings');
    expect(within(row('Boot errors')).getByRole('button', { name: /^Open/ })).toBeDisabled();
    expect(within(row('Disk')).getByRole('button', { name: /^Open/ })).toBeEnabled();
    // The disabled Open says why; an enabled one does not.
    expect(within(row('Boot errors')).getByText('Needs the operator level')).toBeInTheDocument();
    expect(within(row('Disk')).queryByText('Needs the operator level')).not.toBeInTheDocument();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(screen.getByTestId('saved')).toHaveTextContent('["Disk"]');
  });
});

describe('the Host page setting', () => {
  it('shows its three options and its help text to an admin', () => {
    show('admin');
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
    show('admin');
    fireEvent.click(screen.getByRole('radio', { name: 'Worst system' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(loadOverrides().hosts).toEqual({ verdictColor: 'worst' });
  });

  it('is not shown to someone who is not an admin', () => {
    show('viewer');
    expect(screen.queryByRole('heading', { name: 'Host page' })).not.toBeInTheDocument();
  });
});
