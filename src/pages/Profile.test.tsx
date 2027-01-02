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
import { playAlertSound, soundState, unlockSound } from '../app/notify/sound';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { usePreferences } from '../app/preferencesContext';
import { AVATAR_KEY } from '../app/avatar';
import { CHOICE_KEYS } from '../app/keptChoice';
import { CustomizerContext } from '../app/customizerContext';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { RoleContext, roleValue, useRole, type Role } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import { RoleProvider } from '../app/RoleProvider';
import { DEFAULT_CONFIG } from '../config';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Profile } from './Profile';
import { toast } from '@sckyzo/cosmos-react';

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
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  // jsdom has no canvas to crop on: the uploader's two outputs are buttons.
  AvatarUploader: ({
    src,
    cropTo,
    maxSizeMB,
    onCropped,
    onRemove,
  }: {
    src?: string | null;
    cropTo: number;
    maxSizeMB: number;
    onCropped: (url: string, file: File) => void;
    onRemove?: () => void;
  }) => (
    <div
      data-testid="uploader"
      data-src={src ?? ''}
      data-crop-to={cropTo}
      data-max-size-mb={maxSizeMB}
    >
      <button
        type="button"
        onClick={() => onCropped('data:image/png;base64,NEW', new File([], 'a'))}
      >
        crop a photo
      </button>
      <button type="button" onClick={onRemove}>
        Remove
      </button>
    </div>
  ),
}));

// jsdom has no scrollIntoView, which the tab list calls: give it one, and take it away after.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  vi.mocked(soundState).mockReset().mockReturnValue('running');
  vi.mocked(unlockSound).mockReset().mockResolvedValue();
  vi.mocked(playAlertSound).mockReset();
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// What the rest of the UI sees of the preferences, next to the page.
function Probe() {
  const { preferences } = usePreferences();
  const { pathname, search } = useLocation();
  const { role } = useRole();
  const navigationType = useNavigationType();
  return (
    <>
      <p data-testid="navtype">{navigationType}</p>
      <p data-testid="where">{pathname + search}</p>
      <p data-testid="saved">{JSON.stringify(preferences.savedFilters.map((f) => f.name))}</p>
      <p data-testid="notif">{JSON.stringify(preferences.notifications)}</p>
      <p data-testid="charts">{JSON.stringify(preferences.charts)}</p>
      <p data-testid="keyboard">{JSON.stringify(preferences.keyboard)}</p>
      <p data-testid="times">{preferences.times}</p>
      <p data-testid="role">{role}</p>
    </>
  );
}

const openCustomizer = vi.fn();

function Harness({ initial, path, real }: { initial: Role; path: string; real?: boolean }) {
  const source = useState(() => createSimulatorSource())[0];
  // `useBlocker`, which the leave guard uses, needs a data router.
  const router = useState(() =>
    createMemoryRouter(
      [
        {
          path: '/',
          element: (
            <>
              <button type="button" onClick={() => void router.navigate('/alerts')}>
                go to alerts
              </button>
              <Outlet />
              <Probe />
            </>
          ),
          children: [
            { path: 'profile', element: <Profile /> },
            { path: '*', element: null },
          ],
        },
      ],
      { initialEntries: [path] }
    )
  )[0];
  const page = (
    <CustomizerContext value={{ openCustomizer }}>
      <PreferencesProvider>
        <ConfigOverridesProvider loaded={{ config: DEFAULT_CONFIG, warning: null }}>
          <RouterProvider router={router} useTransitions={false} />
        </ConfigOverridesProvider>
      </PreferencesProvider>
    </CustomizerContext>
  );
  // The real provider (it starts as operator) holds a switch while the page guard is dirty.
  return (
    <DataSourceProvider source={source}>
      {real ? (
        <RoleProvider>{page}</RoleProvider>
      ) : (
        <RoleContext value={roleValue({ user: 'jdoe', role: initial }, CAN_ALL, () => {})}>
          {page}
        </RoleContext>
      )}
    </DataSourceProvider>
  );
}

function show(role: Role = 'admin', path = '/profile', real = false) {
  return render(<Harness initial={role} path={path} real={real} />);
}

const selected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';
const asked = () => screen.queryByRole('alertdialog', { name: 'Discard unsaved changes?' });

describe('the Profile page', () => {
  it('opens on Account, and each tab from its ?tab=', () => {
    const tabs = [
      ['account', 'Account'],
      ['appearance', 'Appearance'],
      ['preferences', 'Preferences'],
      ['node-map', 'Node map'],
      ['saved-filters', 'Saved filters'],
      ['browser-data', 'Browser data'],
    ];
    const first = show('admin', '/profile');
    expect(selected('Account')).toBe(true);
    first.unmount();
    for (const [param, name] of tabs) {
      const view = show('admin', `/profile?tab=${param}`);
      expect(selected(name), name).toBe(true);
      view.unmount();
    }
  });

  it('has no "?" on its sections, which share the card of those of Settings', () => {
    for (const tab of ['account', 'appearance', 'preferences', 'node-map', 'saved-filters']) {
      const view = show('admin', `/profile?tab=${tab}`);
      expect(screen.queryByRole('button', { name: /^Help, / }), tab).toBeNull();
      view.unmount();
    }
  });

  it('falls back to Account for ?tab=nope', () => {
    show('admin', '/profile?tab=nope');
    expect(selected('Account')).toBe(true);
  });

  it('switching tabs replaces the history entry and keeps the other parameters', () => {
    show('admin', '/profile?alert=a1&range=6h');
    fireEvent.click(screen.getByRole('tab', { name: 'Preferences' }));
    const where = screen.getByTestId('where').textContent ?? '';
    expect(where).toContain('tab=preferences');
    expect(where).toContain('alert=a1');
    expect(where).toContain('range=6h');
    expect(screen.getByTestId('navtype')).toHaveTextContent('REPLACE');
  });

  it('the Preferences tab holds where the news shows, Time, Notifications and Keyboard, in that order', () => {
    show('admin', '/profile?tab=preferences');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['New since your visit', 'Time', 'Notifications', 'Keyboard']);
  });

  it('writes a description of two sentences with its periods, and a phrase without', () => {
    const rule = (text: string) => {
      const sentences = text.split(/(?<=\.) /);
      if (sentences.length > 1) expect(text.endsWith('.'), text).toBe(true);
      else expect(text.endsWith('.'), text).toBe(false);
    };
    for (const tab of [
      'account',
      'appearance',
      'preferences',
      'node-map',
      'saved-filters',
      'browser-data',
    ]) {
      const view = show('admin', `/profile?tab=${tab}`);
      const sections = screen
        .queryAllByRole('heading', { level: 2 })
        .map((h) => h.closest('section')!);
      // The card's own description comes first: no card goes without one.
      const own = sections.map(
        (section) => section.querySelector('h2')!.parentElement!.nextElementSibling?.textContent
      );
      own.forEach((d, i) => expect(d, `${tab} card ${i} has a description`).toBeTruthy());
      const descriptions = sections.flatMap((section, i) => [
        own[i],
        ...[...section.querySelectorAll('[id$="-desc"]')].map((p) => p.textContent),
      ]);
      const written = descriptions.filter((d): d is string => !!d);
      for (const d of written) rule(d);
      expect(written.length, `${tab} describes at least one card`).toBeGreaterThan(0);
      view.unmount();
    }
  });

  it('leaving Profile with an unsaved own style asks first', () => {
    show('admin', '/profile?tab=node-map');
    fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
    fireEvent.click(screen.getByRole('button', { name: 'go to alerts' }));
    const ask = screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/profile?tab=node-map');
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
  });

  it('with nothing unsaved, leaving Profile asks nothing', () => {
    show('admin', '/profile?tab=node-map');
    fireEvent.click(screen.getByRole('button', { name: 'go to alerts' }));
    expect(asked()).toBeNull();
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
  });

  it('switching Profile tabs keeps the own style draft, dots Node map, and asks nothing', () => {
    show('admin', '/profile?tab=node-map');
    fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Preferences' }));
    expect(asked()).toBeNull();
    expect(selected('Preferences')).toBe(true);
    const dotted = screen.getByRole('tab', { name: /^Node map\s?Unsaved changes$/ });
    fireEvent.click(dotted);
    expect(asked()).toBeNull();
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
  });

  it('Appearance holds AppearanceSettings with System first and its switch, four theme columns', () => {
    show('admin', '/profile?tab=appearance');
    const card = screen.getByRole('heading', { name: 'Appearance', level: 2 }).closest('section')!;
    expect(within(card).getByRole('switch', { name: /System/ })).toBeInTheDocument();
    // System is the switch, not a card: the cards are the themes.
    const themes = within(card).getByRole('radiogroup', { name: 'Theme' });
    expect(within(themes).queryByRole('radio', { name: /^System/ })).toBeNull();
    expect(themes.style.getPropertyValue('--palette-picker-cols')).toBe('4');
  });

  it('turning System on keeps the stored systemThemes, else DEFAULT_APPEARANCE.systemThemes', () => {
    const stored = { light: 'light', dark: 'midnight' };
    localStorage.setItem('bbui.appearance', JSON.stringify({ systemThemes: stored }));
    const first = show('admin', '/profile?tab=appearance');
    fireEvent.click(screen.getByRole('switch', { name: /System/ }));
    expect(JSON.parse(localStorage.getItem('bbui.appearance')!)).toMatchObject({
      theme: 'system',
      systemThemes: stored,
    });
    first.unmount();
    localStorage.clear();
    show('admin', '/profile?tab=appearance');
    fireEvent.click(screen.getByRole('switch', { name: /System/ }));
    expect(JSON.parse(localStorage.getItem('bbui.appearance')!)).toMatchObject({
      theme: 'system',
      systemThemes: DEFAULT_APPEARANCE.systemThemes,
    });
  });

  it('a change applies at once to bbui.appearance', () => {
    show('admin', '/profile?tab=appearance');
    fireEvent.click(screen.getByRole('radio', { name: /^Compact/ }));
    expect(JSON.parse(localStorage.getItem('bbui.appearance')!).density).toBe('compact');
  });

  it('accent, font, text size, motion and System off apply at once too, and keep the corners and the layout', () => {
    // Corners and the layout are set in Customize: no change here may lose them.
    const kept = { radius: 'none', layout: 'horizontal' };
    localStorage.setItem('bbui.appearance', JSON.stringify({ ...kept, theme: 'system' }));
    show('admin', '/profile?tab=appearance');
    const stored = () => JSON.parse(localStorage.getItem('bbui.appearance')!);
    const pick = (group: string, name: string) =>
      fireEvent.click(
        within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name })
      );
    pick('Accent color', 'Violet');
    expect(stored()).toMatchObject({ ...kept, theme: 'system', accent: 'violet' });
    pick('Font', 'Inter');
    expect(stored()).toMatchObject({ ...kept, accent: 'violet', font: 'inter' });
    pick('Text size', 'Large');
    expect(stored()).toMatchObject({ ...kept, font: 'inter', textSize: 'lg' });
    pick('Animations', 'Reduced');
    expect(stored()).toMatchObject({ ...kept, textSize: 'lg', motion: 'reduced' });
    fireEvent.click(screen.getByRole('switch', { name: /System/ }));
    expect(stored()).toEqual({
      ...DEFAULT_APPEARANCE,
      ...kept,
      theme: 'light',
      accent: 'violet',
      font: 'inter',
      textSize: 'lg',
      motion: 'reduced',
    });
  });

  it('Open Customize opens the Customize drawer', () => {
    openCustomizer.mockClear();
    show('admin', '/profile?tab=appearance');
    expect(screen.getByText('Corners and the layout are in Customize')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Customize' }));
    expect(openCustomizer).toHaveBeenCalledOnce();
  });

  it('Time holds the times and the default chart range', () => {
    show('admin', '/profile?tab=preferences');
    const card = screen.getByRole('heading', { name: 'Time' }).closest('section')!;
    expect(within(card).getByRole('radio', { name: 'UTC' })).toBeInTheDocument();
    expect(within(card).getByRole('combobox', { name: /Default chart range/ })).toBeInTheDocument();
  });

  it('Times switches the zone', () => {
    show('admin', '/profile?tab=preferences');
    expect(screen.getByTestId('times')).toHaveTextContent('local');
    fireEvent.click(screen.getByRole('radio', { name: 'UTC' }));
    expect(screen.getByTestId('times')).toHaveTextContent('utc');
    fireEvent.click(screen.getByRole('radio', { name: 'Local' }));
    expect(screen.getByTestId('times')).toHaveTextContent('local');
  });

  it('Charts sets the default range', () => {
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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

  it('Time says how times are shown and which range charts open with', () => {
    show('admin', '/profile?tab=preferences');
    expect(
      screen.getByText('How times are shown, and the range charts open with')
    ).toBeInTheDocument();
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
    fireEvent.click(browserSwitch());
    expect(requestPermission).not.toHaveBeenCalled();
    expect(saved().browser).toBe(false);
  });

  it('a Group change made while the permission prompt is open is kept', async () => {
    secure(true);
    const { requestPermission } = stubNotification('default', 'granted');
    let answer!: (value: NotificationPermission) => void;
    requestPermission.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
    expect(screen.getByText('Allowed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    expect(await screen.findByText('Not supported by this browser')).toBeInTheDocument();
  });

  it('each Send a test has a tag of its own, so the second one shows', () => {
    secure(true);
    const { made } = stubNotification('granted', 'granted');
    show('admin', '/profile?tab=preferences');
    const send = screen.getByRole('button', { name: 'Send a test' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(made).toHaveLength(2);
    expect(made[0].options?.tag).not.toBe(made[1].options?.tag);
  });

  it('the row says blocked, needs HTTPS or not supported', () => {
    secure(true);
    stubNotification('denied', 'denied');
    const blocked = show('admin', '/profile?tab=preferences');
    expect(screen.getByText(/Blocked by the browser/)).toBeInTheDocument();
    blocked.unmount();

    secure(false);
    const http = show('admin', '/profile?tab=preferences');
    expect(screen.getByText(/Needs HTTPS/)).toBeInTheDocument();
    expect(browserSwitch()).toBeDisabled();
    http.unmount();

    secure(true);
    vi.stubGlobal('Notification', undefined);
    show('admin', '/profile?tab=preferences');
    expect(screen.getByText(/not supported/i)).toBeInTheDocument();
    expect(browserSwitch()).toBeDisabled();
  });

  it('turning sound on unlocks the sound', () => {
    secure(true);
    stubNotification('default', 'default');
    show('admin', '/profile?tab=preferences');
    fireEvent.click(screen.getByRole('switch', { name: /^Sound/ }));
    expect(unlockSound).toHaveBeenCalledOnce();
    expect(saved().sound).toBe(true);
  });

  it('the Sound switch is named "Sound" and described by its sentence', () => {
    secure(true);
    stubNotification('default', 'default');
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=preferences');
    fireEvent.click(screen.getByRole('button', { name: 'Send a test' }));
    await Promise.resolve();
    expect(playAlertSound).not.toHaveBeenCalled();
    start();
    await waitFor(() => expect(playAlertSound).toHaveBeenCalledWith('critical'));
  });

  it('Send a test sends no notification without the permission', async () => {
    secure(true);
    const { made } = stubNotification('default', 'default');
    show('admin', '/profile?tab=preferences');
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
    show('admin', '/profile?tab=saved-filters');
    const card = screen.getByRole('heading', { name }).closest('section')!;
    expect(within(card).getByText(title)).toBeInTheDocument();
    expect(within(card).getByText(sentence)).toBeInTheDocument();
  });

  it('lists every saved filter with its page, and Open goes to it', () => {
    seed();
    show('operator', '/profile?tab=saved-filters');
    expect(within(row('Disk')).getByText('Alerts')).toBeInTheDocument();
    expect(within(row('Boot errors')).getByText('Logs')).toBeInTheDocument();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Open/ }));
    expect(screen.getByTestId('where')).toHaveTextContent('/logs?level=error&range=1h');
  });

  it('Delete removes the filter and the storage forgets it', () => {
    seed();
    show('operator', '/profile?tab=saved-filters');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(screen.queryByText('Disk')).not.toBeInTheDocument();
    expect(screen.getByTestId('saved')).toHaveTextContent('["Boot errors"]');
    expect(JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}').savedFilters).toHaveLength(
      1
    );
  });

  it('Delete moves the focus to the next row, else the previous one, else the empty text', () => {
    seed();
    show('operator', '/profile?tab=saved-filters');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Boot errors')).getByRole('button', { name: /^Open/ })).toHaveFocus();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(screen.getByRole('group', { name: 'Nothing saved yet' })).toHaveFocus();
  });

  it('Delete of the last row focuses the previous one', () => {
    seed();
    show('operator', '/profile?tab=saved-filters');
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Disk')).getByRole('button', { name: /^Open/ })).toHaveFocus();
  });

  it('Delete focuses Rename of the next row when its Open is disabled', () => {
    seed();
    show('viewer', '/profile?tab=saved-filters');
    fireEvent.click(within(row('Disk')).getByRole('button', { name: /^Delete/ }));
    expect(within(row('Boot errors')).getByRole('button', { name: /^Rename/ })).toHaveFocus();
  });

  it('a viewer sees a Logs filter, cannot open it, and can delete it', () => {
    seed();
    show('viewer', '/profile?tab=saved-filters');
    expect(within(row('Boot errors')).getByRole('button', { name: /^Open/ })).toBeDisabled();
    expect(within(row('Disk')).getByRole('button', { name: /^Open/ })).toBeEnabled();
    // The disabled Open says why; an enabled one does not.
    expect(within(row('Boot errors')).getByText('Needs the operator level')).toBeInTheDocument();
    expect(within(row('Disk')).queryByText('Needs the operator level')).not.toBeInTheDocument();
    fireEvent.click(within(row('Boot errors')).getByRole('button', { name: /^Delete/ }));
    expect(screen.getByTestId('saved')).toHaveTextContent('["Disk"]');
  });

  describe('Rename', () => {
    const seedTwo = () =>
      localStorage.setItem(
        'bbui.preferences',
        JSON.stringify({
          version: 1,
          savedFilters: [
            { id: '1', page: 'alerts', name: 'Critical', search: 'state=firing', createdAt: 1 },
            { id: '2', page: 'alerts', name: 'Disk', search: 'q=disk', createdAt: 2 },
            { id: '3', page: 'logs', name: 'Boot', search: 'level=error', createdAt: 3 },
          ],
        })
      );
    const edit = (name: string) => {
      fireEvent.click(within(row(name)).getByRole('button', { name: `Rename ${name}` }));
      return screen.getByRole('textbox', { name: `Name of ${name}` });
    };
    const stored = () =>
      JSON.parse(localStorage.getItem('bbui.preferences') ?? '{}').savedFilters as {
        id: string;
        name: string;
        page: string;
        search: string;
        createdAt: number;
      }[];

    it('turns the name into a field; Enter saves it, trimmed', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      expect(field).toHaveFocus();
      expect(field).toHaveValue('Disk');
      expect(field).toHaveAttribute('maxlength', '60');
      fireEvent.change(field, { target: { value: '  Full disks  ' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Full disks","Boot"]');
      expect(stored()[1]).toEqual({
        id: '2',
        page: 'alerts',
        name: 'Full disks',
        search: 'q=disk',
        createdAt: 2,
      });
      expect(within(row('Full disks')).getByRole('button', { name: /^Rename/ })).toHaveFocus();
    });

    it('blur saves', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: 'Disks' } });
      fireEvent.blur(field);
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disks","Boot"]');
    });

    it('a blur because the window lost the focus keeps the field open and saves nothing', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: 'Dis' } });
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      fireEvent.blur(field);
      expect(screen.getByRole('textbox', { name: 'Name of Disk' })).toHaveValue('Dis');
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
    });

    it('Escape cancels and gives the focus back to Rename', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: 'Other' } });
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
      expect(within(row('Disk')).getByRole('button', { name: /^Rename/ })).toHaveFocus();
    });

    it('a duplicate keeps the field open with the reason', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: 'critical' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('textbox', { name: 'Name of Disk' })).toBeInTheDocument();
      expect(screen.getByText('This name is already used')).toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
    });

    it('a blank name keeps the field open with the reason', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: '   ' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('textbox', { name: 'Name of Disk' })).toBeInTheDocument();
      expect(screen.getByText('Enter a name')).toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
    });

    it.each([
      ['a duplicate', 'critical', 'This name is already used'],
      ['a blank name', '   ', 'Enter a name'],
    ])('a blur on %s keeps the field open with the reason', (_, typed, reason) => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.blur(field);
      expect(screen.getByRole('textbox', { name: 'Name of Disk' })).toHaveValue(typed);
      expect(screen.getByText(reason)).toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
    });

    it('Escape after a refused name gives back the old name', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      const field = edit('Disk');
      fireEvent.change(field, { target: { value: 'Critical' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name of Disk' }), { key: 'Escape' });
      expect(screen.queryByText('This name is already used')).not.toBeInTheDocument();
      expect(screen.getByTestId('saved')).toHaveTextContent('["Critical","Disk","Boot"]');
      expect(within(row('Disk')).getByRole('button', { name: /^Rename/ })).toHaveFocus();
    });

    it('renaming to its own name in another case, or to a name of another page, is accepted', () => {
      seedTwo();
      show('operator', '/profile?tab=saved-filters');
      fireEvent.change(edit('Critical'), { target: { value: 'critical' } });
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
      expect(screen.getByTestId('saved')).toHaveTextContent('["critical","Disk","Boot"]');
      fireEvent.change(edit('Disk'), { target: { value: 'Boot' } });
      fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
      expect(screen.getByTestId('saved')).toHaveTextContent('["critical","Boot","Boot"]');
      expect(stored().map((f) => [f.id, f.page, f.search, f.createdAt])).toEqual([
        ['1', 'alerts', 'state=firing', 1],
        ['2', 'alerts', 'q=disk', 2],
        ['3', 'logs', 'level=error', 3],
      ]);
    });
  });

  it('Account shows the uploader, the username jdoe read only, and the roles', () => {
    show('admin', '/profile?tab=account');
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-crop-to', '128');
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-max-size-mb', '2');
    expect(screen.getByText('jdoe')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Username/ })).toBeNull();
    for (const name of ['Viewer', 'Operator', 'Admin']) {
      expect(screen.getByRole('radio', { name })).toBeInTheDocument();
    }
    expect(
      screen.getByText('Set by an admin. Demo only: switch it here to see what each role sees.')
    ).toBeInTheDocument();
  });

  it("the role control is the role menu's: switching it here changes the role", () => {
    show('admin', '/profile?tab=account', true);
    expect(screen.getByTestId('role')).toHaveTextContent('operator');
    expect(screen.getByRole('radio', { name: 'Operator' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Viewer' }));
    expect(screen.getByTestId('role')).toHaveTextContent('viewer');
    expect(screen.getByRole('radio', { name: 'Viewer' })).toBeChecked();
  });

  it('a cropped photo is stored under bbui.avatar', () => {
    show('admin', '/profile?tab=account');
    fireEvent.click(screen.getByRole('button', { name: 'crop a photo' }));
    expect(localStorage.getItem(AVATAR_KEY)).toBe('data:image/png;base64,NEW');
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-src', 'data:image/png;base64,NEW');
  });

  it('the Account card says who, what and which role, with the role named next to its switch', () => {
    show('operator', '/profile?tab=account');
    const card = screen.getByRole('heading', { name: 'Account', level: 2 }).closest('section')!;
    expect(card).toHaveTextContent('Your name, your photo and your role');
    expect(within(card).queryByText('Photo')).toBeNull();
    expect(
      within(card).getByText('Shown in the top bar and in the audit of the actions')
    ).toBeInTheDocument();
    const role = within(card).getByRole('radiogroup');
    expect(role.parentElement).toHaveTextContent(/^Operator/);
  });

  it('Remove deletes bbui.avatar', () => {
    localStorage.setItem(AVATAR_KEY, 'data:image/png;base64,OLD');
    show('admin', '/profile?tab=account');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(localStorage.getItem(AVATAR_KEY)).toBeNull();
  });

  it('a storage error on Remove shows a toast and keeps the photo', () => {
    localStorage.setItem(AVATAR_KEY, 'data:image/png;base64,OLD');
    show('admin', '/profile?tab=account');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(toast.error).toHaveBeenCalledWith('The photo could not be removed in this browser');
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-src', 'data:image/png;base64,OLD');
  });

  it('a storage error on save shows a toast and keeps the old photo', () => {
    localStorage.setItem(AVATAR_KEY, 'data:image/png;base64,OLD');
    show('admin', '/profile?tab=account');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    fireEvent.click(screen.getByRole('button', { name: 'crop a photo' }));
    expect(toast.error).toHaveBeenCalledWith('The photo could not be saved in this browser');
    expect(screen.getByTestId('uploader')).toHaveAttribute('data-src', 'data:image/png;base64,OLD');
  });

  it('the role switch with an unsaved own style asks first', () => {
    show('admin', '/profile?tab=node-map', true);
    fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^Account/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Viewer' }));
    expect(asked()).not.toBeNull();
    expect(screen.getByTestId('role')).toHaveTextContent('operator');
  });
});

describe('the Browser data tab', () => {
  const PATH = '/profile?tab=browser-data';
  const DEFAULTS = JSON.stringify(DEFAULT_APPEARANCE);
  const seed = () => {
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({
        version: 1,
        times: 'utc',
        notifications: { browser: false, sound: true, from: 'warning', group: false },
        keyboard: { single: false },
        charts: { defaultRange: '30m' },
        savedFilters: [
          { id: '1', page: 'alerts', name: 'Disk', search: 'state=firing&q=disk', createdAt: 1 },
        ],
        whatHappened: 'actions',
        news: 'banner',
        nodeMapStyle: { preset: 'colorblind', states: { power: { on: { intent: 'violet' } } } },
      })
    );
    localStorage.setItem(
      'bbui.appearance',
      JSON.stringify({ ...DEFAULT_APPEARANCE, accent: 'red' })
    );
    localStorage.setItem(AVATAR_KEY, 'data:image/png;base64,OLD');
    localStorage.setItem('bbui.notified', '{"a":1}');
    localStorage.setItem('bbui.slurm.partitionsLayout', 'table');
    localStorage.setItem('bbui.config', '{"x":1}');
  };
  const ask = (title: string) => screen.getByRole('alertdialog', { name: title });

  it('Reset my preferences asks first, then restores the preferences and the appearance, and keeps the saved filters and the photo', () => {
    seed();
    show('admin', PATH);
    expect(JSON.parse(localStorage.getItem('bbui.preferences')!).nodeMapStyle).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reset my preferences' }));
    // Asking changes nothing.
    expect(screen.getByTestId('times')).toHaveTextContent('utc');
    fireEvent.click(within(ask('Reset your preferences?')).getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('times')).toHaveTextContent('local');
    expect(screen.getByTestId('keyboard')).toHaveTextContent('{"single":true}');
    expect(screen.getByTestId('notif')).toHaveTextContent(
      '{"browser":false,"sound":false,"from":"critical","group":true}'
    );
    const stored = JSON.parse(localStorage.getItem('bbui.preferences')!);
    expect(stored.whatHappened).toBe('all');
    expect(stored.news).toBe('counter');
    expect(stored.nodeMapStyle).toBeNull();
    expect(stored.charts).toEqual(DEFAULT_PREFERENCES.charts);
    expect(localStorage.getItem('bbui.appearance')).toBe(DEFAULTS);
    expect(screen.getByTestId('saved')).toHaveTextContent('["Disk"]');
    expect(localStorage.getItem(AVATAR_KEY)).toBe('data:image/png;base64,OLD');
    expect(toast.success).toHaveBeenCalledWith('Preferences back to their defaults');
  });

  it('says that the place of the news goes back too', () => {
    show('admin', PATH);
    expect(screen.getByText(/^Times, notifications, /)).toHaveTextContent(
      'what the Overview lists, where the news shows, appearance and node map style go back'
    );
  });

  it('Reset with an unsaved own style drops the draft and its dot', () => {
    show('admin', '/profile?tab=node-map');
    fireEvent.click(screen.getByRole('radio', { name: /^My own style/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^Browser data/ }));
    expect(screen.getByRole('tab', { name: /^Node map\s?Unsaved changes$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset my preferences' }));
    fireEvent.click(within(ask('Reset your preferences?')).getByRole('button', { name: 'Reset' }));
    expect(screen.queryByRole('tab', { name: /Unsaved changes/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Node map' }));
    expect(screen.getByRole('radio', { name: /^My own style/ })).not.toBeChecked();
  });

  it('Reset with a saved own style and an open draft drops the draft and its dot, and checks Site style', () => {
    // A preset pick with edited looks asks first: save an own style with none, so the pick is direct.
    localStorage.setItem(
      'bbui.preferences',
      JSON.stringify({ version: 1, nodeMapStyle: { preset: 'colorblind', states: {} } })
    );
    show('admin', '/profile?tab=node-map');
    expect(screen.getByRole('radio', { name: /^My own style/ })).toBeChecked();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Preset' })).getByRole('radio', {
        name: /High contrast/,
      })
    );
    fireEvent.click(screen.getByRole('tab', { name: /^Browser data/ }));
    expect(screen.getByRole('tab', { name: /^Node map\s?Unsaved changes$/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset my preferences' }));
    fireEvent.click(within(ask('Reset your preferences?')).getByRole('button', { name: 'Reset' }));
    expect(screen.queryByRole('tab', { name: /Unsaved changes/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Node map' }));
    expect(screen.getByRole('radio', { name: /^Site style/ })).toBeChecked();
  });

  it('Clear says it forgets which alerts were notified, not that they are notified again', () => {
    show('admin', PATH);
    fireEvent.click(screen.getByRole('button', { name: 'Clear browser data' }));
    const message = ask('Clear the browser data?').textContent ?? '';
    expect(message).toContain('Forgets which alerts were already notified');
    expect(message).not.toContain('notified again');
    expect(message).toContain(
      'and the views chosen for the maps and the lists. The site config stays.'
    );
    expect(document.body.textContent).toContain(
      'Forgets the alerts already notified and the views chosen for the maps and the lists.'
    );
  });

  it('Clear browser data asks first, then removes what the UI wrote for itself, and keeps the config', () => {
    seed();
    for (const key of CHOICE_KEYS) localStorage.setItem(key, '{}');
    show('admin', PATH);
    fireEvent.click(screen.getByRole('button', { name: 'Clear browser data' }));
    expect(localStorage.getItem('bbui.notified')).not.toBeNull();
    fireEvent.click(within(ask('Clear the browser data?')).getByRole('button', { name: 'Clear' }));
    expect(localStorage.getItem('bbui.notified')).toBeNull();
    for (const key of CHOICE_KEYS) expect(localStorage.getItem(key)).toBeNull();
    expect(JSON.parse(localStorage.getItem('bbui.preferences')!).news).toBe('banner');
    expect(localStorage.getItem('bbui.config')).toBe('{"x":1}');
    expect(toast.success).toHaveBeenCalledWith('Browser data cleared');
  });

  it('a storage error while clearing shows an error toast, not the success one', () => {
    seed();
    show('admin', PATH);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Clear browser data' }));
    fireEvent.click(within(ask('Clear the browser data?')).getByRole('button', { name: 'Clear' }));
    expect(toast.error).toHaveBeenCalledWith('The browser data could not be cleared');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([
    ['Reset my preferences', 'Reset your preferences?'],
    ['Clear browser data', 'Clear the browser data?'],
  ])('Cancel on %s changes nothing', (button, title) => {
    seed();
    show('admin', PATH);
    // The provider normalizes what it loads: compare with what it holds once shown.
    const before = { ...localStorage };
    fireEvent.click(screen.getByRole('button', { name: button }));
    fireEvent.click(within(ask(title)).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog', { name: title })).toBeNull();
    expect({ ...localStorage }).toEqual(before);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
