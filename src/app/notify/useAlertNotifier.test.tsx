import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asRuleAlert, readsAt } from '../../data/fixtures/snapshot';
import type { Alert, Notification, Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import type { Director } from '../../sim/director';
import { DEFAULT_APPEARANCE } from '../appearance';
import { DirectorProvider } from '../directorContext';
import { DEFAULT_PREFERENCES, type NotificationPrefs } from '../preferences';
import { PreferencesContext } from '../preferencesContext';
import { describeBurst, notifiedKey } from './burst';
import { loadNotified, rememberNotified } from './memory';
import { playAlertSound, unlockSoundOnGesture } from './sound';
import { notificationSupport, showNotification, useAlertNotifier } from './useAlertNotifier';

const stopListening = vi.hoisted(() => vi.fn());
vi.mock('./sound', () => ({
  playAlertSound: vi.fn(),
  unlockSoundOnGesture: vi.fn(() => stopListening),
}));

// The browser's Notification, as far as the hook uses it: what each one was built with, its click
// and its close.
class FakeNotification {
  static permission: NotificationPermission = 'granted';
  static sent: FakeNotification[] = [];
  title: string;
  options: NotificationOptions;
  onclick: (() => void) | null = null;
  close = vi.fn();

  constructor(title: string, options: NotificationOptions = {}) {
    this.title = title;
    this.options = options;
    FakeNotification.sent.push(this);
  }
}

const sent = () => FakeNotification.sent;

// The simulator gives the hosts; the tests give the alerts. Alerts on hosts of one rack, so a
// burst of them is named after it.
const SIM = createSimulatorSource();
const BASE = SIM.getSnapshot();
const RACK = BASE.hosts[0].rack;
const RACKED = BASE.hosts.filter((h) => h.rack === RACK);
const HOSTS = new Map(BASE.hosts.map((h) => [h.name, h]));

const alert = (i: number, over: Partial<Alert> = {}): Alert => ({
  fp: `fp${i}`,
  name: 'NodeDown',
  severity: 'critical',
  host: RACKED[i].name,
  summary: '',
  since: 1_000 + i,
  state: 'firing',
  labels: { alertname: 'NodeDown', host: RACKED[i].name },
  ...over,
});

let visibility: DocumentVisibilityState;

function Notifier() {
  useAlertNotifier();
  return null;
}

function Where() {
  const { pathname, search } = useLocation();
  return <output aria-label="location">{pathname + search}</output>;
}

/**
 * The hook on a snapshot whose alerts the test sets, with both switches on unless `prefs` says
 * otherwise. `tabs` mounts that many notifiers on the same alerts and storage, as open tabs are.
 * With `answered` false, the alerts have not answered yet: `answer` brings their first answer.
 * With `restarting`, Alertmanager has none of `initial` yet.
 */
function setup({
  prefs = {},
  initial = [],
  tabs = 1,
  director = SIM.director,
  answered = true,
  restarting = false,
}: {
  prefs?: Partial<NotificationPrefs>;
  initial?: Alert[];
  tabs?: number;
  director?: Director;
  answered?: boolean;
  restarting?: boolean;
} = {}) {
  const listeners = new Set<() => void>();
  const reads = answered ? BASE.reads : readsAt(null);
  // Prometheus fires what Alertmanager has, unless a test says otherwise.
  const firing = (alerts: Alert[]) => ({ alerts, ruleAlerts: alerts.map(asRuleAlert) });
  let snapshot: Snapshot = { ...BASE, reads, ...firing(initial) };
  if (restarting) snapshot = { ...snapshot, alerts: [] };
  // Each change is a later answer of both.
  let answers = 0;
  const later = () => {
    const read = { asOf: BASE.now + ++answers, failure: null };
    return { reads: { ...snapshot.reads, alerts: read, pending: read } };
  };
  const source: DataSource = {
    ...SIM,
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const tree = (over: Partial<NotificationPrefs>) => (
    <DataSourceProvider source={source}>
      <PreferencesContext
        value={{
          preferences: {
            ...DEFAULT_PREFERENCES,
            notifications: {
              ...DEFAULT_PREFERENCES.notifications,
              browser: true,
              sound: true,
              ...over,
            },
          },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <DirectorProvider director={director}>
          <MemoryRouter>
            {Array.from({ length: tabs }, (_, i) => (
              <Notifier key={i} />
            ))}
            <Where />
          </MemoryRouter>
        </DirectorProvider>
      </PreferencesContext>
    </DataSourceProvider>
  );
  const view = render(tree(prefs));
  return {
    /** The snapshot now holds `alerts` as well. */
    fire: (...alerts: Alert[]) =>
      act(() => {
        snapshot = { ...snapshot, ...later(), ...firing([...alerts, ...snapshot.alerts]) };
        listeners.forEach((l) => l());
      }),
    /** The alerts of the snapshot are replaced by `alerts`. */
    become: (...alerts: Alert[]) =>
      act(() => {
        snapshot = { ...snapshot, ...later(), ...firing(alerts) };
        listeners.forEach((l) => l());
      }),
    /** Alertmanager answers `alerts` at `at`, and Prometheus still fires what it did. */
    alertmanager: (at: number, ...alerts: Alert[]) =>
      act(() => {
        const read = { asOf: at, failure: null };
        snapshot = { ...snapshot, alerts, reads: { ...snapshot.reads, alerts: read } };
        listeners.forEach((l) => l());
      }),
    /** Alertmanager and Prometheus both answer `alerts` at `at`. */
    both: (at: number, ...alerts: Alert[]) =>
      act(() => {
        const read = { asOf: at, failure: null };
        const reads = { ...snapshot.reads, alerts: read, pending: read };
        snapshot = { ...snapshot, reads, ...firing(alerts) };
        listeners.forEach((l) => l());
      }),
    /** The bell has these lines. */
    tell: (...notifications: Notification[]) =>
      act(() => {
        snapshot = { ...snapshot, ...later(), notifications };
        listeners.forEach((l) => l());
      }),
    answer: (...alerts: Alert[]) =>
      act(() => {
        snapshot = { ...snapshot, reads: BASE.reads, ...firing(alerts) };
        listeners.forEach((l) => l());
      }),
    wait: (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      }),
    setPrefs: (over: Partial<NotificationPrefs>) => view.rerender(tree(over)),
    unmount: view.unmount,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  FakeNotification.sent = [];
  FakeNotification.permission = 'granted';
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('isSecureContext', true);
  visibility = 'hidden';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'visibilityState');
  localStorage.clear();
});

describe('useAlertNotifier', () => {
  it('a service that stops answering has its line in the bell, and neither sound nor notification', () => {
    const { tell, fire, wait } = setup();
    tell({
      id: 'notification/1',
      ts: BASE.now,
      kind: 'service',
      tone: 'err',
      title: 'Prometheus does not answer',
      body: '',
      job: null,
      service: { ids: ['prometheus'], state: 'silent' },
      count: 0,
      href: '/',
    });
    wait(60_000);
    expect(sent()).toEqual([]);
    expect(playAlertSound).not.toHaveBeenCalled();
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(1);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
  });

  it('alerts present at mount notify nothing', () => {
    const { become, wait } = setup({ initial: [alert(0), alert(1)] });
    // A later snapshot with the same alerts: still nothing new.
    become(alert(0), alert(1));
    wait(20_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
  });

  it('alerts of the first answer notify nothing, and the next one does', () => {
    const { answer, fire, wait } = setup({ answered: false });
    wait(3_000);
    answer(...[0, 1, 2, 3, 4].map((i) => alert(i)));
    wait(20_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();

    fire(alert(5));
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[5].name}`]);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
  });

  it('new alerts within 10 s give one notification when the window closes', () => {
    const { fire, wait } = setup();
    fire(alert(0));
    wait(4_000);
    fire(alert(1), alert(2));
    wait(5_999);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();

    wait(1);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].title).toBe(`3 alerts on rack ${RACK}`);
    expect(sent()[0].options.body).toBe('3 critical');
    expect(vi.mocked(playAlertSound).mock.calls).toEqual([['critical', 0]]);
    expect(loadNotified(Date.now())).toEqual(
      new Set([alert(0), alert(1), alert(2)].map(notifiedKey))
    );

    // The window is closed: the next alert opens a new one.
    fire(alert(3, { severity: 'warning' }), alert(4));
    wait(9_999);
    expect(sent()).toHaveLength(1);
    wait(1);
    expect(sent()).toHaveLength(2);
    expect(sent()[1].title).toBe(`NodeDown on ${RACKED[4].name}`);
  });

  it('an alert that resolves before the window closes is left out; a window whose alerts all resolved sends nothing', () => {
    const { fire, become, wait } = setup();
    fire(alert(0), alert(1), alert(2));
    wait(4_000);
    // One no longer firing (silenced): the window names the third only.
    become(alert(1, { state: 'silenced' }), alert(2));
    wait(6_000);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].title).toBe(`NodeDown on ${RACKED[2].name}`);
    expect(vi.mocked(playAlertSound).mock.calls).toEqual([['critical', 0]]);

    // A second window whose alerts are all gone: no notification, no sound, but they are remembered.
    fire(alert(3), alert(4));
    wait(2_000);
    become();
    wait(8_000);
    expect(sent()).toHaveLength(1);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
    expect(loadNotified(Date.now())).toEqual(
      new Set([0, 1, 2, 3, 4].map((i) => notifiedKey(alert(i))))
    );
  });

  it('a restart of Alertmanager notifies nothing again, whatever the start times it brings back', () => {
    const { fire, alertmanager, wait } = setup({ initial: [alert(0), alert(1)] });
    fire(alert(2));
    wait(10_000);
    expect(sent()).toHaveLength(1);

    alertmanager(BASE.now + 10_000);
    wait(10_000);
    // Prometheus had restarted since: it dates its alerts later than Alertmanager did.
    const later = { since: BASE.now - 60_000 };
    alertmanager(BASE.now + 20_000, alert(0), alert(1, later), alert(2, later));
    wait(20_000);
    expect(sent()).toHaveLength(1);
    expect(playAlertSound).toHaveBeenCalledTimes(1);

    // One that did resolve, then fired again.
    alertmanager(BASE.now + 30_000, alert(0), alert(1, later));
    alertmanager(
      BASE.now + 60_000,
      alert(0),
      alert(1, later),
      alert(2, { since: BASE.now + 50_000 })
    );
    wait(10_000);
    expect(sent()).toHaveLength(2);
    expect(sent()[1].title).toBe(`NodeDown on ${RACKED[2].name}`);
  });

  it('an inhibited alert that comes back from a restart before its inhibitor notifies nothing', () => {
    const bmc = alert(1, { name: 'NodeBMCUnreachable' });
    const held: Alert = { ...bmc, state: 'inhibited', inhibitedBy: ['fp0'] };
    const { both, alertmanager, wait } = setup({ initial: [alert(0), held] });
    alertmanager(BASE.now + 10_000);
    alertmanager(BASE.now + 20_000, bmc);
    wait(10_000);
    alertmanager(BASE.now + 30_000, alert(0), held);
    wait(20_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();

    // The inhibitor resolves: Prometheus fires it no more.
    alertmanager(BASE.now + 40_000, bmc);
    wait(20_000);
    expect(sent()).toHaveLength(0);
    both(BASE.now + 60_000, bmc);
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeBMCUnreachable on ${RACKED[1].name}`]);
  });

  it('a page opened while Alertmanager restarts notifies nothing of what comes back', () => {
    const { alertmanager, wait } = setup({ initial: [alert(0), alert(1)], restarting: true });
    alertmanager(BASE.now + 10_000, alert(0));
    wait(10_000);
    alertmanager(BASE.now + 20_000, alert(0), alert(1));
    wait(20_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();

    // One that an inhibition hides, then releases, is notified.
    const held: Alert = { ...alert(1), state: 'inhibited', inhibitedBy: ['fp0'] };
    alertmanager(BASE.now + 30_000, alert(0), held);
    alertmanager(BASE.now + 40_000, alert(0), alert(1));
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[1].name}`]);
  });

  it('an alert whose window closes while Alertmanager restarts is notified', () => {
    const { fire, alertmanager, wait } = setup();
    fire(alert(0));
    wait(4_000);
    alertmanager(BASE.now + 5_000);
    wait(6_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[0].name}`]);
    alertmanager(BASE.now + 15_000, alert(0));
    wait(20_000);
    expect(sent()).toHaveLength(1);
  });

  it('a new run of the demo notifies nothing of the alerts it brings, and drops the open window', () => {
    // The Director's step back: the same alerts again, dated anew, in another world.
    const listeners = new Set<() => void>();
    let start = 1;
    const director: Director = {
      ...SIM.director,
      runStart: () => start,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const { fire, become, wait } = setup({ initial: [alert(0)], director });
    fire(alert(1));
    wait(4_000);
    act(() => {
      start = 2;
      listeners.forEach((l) => l());
      become(alert(0, { since: 5_000 }), alert(1, { since: 5_000 }));
    });
    wait(20_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
    // An alert that fires after it is news.
    fire(alert(2));
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[2].name}`]);
  });

  it('with group off each alert notifies at once', () => {
    const { fire } = setup({ prefs: { group: false } });
    fire(alert(0), alert(1, { severity: 'warning' }), alert(2));
    expect(sent().map((n) => n.title)).toEqual([
      `NodeDown on ${RACKED[0].name}`,
      `NodeDown on ${RACKED[2].name}`,
    ]);
    // One sound after the other, not stacked into one loud tone.
    expect(vi.mocked(playAlertSound).mock.calls).toEqual([
      ['critical', 0],
      ['critical', 0.6],
    ]);
    fire(alert(3));
    expect(sent()).toHaveLength(3);
    // A new send starts its sounds from now again.
    expect(vi.mocked(playAlertSound).mock.calls[2]).toEqual(['critical', 0]);
    expect(loadNotified(Date.now())).toEqual(
      new Set([alert(0), alert(2), alert(3)].map(notifiedKey))
    );
  });

  it('with group off one send plays five sounds at most, each with its own severity', () => {
    const { fire } = setup({ prefs: { group: false, from: 'warning' } });
    const alerts = Array.from({ length: 7 }, (_, i) =>
      alert(i, { severity: i === 1 ? 'warning' : 'critical' })
    );
    fire(...alerts);
    expect(sent()).toHaveLength(7);
    expect(vi.mocked(playAlertSound).mock.calls).toEqual([
      ['critical', 0],
      ['warning', 0.6],
      ['critical', 1.2],
      ['critical', 1.8],
      ['critical', 2.4],
    ]);
  });

  it('with the browser switch off only the sound goes out', () => {
    const { fire, wait } = setup({ prefs: { browser: false } });
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
  });

  it('with the sound switch off only the notification goes out', () => {
    const { fire, wait } = setup({ prefs: { sound: false } });
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(1);
    expect(playAlertSound).not.toHaveBeenCalled();
  });

  it('a visible tab gets the sound but no notification', () => {
    visibility = 'visible';
    const { fire, wait } = setup();
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
    // Heard is notified: a reload or another tab does not say it again.
    expect(loadNotified(Date.now())).toEqual(new Set([notifiedKey(alert(0))]));
  });

  it('a tab that turns visible before the window closes gets no notification', () => {
    const { fire, wait } = setup();
    fire(alert(0));
    wait(5_000);
    visibility = 'visible';
    wait(5_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
  });

  it('a tab hidden only when the window closes gets the notification', () => {
    visibility = 'visible';
    const { fire, wait } = setup();
    fire(alert(0));
    wait(5_000);
    visibility = 'hidden';
    wait(5_000);
    expect(sent()).toHaveLength(1);
  });

  it('the notification carries the burst tag', () => {
    const burst = [alert(0), alert(1), alert(2)];
    const { fire, wait } = setup();
    fire(...burst);
    wait(10_000);
    expect(sent()).toHaveLength(1);
    expect(sent()[0].options.tag).toBe(describeBurst(burst, HOSTS).tag);
  });

  it('two tabs send the same tag, so the browser shows one notification', () => {
    const { fire, wait } = setup({ tabs: 2 });
    fire(alert(1), alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(2);
    expect(sent()[0].options.tag).toBe(sent()[1].options.tag);
  });

  it('below the threshold nothing happens', () => {
    const { fire, wait } = setup();
    fire(
      alert(0, { severity: 'warning' }),
      alert(1, { severity: 'info' }),
      alert(2, { state: 'pending' }),
      alert(3, { state: 'silenced' }),
      alert(4, { state: 'inhibited' })
    );
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
    expect(localStorage.getItem('bbui.notified')).toBeNull();
  });

  it('from warning, a warning notifies', () => {
    const { fire, wait } = setup({ prefs: { from: 'warning' } });
    fire(alert(0, { severity: 'warning' }));
    wait(10_000);
    expect(sent()).toHaveLength(1);
    expect(playAlertSound).toHaveBeenCalledWith('warning', 0);
  });

  it('an alert already in bbui.notified does not notify again', () => {
    rememberNotified([notifiedKey(alert(0))], Date.now());
    const { fire, wait } = setup();
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
  });

  it('a click focuses the window and opens the detail of a single alert', () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    const { fire, wait } = setup();
    fire(alert(0));
    wait(10_000);
    expect(screen.getByLabelText('location')).toHaveTextContent(/^\/$/);
    act(() => sent()[0].onclick?.());
    expect(focus).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('location').textContent).toBe('/alerts?alert=fp0');
    expect(sent()[0].close).toHaveBeenCalledTimes(1);
  });

  it('a click on a burst with no shared label opens the list', () => {
    vi.spyOn(window, 'focus').mockImplementation(() => {});
    const { fire, wait } = setup();
    fire(alert(0, { host: null }), alert(1, { host: null }));
    wait(10_000);
    act(() => sent()[0].onclick?.());
    expect(screen.getByLabelText('location').textContent).toBe('/alerts');
  });

  it('a click on a burst that shares a rack opens the alerts of that rack', () => {
    vi.spyOn(window, 'focus').mockImplementation(() => {});
    const { fire, wait } = setup();
    fire(alert(0), alert(1), alert(2));
    wait(10_000);
    expect(sent()[0].title).toBe(`3 alerts on rack ${RACK}`);
    act(() => sent()[0].onclick?.());
    expect(screen.getByLabelText('location').textContent).toBe(`/alerts?rack=${RACK}`);
  });

  it('without the permission only the sound goes out', () => {
    FakeNotification.permission = 'denied';
    const { fire, wait } = setup();
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).toHaveBeenCalledTimes(1);
  });

  it('a browser that refuses to build a notification still plays every sound', () => {
    // Chrome on Android grants the permission but builds notifications from a service worker only.
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted';
        constructor() {
          throw new TypeError('Illegal constructor');
        }
      }
    );
    const { fire } = setup({ prefs: { group: false } });
    fire(alert(0), alert(1));
    expect(playAlertSound).toHaveBeenCalledTimes(2);
  });

  it('a browser that cannot build a notification is reported unsupported from then on', () => {
    class Illegal {
      static permission = 'granted';
      constructor() {
        throw new TypeError('Illegal constructor');
      }
    }
    vi.stubGlobal('Notification', Illegal);
    expect(notificationSupport()).toBe('granted');
    expect(showNotification('t', 'b', 'tag', () => {})).toBe(false);
    expect(notificationSupport()).toBe('unsupported');
    // A browser that builds them is not told otherwise by that one.
    vi.stubGlobal('Notification', FakeNotification);
    expect(showNotification('t', 'b', 'tag', () => {})).toBe(true);
    expect(notificationSupport()).toBe('granted');
  });

  it('with both switches off nothing runs', () => {
    const { fire, wait } = setup({ prefs: { browser: false, sound: false } });
    fire(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
    expect(unlockSoundOnGesture).not.toHaveBeenCalled();
    expect(localStorage.getItem('bbui.notified')).toBeNull();
  });

  it('turning a switch on does not notify what already fires', () => {
    const { fire, wait, setPrefs } = setup({ prefs: { browser: false, sound: false } });
    fire(alert(0));
    setPrefs({ browser: true, sound: false });
    fire(alert(1));
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[1].name}`]);
  });

  it('turning both switches off drops the open window', () => {
    const { fire, wait, setPrefs } = setup();
    fire(alert(0));
    setPrefs({ browser: false, sound: false });
    // On again before the window would have closed: the alert is old news by now.
    setPrefs({});
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
  });

  it('a warning that fired below the threshold stays quiet when the threshold widens', () => {
    const { fire, wait, setPrefs } = setup();
    fire(alert(0, { severity: 'warning' }));
    setPrefs({ from: 'warning' });
    fire(alert(1, { severity: 'warning' }));
    wait(10_000);
    expect(sent().map((n) => n.title)).toEqual([`NodeDown on ${RACKED[1].name}`]);
  });

  it('a silenced alert notifies when its silence ends', () => {
    const { become, wait } = setup({ initial: [alert(0, { state: 'silenced' })] });
    become(alert(0));
    wait(10_000);
    expect(sent()).toHaveLength(1);
  });

  it('the timers are cleared on unmount', () => {
    const { fire, wait, unmount } = setup();
    fire(alert(0));
    unmount();
    wait(10_000);
    expect(sent()).toHaveLength(0);
    expect(playAlertSound).not.toHaveBeenCalled();
  });

  it('while the sound is on, the page waits for the gesture that starts it', () => {
    const { setPrefs, unmount } = setup();
    expect(unlockSoundOnGesture).toHaveBeenCalledTimes(1);
    setPrefs({ sound: false });
    expect(stopListening).toHaveBeenCalledTimes(1);
    setPrefs({ sound: true });
    unmount();
    expect(unlockSoundOnGesture).toHaveBeenCalledTimes(2);
    expect(stopListening).toHaveBeenCalledTimes(2);
  });

  it('with the sound off the page does not wait for a gesture', () => {
    setup({ prefs: { sound: false } });
    expect(unlockSoundOnGesture).not.toHaveBeenCalled();
  });
});

describe('notificationSupport', () => {
  it('passes the permission through in a secure context', () => {
    for (const permission of ['granted', 'denied', 'default'] as const) {
      FakeNotification.permission = permission;
      expect(notificationSupport()).toBe(permission);
    }
  });

  it('says HTTPS is needed outside a secure context', () => {
    vi.stubGlobal('isSecureContext', false);
    expect(notificationSupport()).toBe('needs-https');
  });

  it('is unsupported without the Notification API', () => {
    vi.stubGlobal('Notification', undefined);
    expect(notificationSupport()).toBe('unsupported');
  });
});
