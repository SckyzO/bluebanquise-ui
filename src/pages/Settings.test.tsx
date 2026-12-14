import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigOverridesProvider } from '../app/ConfigOverridesProvider';
import { DirectorProvider } from '../app/directorContext';
import { CustomizerContext } from '../app/customizerContext';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { usePreferences } from '../app/preferencesContext';
import { RoleContext, type Role } from '../app/role';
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

function Harness({
  initial,
  path,
  withDirector,
}: {
  initial: Role;
  path: string;
  withDirector: boolean;
}) {
  const [role, setRole] = useState<Role>(initial);
  const source = useState(() => createSimulatorSource())[0];
  const page = (
    <>
      <button type="button" onClick={() => setRole('viewer')}>
        become viewer
      </button>
      <Settings />
      <Probe />
    </>
  );
  return (
    <RoleContext value={{ role, setRole, canAct: role !== 'viewer' }}>
      <CustomizerContext value={{ openCustomizer }}>
        <PreferencesProvider>
          <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
            <MemoryRouter initialEntries={[path]}>
              {withDirector ? (
                <DirectorProvider director={source.director}>{page}</DirectorProvider>
              ) : (
                page
              )}
            </MemoryRouter>
          </ConfigOverridesProvider>
        </PreferencesProvider>
      </CustomizerContext>
    </RoleContext>
  );
}

function show(role: Role = 'admin', path = '/settings?tab=configuration', withDirector = true) {
  return render(<Harness initial={role} path={path} withDirector={withDirector} />);
}

const openCustomizer = vi.fn();

const LOCK = 'Configuration needs the admin level';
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

  it('the Preferences tab lists Time, Notifications, Keyboard, Saved filters, Appearance, in that order', () => {
    show('admin', '/settings');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Time', 'Notifications', 'Keyboard', 'Saved filters', 'Appearance']);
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
      screen.getByText('Theme, colors, font, density and layout are in Customize, in the top bar.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Customize' }));
    expect(openCustomizer).toHaveBeenCalledOnce();
  });

  it('the section list lists the sections, and a link jumps to its section', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    show('admin', '/settings');
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['Time', 'Notifications', 'Keyboard', 'Saved filters', 'Appearance']);
    fireEvent.click(within(nav).getByRole('link', { name: 'Keyboard' }));
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('keyboard'));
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
    expect(screen.getByText('Switch to the admin role from the user menu.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('switching from admin to viewer on Configuration shows the lock', () => {
    show('admin');
    expect(screen.queryByText(LOCK)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'become viewer' }));
    expect(screen.getByText(LOCK)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
  });

  it('shows the demo banner to an admin', () => {
    show('admin');
    expect(screen.getByText(/Demo · Saved in this browser only/)).toBeInTheDocument();
  });

  it('an admin edit of the cluster name reaches a useConfig consumer', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    expect(screen.getByTestId('cluster')).toHaveTextContent('orion');
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      clusterName: 'orion',
    });
  });

  it('an invalid link shows an error and is not applied', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Grafana' }), {
      target: { value: 'ftp://nope' },
    });
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    expect(screen.getByTestId('grafana')).toHaveTextContent(DEFAULT_CONFIG.links.grafana);
  });

  it('trims a URL before it is applied', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Alertmanager' }), {
      target: { value: ' http://am:9093 ' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      links: { alertmanager: 'http://am:9093' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Prometheus API' }), {
      target: { value: '  http://p:9090  ' },
    });
    expect(JSON.parse(localStorage.getItem('bbui.sources') ?? '{}')).toMatchObject({
      prometheus: 'http://p:9090',
    });
  });

  it('refuses a Cards limit above 999 and applies one of 999', () => {
    show('admin');
    const field = screen.getByRole('textbox', { name: 'Cards limit' });
    fireEvent.change(field, { target: { value: '1000' } });
    expect(screen.getByText('Enter a whole number from 1 to 999')).toBeInTheDocument();
    expect(localStorage.getItem('bbui.config')).toBeNull();
    fireEvent.change(field, { target: { value: '999' } });
    expect(JSON.parse(localStorage.getItem('bbui.config') ?? '{}')).toMatchObject({
      slurm: { partitionsCardsMax: 999 },
    });
  });

  it('Back to the deployed config drops an invalid draft still typed in a field', () => {
    show('admin');
    const field = screen.getByRole('textbox', { name: 'Grafana' });
    fireEvent.change(field, { target: { value: 'ftp://nope' } });
    expect(screen.getByText('Enter an http or https URL')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.queryByText('Enter an http or https URL')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Grafana' })).toHaveValue(
      DEFAULT_CONFIG.links.grafana
    );
  });

  it('announces a source latency in a status that is there before the test runs', () => {
    show('admin');
    const row = screen.getByRole('button', { name: 'Test Prometheus API' }).parentElement!;
    const status = within(row).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(status).toHaveTextContent(/\d+ ms · simulated/);
  });

  it('Back to the deployed config clears the overrides', () => {
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the deployed config' }));
    expect(screen.getByTestId('cluster')).toHaveTextContent(DEFAULT_CONFIG.clusterName);
    expect(screen.getByRole('textbox', { name: 'Cluster name' })).toHaveValue(
      DEFAULT_CONFIG.clusterName
    );
    expect(localStorage.getItem('bbui.config')).toBeNull();
  });

  it('Download config.json produces the merged config', async () => {
    const create = vi.fn(() => 'blob:config');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show('admin');
    fireEvent.change(screen.getByRole('textbox', { name: 'Cluster name' }), {
      target: { value: 'orion' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Download config.json' }));
    expect(click).toHaveBeenCalledOnce();
    const calls = create.mock.calls as unknown as [Blob][];
    const file = JSON.parse(await calls[0][0].text()) as { clusterName: string };
    expect(file.clusterName).toBe('orion');
  });

  it('a source Test shows the simulated latency', () => {
    show('admin');
    fireEvent.click(screen.getByRole('button', { name: 'Test Prometheus API' }));
    expect(screen.getByText(/\d+ ms · simulated/)).toBeInTheDocument();
  });

  it('has no Test button when the data does not come from the simulator', () => {
    show('admin', '/settings?tab=configuration', false);
    expect(screen.queryByRole('button', { name: /^Test / })).not.toBeInTheDocument();
  });

  it('the data sources card says phase 2 and simulated', () => {
    show('admin');
    expect(screen.getByRole('heading', { name: 'Data sources' })).toBeInTheDocument();
    expect(screen.getByText('Phase 2')).toBeInTheDocument();
    expect(screen.getByText(/Simulated/)).toBeInTheDocument();
    expect(screen.getByText(/stay when you go back to the deployed config/)).toBeInTheDocument();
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

  it('says so when nothing is saved', () => {
    show('admin', '/settings');
    const card = screen.getByRole('heading', { name: 'Saved filters' }).closest('section')!;
    expect(within(card).getByText(/Nothing saved yet/)).toBeInTheDocument();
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
    expect(screen.getByText(/Nothing saved yet/)).toHaveFocus();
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
