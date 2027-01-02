import { LinkProvider, Modal, toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DirectorProvider } from '../app/directorContext';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../app/role';
import { BatchRunner } from '../components/actions/BatchRunner';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { NO_PART } from '../data/normalize/parts';
import { DataSourceProvider, type DataSource } from '../data/source';
import { filterInput, useGlobalShortcuts } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import { catchUp } from '../sim/drive';
import { createWorld } from '../sim/world';
import { freeLastTest } from '../test-free';
import { setWindowWidth } from '../test-window';
import type { Director } from '../sim/director';
import { Alerts } from './Alerts';
import type { Alert, Host, Snapshot } from '../data/model';
import * as operations from './operations/useOperations';
import { relatedAlerts } from './alerts/related';
import { SILENCE_COMMENT } from './alerts/useAlertActions';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

beforeEach(freeLastTest);
afterEach(() => vi.clearAllMocks());

function Where() {
  const { search, pathname } = useLocation();
  return (
    <>
      <output data-testid="search">{search}</output>
      <output data-testid="path">{pathname}</output>
    </>
  );
}

// What the Shell mounts: the page keys, next to the page's own.
function GlobalKeys() {
  useGlobalShortcuts(() => {});
  return null;
}

function Back() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate(-1)}>Back in history</button>;
}

// With a Director, the page is the demo's.
function renderAlerts(
  role: Role = 'operator',
  source: DataSource = createSimulatorSource(),
  url: string | string[] = '/',
  times: 'local' | 'utc' = 'local',
  director?: Director,
  user = 'jdoe'
) {
  const silence = vi.fn(source.act.silence);
  const expireSilence = vi.fn(source.act.expireSilence);
  const recordAction = vi.fn(source.store.recordAction);
  const spied = {
    ...source,
    act: { ...source.act, silence, expireSilence },
    store: { ...source.store, recordAction },
  } as DataSource;
  const entries = Array.isArray(url) ? url : [url];
  const page = (
    <DataSourceProvider source={spied}>
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <RoleContext value={roleValue({ user, role }, spied.can, () => {})}>
          <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <LinkProvider component={AppLink}>
              <BatchRunner>
                <Alerts />
              </BatchRunner>
              <Where />
              <Back />
              <GlobalKeys />
            </LinkProvider>
          </MemoryRouter>
        </RoleContext>
      </PreferencesContext>
    </DataSourceProvider>
  );
  render(director ? <DirectorProvider director={director}>{page}</DirectorProvider> : page);
  return { silence, expireSilence, recordAction, alerts: spied.getSnapshot().alerts };
}

// A silence of an alert for 2 h, as a test sets one up before the page renders.
const silenceFor2h = (source: DataSource, a: Alert) =>
  source.act.silence(
    {
      alertname: a.name,
      hosts: [a.host!],
      endsAt: source.getSnapshot().now + 2 * 3600e3,
      comment: 'checking',
    },
    'jdoe'
  );

// The group buttons: they say whether they are open.
// The Saved menu of the header is a popup button, not a group.
const notPopup = (b: HTMLElement) => !b.hasAttribute('aria-haspopup');
const collapsed = () => screen.queryAllByRole('button', { expanded: false }).filter(notPopup);
const groupButtons = () =>
  screen.getAllByRole('button', { expanded: true }).filter(notPopup).concat(collapsed());

describe('the alerts page', () => {
  it('groups the alerts by alertname, one foldable group each', () => {
    const { alerts } = renderAlerts();
    const names = new Set(alerts.map((a) => a.name));
    expect(names.size).toBeGreaterThan(0);
    expect(groupButtons()).toHaveLength(names.size);
    const headers = groupButtons().map((b) => b.textContent);
    for (const name of names) {
      expect(headers.filter((text) => text?.includes(name))).toHaveLength(1);
    }
    // The first group starts open, the others folded; a click folds the open one.
    const [first] = groupButtons();
    expect(first).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(first!);
    expect(first).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers inhibited among the states, and filters on it', () => {
    renderAlerts();
    const state = screen.getByRole('radiogroup', { name: 'State' });
    expect(
      within(state)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('aria-label') ?? r.textContent)
    ).toEqual(expect.arrayContaining(['All', 'Firing', 'Pending', 'Silenced', 'Inhibited']));
    fireEvent.click(within(state).getByRole('radio', { name: 'Inhibited' }));
    // The simulator's cluster has no inhibited alert at the start: nothing matches.
    expect(screen.getByText('No alert matches')).toBeInTheDocument();
  });

  it('filters on the severity chips and on the search', () => {
    const { alerts } = renderAlerts();
    const severities = new Set(alerts.map((a) => a.severity));
    expect(severities.has('critical')).toBe(true);
    const critical = screen.getByRole('button', { name: 'Critical', pressed: true });
    fireEvent.click(critical);
    expect(critical).toHaveAttribute('aria-pressed', 'false');
    const left = alerts.filter((a) => a.severity !== 'critical');
    const names = new Set(left.map((a) => a.name));
    expect(groupButtons()).toHaveLength(names.size);

    fireEvent.change(screen.getByLabelText('Filter alerts'), {
      target: { value: 'zz-no-such-host' },
    });
    expect(screen.getByText('No alert matches')).toBeInTheDocument();
  });

  it("silences as the session's user, and journals it", () => {
    const { silence, recordAction, alerts } = renderAlerts(
      'operator',
      undefined,
      undefined,
      undefined,
      undefined,
      'alice'
    );
    const target = alerts.find((a) => a.state === 'firing')!;
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getByRole('button', {
        name: `Silence 2 h: ${target.name} on ${target.host ?? 'all hosts'}`,
      })
    );
    expect(silence).toHaveBeenCalledWith(expect.anything(), 'alice');
    expect(recordAction).toHaveBeenCalledWith(expect.anything(), 'alice');
  });

  it('silences an alert for 2 h as jdoe and says so', () => {
    const { silence, alerts } = renderAlerts();
    const target = alerts.find((a) => a.state === 'firing')!;
    const label = `Silence 2 h: ${target.name} on ${target.host ?? 'all hosts'}`;
    // Its group may be folded: open every group.
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(silence).toHaveBeenCalledWith(
      expect.objectContaining({
        alertname: target.name,
        ...(target.host !== null && { hosts: [target.host] }),
      }),
      'jdoe'
    );
    expect(toast.success).toHaveBeenCalledWith(
      `Silence ${target.name}`,
      expect.objectContaining({ description: expect.stringContaining('2 h') })
    );
  });

  it('silences a host for 2 h, every alert of it', () => {
    const { silence, alerts } = renderAlerts();
    const target = alerts.find((a) => a.host !== null)!;
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getAllByRole('button', { name: `Silence host 2 h: ${target.host}` })[0]!
    );
    expect(silence).toHaveBeenCalledWith(
      { hosts: [target.host], endsAt: expect.any(Number), comment: SILENCE_COMMENT },
      'jdoe'
    );
    expect(toast.success).toHaveBeenCalledWith(
      `Silence ${target.host}`,
      expect.objectContaining({
        description: expect.stringContaining(`Every alert of ${target.host}`),
      })
    );
  });

  it('the one-click silence lasts 2 h and carries its comment', () => {
    const source = createSimulatorSource();
    const { silence, alerts } = renderAlerts('operator', source);
    const target = alerts.find((a) => a.state === 'firing' && a.host !== null)!;
    for (const b of collapsed()) fireEvent.click(b);
    const now = source.getSnapshot().now;
    fireEvent.click(
      screen.getByRole('button', { name: `Silence 2 h: ${target.name} on ${target.host}` })
    );
    const sent = {
      alertname: target.name,
      hosts: [target.host],
      endsAt: now + 2 * 3600e3,
      comment: SILENCE_COMMENT,
    };
    expect(silence).toHaveBeenCalledWith(sent, 'jdoe');
    const id = silence.mock.results[0]!.value as string;
    expect(source.getSnapshot().silences.find((s) => s.id === id)).toMatchObject({
      endsAt: sent.endsAt,
      comment: 'silenced from BlueBanquise UI',
      createdBy: 'jdoe',
    });
  });

  it('silencing an alert writes "Silence" in the journal', () => {
    const { recordAction, alerts } = renderAlerts();
    const target = alerts.find((a) => a.state === 'firing' && a.host !== null)!;
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getByRole('button', { name: `Silence 2 h: ${target.name} on ${target.host}` })
    );
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: [target.host], action: 'Silence', text: '' },
      'jdoe'
    );
  });

  it('silencing an alert with no host label records no host in the journal', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    change((all) => all.map((a, i) => (i === 0 ? { ...a, host: null } : a)));
    const target = source.getSnapshot().alerts[0]!;
    const { recordAction, silence } = renderAlerts('operator', source);
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getByRole('button', { name: `Silence 2 h: ${target.name} on all hosts` })
    );
    expect(recordAction).toHaveBeenCalledWith({ hosts: [], action: 'Silence', text: '' }, 'jdoe');
    // It names no host to Alertmanager either: the silence holds the alert wherever it fires.
    expect(silence.mock.calls[0]![0]).not.toHaveProperty('hosts');
  });

  it('silencing a host writes "Silence" on that host', () => {
    const { recordAction, alerts } = renderAlerts();
    const target = alerts.find((a) => a.host !== null)!;
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getAllByRole('button', { name: `Silence host 2 h: ${target.host}` })[0]!
    );
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: [target.host], action: 'Silence', text: '' },
      'jdoe'
    );
  });

  it('says why a silence was refused in a toast', () => {
    const source = createSimulatorSource();
    source.act.silence = () => {
      throw new Error('no matcher');
    };
    renderAlerts('operator', source);
    fireEvent.click(screen.getAllByRole('button', { name: /^Silence 2 h: / })[0]!);
    expect(toast.error).toHaveBeenCalled();
  });

  it('a silence the journal refuses holds, and the toast says it was not written to the journal', async () => {
    const source = createSimulatorSource();
    source.store.recordAction = () => Promise.reject(new Error('the store is read-only'));
    const { silence, alerts } = renderAlerts('operator', source);
    const target = alerts.find((a) => a.state === 'firing' && a.host !== null)!;
    for (const b of collapsed()) fireEvent.click(b);
    fireEvent.click(
      screen.getByRole('button', { name: `Silence 2 h: ${target.name} on ${target.host}` })
    );
    const id = silence.mock.results[0]!.value as string;
    expect(source.getSnapshot().silences.some((s) => s.id === id)).toBe(true);
    expect(toast.success).toHaveBeenCalledWith(`Silence ${target.name}`, expect.anything());
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not written to the journal', {
        description: 'the store is read-only',
      })
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('expires a silence from the Silences card', () => {
    const source = createSimulatorSource();
    const alert = source.getSnapshot().alerts.find((a) => a.state === 'firing')!;
    const id = silenceFor2h(source, alert);
    const { expireSilence } = renderAlerts('operator', source);
    fireEvent.click(screen.getByRole('button', { name: `Expire silence ${id}` }));
    expect(expireSilence).toHaveBeenCalledWith(id);
  });

  it('expiring a silence writes "Expire silence" in the journal', () => {
    const source = createSimulatorSource();
    const alert = source.getSnapshot().alerts.find((a) => a.state === 'firing')!;
    const id = silenceFor2h(source, alert);
    const { recordAction } = renderAlerts('operator', source);
    fireEvent.click(screen.getByRole('button', { name: `Expire silence ${id}` }));
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: [alert.host], action: 'Expire silence', text: '' },
      'jdoe'
    );
  });

  it('expiring a silence on host=~"c001|c002" names both hosts in the journal', () => {
    const source = createSimulatorSource();
    const id = source.act.silence(
      { hosts: ['c001', 'c002'], endsAt: source.getSnapshot().now + 3600e3, comment: 'c' },
      'jdoe'
    );
    const { recordAction } = renderAlerts('operator', source);
    fireEvent.click(screen.getByRole('button', { name: `Expire silence ${id}` }));
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: ['c001', 'c002'], action: 'Expire silence', text: '' },
      'jdoe'
    );
  });

  it.each([
    ['host!="c001"', { isEqual: false, isRegex: false, value: 'c001' }],
    ['host!~"c0.*"', { isEqual: false, isRegex: true, value: 'c0.*' }],
    // A host the inventory does not have: the journal would refuse it, so none is named.
    ['host="nope"', { isEqual: true, isRegex: false, value: 'nope' }],
  ])('expiring a silence on %s names no host in the journal', (_label, matcher) => {
    const base = createSimulatorSource();
    const id = base.act.silence(
      { hosts: ['c001'], endsAt: base.getSnapshot().now + 3600e3, comment: 'c' },
      'jdoe'
    );
    // The simulator makes `=` and `=~` matchers only: the same silence, read as a negative one.
    let last: { from: Snapshot; to: Snapshot } | null = null;
    const { recordAction } = renderAlerts('operator', {
      ...base,
      getSnapshot() {
        const from = base.getSnapshot();
        if (last?.from !== from) {
          const silences = from.silences.map((s) =>
            s.id === id ? { ...s, matchers: [{ name: 'host', ...matcher }] } : s
          );
          last = { from, to: { ...from, silences } };
        }
        return last.to;
      },
    });
    fireEvent.click(screen.getByRole('button', { name: `Expire silence ${id}` }));
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: [], action: 'Expire silence', text: '' },
      'jdoe'
    );
  });

  it('says why the Silences card is empty', () => {
    const base = createSimulatorSource();
    let last: { from: Snapshot; to: Snapshot } | null = null;
    renderAlerts('operator', {
      ...base,
      getSnapshot() {
        const from = base.getSnapshot();
        if (last?.from !== from) last = { from, to: { ...from, silences: [] } };
        return last.to;
      },
    });
    const card = within(screen.getByRole('region', { name: 'Silences' }));
    expect(card.getByText('No active silence')).toBeInTheDocument();
    expect(
      card.getByText('Silence an alert or its host from the list, and it shows here until it ends.')
    ).toBeInTheDocument();
  });

  it('gives a viewer the alerts and silences read-only: no Silence, no Expire', () => {
    const source = createSimulatorSource();
    const alert = source.getSnapshot().alerts.find((a) => a.state === 'firing')!;
    silenceFor2h(source, alert);
    renderAlerts('viewer', source);
    for (const b of collapsed()) fireEvent.click(b);
    expect(screen.getByRole('region', { name: 'Silences' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Silence / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Expire/ })).not.toBeInTheDocument();
  });

  it('gives a viewer what is silenced and until when, not by whom nor why', () => {
    const source = createSimulatorSource();
    const card = () => screen.getByRole('region', { name: 'Silences' });
    renderAlerts('operator', source);
    expect(card()).toHaveTextContent(/chrony rework on svc4 \(by akim\), ends in 4 hours/);
    cleanup();
    source.director.setIdentity({ user: 'akim', role: 'viewer' });
    renderAlerts('viewer', source);
    expect(card()).toHaveTextContent(/host="svc4"Ends in 4 hours$/);
    expect(card()).not.toHaveTextContent(/chrony|akim|null/);
  });

  it('gives an operator no Silence and no Expire on a source that cannot silence', () => {
    const source = createSimulatorSource();
    silenceFor2h(
      source,
      source.getSnapshot().alerts.find((a) => a.state === 'firing')!
    );
    renderAlerts('operator', { ...source, can: CAN_NOTHING });
    for (const b of collapsed()) fireEvent.click(b);
    expect(screen.getByRole('region', { name: 'Silences' })).toHaveTextContent('checking');
    expect(screen.queryByRole('button', { name: /^Silence / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Expire/ })).not.toBeInTheDocument();
  });

  it('links to Alertmanager with a toast naming the URL', () => {
    const source = createSimulatorSource();
    renderAlerts('operator', source, '/', 'local', source.director);
    fireEvent.click(screen.getByRole('button', { name: /Alertmanager/ }));
    expect(toast).toHaveBeenCalledWith(
      'Alertmanager',
      expect.objectContaining({ description: 'Would open http://mg1:9093/#/alerts' })
    );
  });
});

const GONE = 'This alert is no longer active';

// The first firing alert on a host that has at least one related section.
function pick(source: DataSource) {
  const { alerts, hosts } = source.getSnapshot();
  const byName = new Map(hosts.map((h) => [h.name, h]));
  const alert = alerts.find(
    (a) => a.state === 'firing' && a.host !== null && relatedAlerts(a, alerts, byName).length > 0
  )!;
  return { alert, sections: relatedAlerts(alert, alerts, byName) };
}

const search = () => screen.getByTestId('search').textContent;
// The row and related buttons are named "<name> on <host>: " then the visible text.
const namedLike = (name: string, host: string | null) =>
  new RegExp(`^${name} on ${host ?? 'all hosts'}:`);
const rowButton = (name: string, host: string | null) =>
  screen.getByRole('button', { name: namedLike(name, host) });

// A snapshot the test can replace, for an alert that changes while its drawer is open.
function controllable(base: DataSource) {
  let snap = base.getSnapshot();
  const listeners = new Set<() => void>();
  const source = {
    ...base,
    getSnapshot: () => snap,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as DataSource;
  return {
    source,
    change: (edit: (alerts: Alert[]) => Alert[]) =>
      act(() => {
        snap = { ...snap, alerts: edit(snap.alerts) };
        for (const l of listeners) l();
      }),
  };
}

function openGroups() {
  for (const b of collapsed()) fireEvent.click(b);
}

it('draws a row for each alert of one name and one host, and takes away the one that leaves', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    const twins = ['of-the-host', 'of-the-bmc'].map((fp) => ({ ...alert, fp }));
    change(() => twins);
    renderAlerts('operator', source);
    const rows = () =>
      [...document.querySelectorAll<HTMLElement>('[data-alert-fp]')].map((r) => r.dataset.alertFp);
    expect(rows()).toEqual(['of-the-host', 'of-the-bmc']);
    change(() => twins.slice(1));
    expect(rows()).toEqual(['of-the-bmc']);
    expect(error).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});

describe('the filter the / key reaches', () => {
  it('is the alert search', () => {
    renderAlerts();
    expect(filterInput()).toBe(screen.getByLabelText('Filter alerts'));
  });
});

describe('the alert detail drawer', () => {
  it('links to Alertmanager on the alert: its name and its host', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`, 'local', source.director);
    const drawer = within(screen.getByRole('dialog'));
    fireEvent.click(drawer.getByRole('button', { name: 'Alertmanager' }));
    const filter = `{alertname="${alert.name}", host="${alert.host}"}`;
    expect(toast).toHaveBeenLastCalledWith('Alertmanager', {
      description: `Would open http://mg1:9093/#/alerts?filter=${encodeURIComponent(filter)}`,
    });
  });

  it('a row click opens the drawer and puts ?alert=<fp> in the URL', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source);
    openGroups();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(rowButton(alert.name, alert.host));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(alert.summary)).toBeInTheDocument();
    expect(new URLSearchParams(search()!).get('alert')).toBe(alert.fp);
  });

  it('?alert=<fp> opens it on load, and keeps the other parameters on close', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?x=1&alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(alert.summary)).toBeInTheDocument();
    fireEvent.click(within(drawer).getAllByRole('button', { name: /close/i })[0]!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search()).toBe('?x=1');
  });

  it('?alert=unknown shows "This alert is no longer active", and closes', () => {
    renderAlerts('operator', createSimulatorSource(), '/?alert=unknown');
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(GONE)).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close drawer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search()).toBe('');
  });

  it('an open alert that resolves shows the same state, with the focus on the title', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert, sections } = pick(base);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    // The focus is on a related alert, which goes away with the rest of the drawer's body.
    const related = sections[0]!.alerts[0]!;
    within(screen.getByRole('dialog'))
      .getByRole('button', { name: namedLike(related.name, related.host) })
      .focus();
    change((all) => all.filter((a) => a.fp !== alert.fp));
    expect(within(screen.getByRole('dialog')).getByText(GONE)).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByRole('heading', { level: 2 })).toHaveFocus();
  });

  it('keeps the drawer open when a pending alert starts firing under a new fingerprint', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    change((all) => all.map((a) => (a.fp === alert.fp ? { ...a, state: 'pending' } : a)));
    renderAlerts('operator', source, `/?x=1&alert=${alert.fp}`);
    expect(within(screen.getByRole('dialog')).getByText('Pending')).toBeInTheDocument();
    // What the sources do: the same alertname and host, a new fingerprint, firing.
    change((all) =>
      all.map((a) =>
        a.fp === alert.fp ? { ...a, fp: 'fingerprint-from-alertmanager', state: 'firing' } : a
      )
    );
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).queryByText(GONE)).not.toBeInTheDocument();
    expect(within(drawer).getByText(alert.summary)).toBeInTheDocument();
    expect(within(drawer).getByText('Firing')).toBeInTheDocument();
    expect(new URLSearchParams(search()!).get('alert')).toBe('fingerprint-from-alertmanager');
    expect(new URLSearchParams(search()!).get('x')).toBe('1');
  });

  it('leaves the focus where it is when a pending alert starts firing', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    change((all) => all.map((a) => (a.fp === alert.fp ? { ...a, state: 'pending' } : a)));
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    // On nothing, as after a click on a text of the drawer: the same alert does not go to its top.
    act(() => (document.activeElement as HTMLElement).blur());
    change((all) =>
      all.map((a) => (a.fp === alert.fp ? { ...a, fp: 'of-alertmanager', state: 'firing' } : a))
    );
    expect(new URLSearchParams(search()!).get('alert')).toBe('of-alertmanager');
    expect(document.body).toHaveFocus();
  });

  it('does not guess when two alerts have the name and the host of the one that is gone', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    // The host's own exporter and its BMC's can both give the alert.
    change((all) =>
      all.flatMap((a) =>
        a.fp === alert.fp
          ? [
              { ...a, fp: 'of-the-host' },
              { ...a, fp: 'of-the-bmc' },
            ]
          : [a]
      )
    );
    expect(within(screen.getByRole('dialog')).getByText(GONE)).toBeInTheDocument();
    expect(new URLSearchParams(search()!).get('alert')).toBe(alert.fp);
  });

  describe('when the open alert changes its fingerprint', () => {
    const drawer = () => within(screen.getByRole('dialog'));
    const inUrl = () => new URLSearchParams(search()!).get('alert');
    const expectGone = (opened: Alert) => {
      expect(drawer().getByText(GONE)).toBeInTheDocument();
      expect(inUrl()).toBe(opened.fp);
    };
    const expectShown = (alert: Alert) => {
      expect(drawer().queryByText(GONE)).not.toBeInTheDocument();
      expect(drawer().getByText(alert.state === 'firing' ? 'Firing' : 'Pending')).toBeVisible();
      expect(inUrl()).toBe(alert.fp);
    };

    /** The page on an alert, and what a source gives of it with one more label, by its state. */
    function site(label: Record<string, string>) {
      const base = createSimulatorSource();
      const { source, change } = controllable(base);
      const { alert } = pick(base);
      const labels = { ...alert.labels, ...label };
      const fp = JSON.stringify(label);
      return {
        pending: { ...alert, fp: `pending ${fp}`, state: 'pending', labels } as Alert,
        // Alertmanager has the external labels of Prometheus too.
        firing: {
          ...alert,
          fp: `firing ${fp}`,
          state: 'firing',
          labels: { ...labels, prometheus: 'mg1' },
        } as Alert,
        show: (...list: Alert[]) => change(() => list),
        open: (opened: Alert) => {
          renderAlerts('operator', source, `/?alert=${encodeURIComponent(opened.fp)}`);
          expectShown(opened);
        },
      };
    }

    it('follows it to firing when Alertmanager answers before Prometheus', () => {
      const { pending, firing, show, open } = site({ instance: 'c017:9100' });
      show(pending);
      open(pending);
      show(firing, pending);
      expectShown(pending);
      show(firing);
      expectShown(firing);
    });

    it('follows it back to pending', () => {
      const { pending, firing, show, open } = site({ instance: 'c017:9100' });
      show(firing);
      open(firing);
      show(pending);
      expectShown(pending);
    });

    describe.each([
      ['by the BMC', { instance: 'c017:9100' }, { instance: 'c017-bmc:9290' }],
      ['on another mountpoint', { mountpoint: '/' }, { mountpoint: '/var' }],
    ])('beside one of the same name and host, %s', (_, label, otherLabel) => {
      it('follows its own when it fires while the other is pending', () => {
        const { pending, firing, show, open } = site(label);
        const other = site(otherLabel);
        show(pending, other.pending);
        open(pending);
        show(firing, pending, other.pending);
        show(firing, other.pending);
        expectShown(firing);
      });

      it.each(['pending', 'firing'] as const)('is gone when it resolves: %s', (state) => {
        const { [state]: opened, show, open } = site(label);
        const { [state]: other } = site(otherLabel);
        show(opened, other);
        open(opened);
        show(other);
        expectGone(opened);
      });

      it('is still gone when the other one fires later', () => {
        const { pending, show, open } = site(label);
        const other = site(otherLabel);
        show(pending, other.pending);
        open(pending);
        show(other.pending);
        show(other.firing);
        expectGone(pending);
      });
    });
  });

  it('shows the gone state when neither the fingerprint nor the alertname and host are left', () => {
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    change((all) => all.filter((a) => a.name !== alert.name || a.host !== alert.host));
    expect(within(screen.getByRole('dialog')).getByText(GONE)).toBeInTheDocument();
  });

  it('treats an empty ?alert= as closed', () => {
    renderAlerts('operator', createSimulatorSource(), '/?alert=');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists the labels and the related sections; a related alert opens in the same drawer', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    const host = source.getSnapshot().hosts.find((h) => h.name === alert.host)!;
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    for (const value of [alert.name, host.group, host.hw!, host.os!]) {
      expect(within(drawer).getAllByText(value).length).toBeGreaterThan(0);
    }
    for (const label of ['Function group', 'Hardware group', 'OS group']) {
      expect(within(drawer).getByText(label)).toBeInTheDocument();
    }
    expect(within(drawer).queryByText(/^(fn|hw|os)_ group$/)).toBeNull();
    // The labels of the alert and the facts of its host are two lists.
    const labels = within(drawer).getByText('alertname').closest('dl') as HTMLElement;
    const facts = within(drawer).getByText('Function group').closest('dl') as HTMLElement;
    expect(labels).not.toBe(facts);
    expect(within(labels).getByText('severity')).toBeInTheDocument();
    expect(within(labels).queryByText('Function group')).toBeNull();
    expect(within(facts).getByText('Hardware group')).toBeInTheDocument();
    expect(within(facts).getByText('OS group')).toBeInTheDocument();
    expect(within(facts).queryByText('alertname')).toBeNull();
    expect(within(drawer).getByText('Labels')).toBeInTheDocument();
    expect(within(drawer).getByText('Host')).toBeInTheDocument();
    const section = sections[0]!;
    const region = within(drawer).getByRole('region', { name: new RegExp(`${section.value}`) });
    expect(region).toHaveTextContent(String(section.total));
    // Show all says how many alerts its list has: the alert itself is one of them.
    expect(within(region).getByRole('link', { name: /^Show all/ })).toHaveTextContent(
      `${section.all} alerts of ${section.value}`
    );
    const other = section.alerts[0]!;
    fireEvent.click(
      within(region).getByRole('button', { name: namedLike(other.name, other.host) })
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(new URLSearchParams(search()!).get('alert')).toBe(other.fp);
  });

  describe('on a host the inventory says little of', () => {
    // The alert `pick` finds, with no rack label of its own: what the drawer says is the host's.
    const drawerOf = (edit: (h: Host, own: boolean) => Host) => {
      const base = createSimulatorSource();
      const { alert } = pick(base);
      const from = base.getSnapshot();
      const snapshot: Snapshot = {
        ...from,
        alerts: from.alerts.map((a) => {
          const labels = Object.entries(a.labels).filter(([name]) => name !== 'rack');
          return { ...a, rack: undefined, labels: Object.fromEntries(labels) };
        }),
        hosts: from.hosts.map((h) => edit(h, h.name === alert.host)),
      };
      renderAlerts('operator', { ...base, getSnapshot: () => snapshot }, `/?alert=${alert.fp}`);
      return within(screen.getByRole('dialog'));
    };
    const bare = (h: Host): Host => ({ ...h, rack: null, hw: null, os: null });
    const FACTS = ['rack', 'Hardware group', 'OS group'];

    it('has no row and no related section for a fact no host has', () => {
      const drawer = drawerOf(bare);
      for (const label of FACTS) expect(drawer.queryByText(label)).not.toBeInTheDocument();
      expect(drawer.getByText('Function group')).toBeInTheDocument();
      expect(drawer.queryByText(/^Same (rack|hardware group)/)).not.toBeInTheDocument();
      expect(drawer.queryByText(/Unknown|null/)).not.toBeInTheDocument();
    });

    it('says "Unknown" for a fact other hosts have', () => {
      const drawer = drawerOf((h, own) => (own ? bare(h) : h));
      for (const label of FACTS) {
        expect(drawer.getByText(label).nextElementSibling).toHaveTextContent(/^Unknown$/);
      }
      expect(drawer.queryByText(/^Same (rack|hardware group)/)).not.toBeInTheDocument();
    });
  });

  it('Show all opens the alerts that share the label of its section', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    const section = sections[0]!;
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const region = screen.getByRole('region', { name: new RegExp(section.value) });
    fireEvent.click(within(region).getByRole('link', { name: /^Show all/ }));
    const key = section.label === 'name' ? 'q' : section.label;
    expect(screen.getByTestId('path')).toHaveTextContent('/alerts');
    expect(search()).toBe(`?${new URLSearchParams({ [key]: section.value }).toString()}`);
    // The filter replaces the open alert: the drawer is gone.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('an operator gets the silence actions and the host link; a viewer gets neither', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    expect(
      within(drawer).getByRole('button', { name: /^Silence this alert 2 h$/ })
    ).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Silence host 2 h' })).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: alert.host! })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Alertmanager/ })).toBeInTheDocument();
  });

  it('gives a viewer no action and no host link, but the Alertmanager link', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('viewer', source, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).queryByRole('button', { name: /^Silence/ })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: alert.host! })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Alertmanager/ })).toBeInTheDocument();
  });

  it('gives an operator the host link and no silence on a source that cannot silence', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', { ...source, can: CAN_NOTHING }, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('link', { name: alert.host! })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /^Silence/ })).not.toBeInTheDocument();
  });

  it('silences from the drawer with the same call as the row', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    const { silence } = renderAlerts('operator', source, `/?alert=${alert.fp}`);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Silence this alert 2 h' })
    );
    expect(silence).toHaveBeenCalledWith(
      {
        alertname: alert.name,
        hosts: [alert.host],
        endsAt: source.getSnapshot().now + 2 * 3600e3,
        comment: SILENCE_COMMENT,
      },
      'jdoe'
    );
  });

  it('switching to viewer with the drawer open removes the actions', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
            <MemoryRouter initialEntries={[`/?alert=${alert.fp}`]}>
              <Alerts />
              <button onClick={() => set('viewer')}>Be a viewer</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    const drawer = screen.getByRole('dialog');
    expect(
      within(drawer).getByRole('button', { name: 'Silence this alert 2 h' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(
      within(screen.getByRole('dialog')).queryByRole('button', { name: /^Silence/ })
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog')).queryByRole('link', { name: alert.host! })
    ).not.toBeInTheDocument();
  });

  it('closing gives the focus back to the row', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source);
    openGroups();
    const row = rowButton(alert.name, alert.host);
    fireEvent.click(row);
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it('Escape closes the drawer, clears ?alert= and gives the focus back to the row', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source);
    openGroups();
    const row = rowButton(alert.name, alert.host);
    fireEvent.click(row);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search()).toBe('');
    expect(row).toHaveFocus();
  });

  it('a deep link gives the focus to the row of the alert it showed, once closed', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    // The drawer holds the page inert: open the groups without the accessibility tree.
    for (const b of document.querySelectorAll<HTMLElement>(
      'button[aria-expanded="false"]:not([aria-haspopup])'
    )) {
      fireEvent.click(b);
    }
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowButton(alert.name, alert.host)).toHaveFocus();
  });

  it('a deep link gives the focus to the group when it is folded over the row', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    expect(document.querySelector(`[data-alert-fp="${CSS.escape(alert.fp)}"]`)).toBeNull();
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('data-group', 'LustreOSTSpaceLow');
  });

  it('gives the focus back to what opened it from outside the list, over a folded group', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, [`/?alert=${alert.fp}`, '/']);
    const opener = screen.getByText('Back in history');
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('opening, closing then going back does not reopen the drawer', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, ['/other', '/']);
    openGroups();
    fireEvent.click(rowButton(alert.name, alert.host));
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/');
    fireEvent.click(screen.getByText('Back in history'));
    expect(screen.getByTestId('path')).toHaveTextContent('/other');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a related alert replaces the entry: one Back leaves the drawer for the list', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    renderAlerts('operator', source, ['/other', '/?x=1']);
    openGroups();
    fireEvent.click(rowButton(alert.name, alert.host));
    const other = sections[0]!.alerts[0]!;
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: namedLike(other.name, other.host),
      })
    );
    expect(new URLSearchParams(search()!).get('alert')).toBe(other.fp);
    fireEvent.click(screen.getByText('Back in history'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/');
    expect(search()).toBe('?x=1');
  });

  it('closing a deep link adds no history entry', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, ['/other', `/?x=1&alert=${alert.fp}`]);
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(search()).toBe('?x=1');
    fireEvent.click(screen.getByText('Back in history'));
    expect(screen.getByTestId('path')).toHaveTextContent('/other');
  });

  it('keeps the focus in the drawer when a related alert is clicked', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const other = sections[0]!.alerts[0]!;
    const button = within(screen.getByRole('dialog')).getByRole('button', {
      name: namedLike(other.name, other.host),
    });
    button.focus();
    fireEvent.click(button);
    expect(within(screen.getByRole('dialog')).getByText(other.summary)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('keeps the focus in the drawer when a link from elsewhere changes its alert', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, ['/?alert=gone', `/?alert=${alert.fp}`]);
    // An alert that is gone cannot be silenced: the button leaves with the other one.
    const own = within(screen.getByRole('dialog')).getByRole('button', {
      name: /^Silence this alert/,
    });
    own.focus();
    fireEvent.click(screen.getByText('Back in history'));
    expect(within(screen.getByRole('dialog')).getByText(GONE)).toBeInTheDocument();
    expect(own).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('gives the focus to the title when a link from elsewhere leads to another alert', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    const other = sections[0]!.alerts[0]!;
    renderAlerts('operator', source, [`/?alert=${other.fp}`, `/?alert=${alert.fp}`]);
    // The alert that comes is not related to itself: its button leaves with the one before.
    const related = within(screen.getByRole('dialog')).getAllByRole('button', {
      name: namedLike(other.name, other.host),
    })[0]!;
    related.focus();
    fireEvent.click(screen.getByText('Back in history'));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(other.summary)).toBeInTheDocument();
    expect(related).not.toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus();
  });

  it('gives the focus to the title when a link from elsewhere leaves it on the page', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    const other = sections[0]!.alerts[0]!;
    renderAlerts('operator', source, [`/?alert=${other.fp}`, `/?alert=${alert.fp}`]);
    openGroups();
    // The button of a notification gives the focus back to what had it, which stays.
    rowButton(alert.name, alert.host).focus();
    fireEvent.click(screen.getByText('Back in history'));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(other.summary)).toBeInTheDocument();
    expect(within(drawer).getByRole('heading', { level: 2 })).toHaveFocus();
  });

  it('gives the focus back to the row of the related alert last shown, once closed', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    renderAlerts('operator', source);
    openGroups();
    const row = rowButton(alert.name, alert.host);
    row.focus();
    fireEvent.click(row);
    const other = sections[0]!.alerts[0]!;
    const related = within(screen.getByRole('dialog')).getByRole('button', {
      name: namedLike(other.name, other.host),
    });
    related.focus();
    fireEvent.click(related);
    expect(within(screen.getByRole('dialog')).getByText(other.summary)).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The row of the alert the drawer showed last, which is the one it was opened from only when
    // no related alert was followed.
    expect(rowButton(other.name, other.host)).toHaveFocus();
  });

  it('shows the since date in UTC when the preference says so', () => {
    // The runner's own zone is UTC: move the browser's zone so that local and UTC differ.
    vi.stubEnv('TZ', 'Asia/Tokyo');
    const base = createSimulatorSource();
    const { source, change } = controllable(base);
    const { alert } = pick(base);
    // 19:51 in UTC, 04:51 the next day in Tokyo.
    change((all) =>
      all.map((a) => (a.fp === alert.fp ? { ...a, since: Date.UTC(2026, 11, 13, 19, 51) } : a))
    );
    renderAlerts('operator', source, `/?alert=${alert.fp}`, 'utc');
    const since = within(screen.getByRole('dialog')).getByText(/^Since /);
    // 24-hour, and the zone is named once UTC is chosen.
    expect(since).toHaveTextContent('19:51');
    expect(since).toHaveTextContent('UTC');
    expect(since).not.toHaveTextContent('7:51 PM');
    expect(since).not.toHaveTextContent('04:51');
  });
});

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const rowButtons = () => [...document.querySelectorAll<HTMLElement>('[data-alert-fp]')];
// The group headers, in page order (groupButtons lists the open ones first).
const headers = () => [...document.querySelectorAll<HTMLElement>('[data-group]')];
const groupLi = (index: number) => headers()[index]!.closest('li')!;
const rowsOf = (li: HTMLElement) => [...li.querySelectorAll<HTMLElement>('[data-alert-fp]')];

describe('the alert list keys', () => {
  it('j and k move between rows across groups, and stop at the ends', () => {
    renderAlerts();
    openGroups();
    const rows = rowButtons();
    expect(rows.length).toBeGreaterThan(2);
    expect(groupButtons().length).toBeGreaterThan(1);
    // Nothing focused: j takes the first, k the last.
    press('k');
    expect(rows.at(-1)).toHaveFocus();
    (document.activeElement as HTMLElement).blur();
    rows.forEach((row) => {
      press('j');
      expect(row).toHaveFocus();
    });
    press('j');
    expect(rows.at(-1)).toHaveFocus();
    for (const row of [...rows].reverse()) {
      expect(row).toHaveFocus();
      press('k');
    }
    expect(rows[0]).toHaveFocus();
  });

  it('a held j keeps moving, and a held s silences once', () => {
    // A silence that changes nothing: the alert stays silenceable, so only the repeat guard stops it.
    const source = createSimulatorSource();
    source.act.silence = () => 'silence-1';
    const { silence } = renderAlerts('operator', source);
    openGroups();
    const rows = rowButtons();
    rows[0]!.focus();
    press('j', { repeat: true });
    expect(rows[1]).toHaveFocus();
    press('j', { repeat: true });
    expect(rows[2]).toHaveFocus();
    rows[0]!.focus();
    press('s');
    press('s', { repeat: true });
    press('s', { repeat: true });
    expect(silence).toHaveBeenCalledTimes(1);
  });

  it('j skips a collapsed group', () => {
    renderAlerts();
    expect(headers().length).toBeGreaterThan(2);
    // The first group is open, the second folded: open the third.
    fireEvent.click(headers()[2]!);
    expect(headers()[1]).toHaveAttribute('aria-expanded', 'false');
    const first = rowsOf(groupLi(0));
    const third = rowsOf(groupLi(2));
    first.at(-1)!.focus();
    press('j');
    expect(third[0]).toHaveFocus();
    press('k');
    expect(first.at(-1)).toHaveFocus();
  });

  it('Enter opens the detail of the focused row', () => {
    renderAlerts();
    press('j');
    const row = document.activeElement as HTMLElement;
    // A real button: Enter activates it natively, as the browser does.
    expect(row.tagName).toBe('BUTTON');
    fireEvent.click(row);
    expect(new URLSearchParams(search()!).get('alert')).toBe(row.dataset.alertFp);
  });

  it('s silences the focused alert, Shift + S its host, for an operator', () => {
    const { silence, alerts } = renderAlerts();
    openGroups();
    const row = rowButtons().find((r) => {
      const a = alerts.find((x) => x.fp === r.dataset.alertFp)!;
      return a.state !== 'silenced' && a.host !== null;
    })!;
    const target = alerts.find((a) => a.fp === row.dataset.alertFp)!;
    row.focus();
    press('s');
    expect(silence).toHaveBeenCalledTimes(1);
    const sent = { endsAt: expect.any(Number), comment: SILENCE_COMMENT };
    expect(silence).toHaveBeenLastCalledWith(
      { alertname: target.name, hosts: [target.host], ...sent },
      'jdoe'
    );
    row.focus();
    press('S', { shiftKey: true });
    expect(silence).toHaveBeenCalledTimes(2);
    expect(silence).toHaveBeenLastCalledWith({ hosts: [target.host], ...sent }, 'jdoe');
  });

  it('s does nothing for a viewer', () => {
    const { silence } = renderAlerts('viewer');
    press('j');
    press('s');
    press('S', { shiftKey: true });
    expect(silence).not.toHaveBeenCalled();
  });

  it('s does nothing for an operator on a source that cannot silence', () => {
    const { silence } = renderAlerts('operator', { ...createSimulatorSource(), can: CAN_NOTHING });
    press('j');
    press('s');
    press('S', { shiftKey: true });
    expect(silence).not.toHaveBeenCalled();
  });

  it('s silences for an operator on a source that can do only that', () => {
    const can = { ...CAN_NOTHING, silences: true };
    const { silence } = renderAlerts('operator', { ...createSimulatorSource(), can });
    press('j');
    press('s');
    expect(silence).toHaveBeenCalledOnce();
  });

  it("x folds and unfolds the focused row's group", () => {
    renderAlerts();
    press('j');
    const header = headers()[0]!;
    expect(header).toHaveAttribute('aria-expanded', 'true');
    press('x');
    expect(header).toHaveAttribute('aria-expanded', 'false');
    // The focus was on a row that is gone: it moves to the group, which x then reopens.
    expect(header).toHaveFocus();
    press('x');
    expect(header).toHaveAttribute('aria-expanded', 'true');
  });

  it('g then s goes to Slurm without silencing the focused alert', () => {
    const { silence } = renderAlerts();
    press('j');
    press('g');
    press('s');
    expect(screen.getByTestId('path')).toHaveTextContent('/slurm');
    expect(silence).not.toHaveBeenCalled();
  });

  it('the keys do nothing while the drawer is open', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    const { silence } = renderAlerts('operator', source, `/?alert=${alert.fp}`);
    // A row behind the drawer has the focus: j must not move it, s must not silence it.
    openGroups();
    const row = rowButtons().find((r) => r.dataset.alertFp === alert.fp)!;
    row.focus();
    const dialog = screen.getByRole('dialog');
    const inside = dialog.querySelector<HTMLElement>('button')!;
    inside.focus();
    press('j');
    press('s');
    press('S', { shiftKey: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(silence).not.toHaveBeenCalled();
  });

  it('the keys do nothing behind a confirmation (alertdialog)', () => {
    const { silence } = renderAlerts();
    openGroups();
    const rows = rowButtons();
    rows[0]!.focus();
    render(<Modal.Alert open onClose={() => {}} title="Power reset" cancelLabel="Cancel" />);
    // The modal took the focus in; the keys are pressed from the list behind it.
    act(() => rows[0]!.focus());
    press('j');
    press('s');
    press('g');
    press('a');
    press('g');
    press('h');
    expect(rows[0]).toHaveFocus();
    expect(silence).not.toHaveBeenCalled();
    expect(screen.getByTestId('path')).toHaveTextContent('/');
  });

  it('keeps the focus in the list when silencing moves another group to the top', () => {
    const base = createSimulatorSource();
    const make = (fp: string, name: string, host: string): Alert => ({
      fp,
      name,
      severity: 'warning',
      host,
      summary: `${name} on ${host}`,
      since: 0,
      state: 'firing',
      labels: { alertname: name },
    });
    const { source, change } = controllable(base);
    change(() => [make('a1', 'Alpha', 'h1'), make('a2', 'Alpha', 'h2'), make('b1', 'Beta', 'h3')]);
    renderAlerts('operator', source);
    const silenced = (fp: string) =>
      change((all) => all.map((a) => (a.fp === fp ? { ...a, state: 'silenced' as const } : a)));
    // Alpha (2 firing) is first and open. Silence both: Beta (1 firing) takes the top.
    press('j');
    expect(document.activeElement).toHaveAttribute('data-alert-fp', 'a1');
    silenced('a1');
    press('j');
    expect(document.activeElement).toHaveAttribute('data-alert-fp', 'a2');
    silenced('a2');
    const active = document.activeElement as HTMLElement;
    expect(active).not.toBe(document.body);
    expect(active.hasAttribute('data-alert-fp') || active.hasAttribute('data-group')).toBe(true);
  });

  describe('the focus once the list is left or loses what had it', () => {
    const alpha = (fp: string, host: string): Alert => ({
      fp,
      name: 'Alpha',
      severity: 'warning',
      host,
      summary: `Alpha on ${host}`,
      since: 0,
      state: 'firing',
      labels: { alertname: 'Alpha' },
    });
    const beta: Alert = {
      ...alpha('b1', 'h3'),
      name: 'Beta',
      summary: 'Beta on h3',
      labels: { alertname: 'Beta' },
    };

    it('does not pull the focus back into the list after it was left for the page', async () => {
      const { source, change } = controllable(createSimulatorSource());
      change(() => [alpha('a1', 'h1'), alpha('a2', 'h2'), beta]);
      renderAlerts('operator', source);
      press('j');
      expect(document.activeElement).toHaveAttribute('data-alert-fp', 'a1');
      // A click on a blank part of the page: the focus goes to <body>.
      act(() => (document.activeElement as HTMLElement).blur());
      await Promise.resolve();
      // Silencing both moves Beta to the top: a reorder, which used to pull the focus back.
      change((all) =>
        all.map((a) => (a.name === 'Alpha' ? { ...a, state: 'silenced' as const } : a))
      );
      expect(document.activeElement).toBe(document.body);
    });

    it('moves the focus to the heading of the list when a filter drops the row and its group', () => {
      const { source, change } = controllable(createSimulatorSource());
      change(() => [alpha('a1', 'h1'), beta]);
      renderAlerts('operator', source);
      press('j');
      expect(document.activeElement).toHaveAttribute('data-alert-fp', 'a1');
      change((all) => all.filter((a) => a.name !== 'Alpha'));
      expect(screen.getByRole('heading', { name: 'Alerts', level: 2 })).toHaveFocus();
    });

    it('does the same when nothing is left in the list', () => {
      const { source, change } = controllable(createSimulatorSource());
      change(() => [alpha('a1', 'h1')]);
      renderAlerts('operator', source);
      press('j');
      expect(document.activeElement).toHaveAttribute('data-alert-fp', 'a1');
      change(() => []);
      expect(screen.getByRole('heading', { name: 'Alerts', level: 2 })).toHaveFocus();
    });
  });
});

describe('a group of more than 10 alerts', () => {
  const base = createSimulatorSource();
  const { hosts } = base.getSnapshot();
  const inRack = (rack: string) => hosts.filter((h) => h.rack === rack).map((h) => h.name);
  const R05 = inRack('r05');
  /** The first five hosts of each large rack but r05, 59 in all. */
  const ELSEWHERE = [...new Set(hosts.flatMap((h) => h.rack ?? []))]
    .filter((rack) => rack !== 'r05' && inRack(rack).length > 8)
    .flatMap((rack) => inRack(rack).slice(0, 5))
    .slice(0, 59);
  const down = (host: string, i = 0): Alert => ({
    fp: `down-${host}`,
    name: 'NodeDown',
    severity: 'critical',
    host,
    summary: `${host} is not answering`,
    since: 1000 * i,
    state: 'firing',
    labels: { alertname: 'NodeDown' },
  });
  const STORM = [...R05, ...ELSEWHERE].map(down);
  const SMALL: Alert = {
    ...down('login1'),
    fp: 'load',
    name: 'NodeHighLoad',
    severity: 'warning',
    summary: 'Load is high',
  };

  /** The page on these alerts. */
  function show(alerts: Alert[], role: Role = 'operator', url = '/', over: object = {}) {
    const { source, change } = controllable({ ...createSimulatorSource(), ...over });
    change(() => alerts);
    return { ...renderAlerts(role, source, url), change };
  }
  const header = (name: string) => document.querySelector<HTMLElement>(`[data-group="${name}"]`)!;
  const table = () => screen.getByRole('table', { name: 'NodeDown alerts' });
  const bodyRows = () => within(table()).getAllByRole('row').slice(1);
  const rackButton = () => screen.queryByRole('button', { name: 'Silence rack r05 2 h' });

  it('starts closed, the first one too, and says what is inside', () => {
    expect(R05).toHaveLength(32);
    expect(STORM).toHaveLength(91);
    show([...STORM, SMALL]);
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'false');
    expect(header('NodeDown')).toHaveTextContent(
      /NodeDown91whole rack r05 \(32\), and 59 other hosts in \d+ racks$/
    );
    expect(
      screen.getByText(/^92 alerts in 2 groups, by name\. A whole rack is one line\.$/)
    ).toBeInTheDocument();
  });

  it('is as before up to 10, a whole rack included', () => {
    const rack = R05.slice(0, 8);
    const snap = base.getSnapshot();
    const small = {
      ...snap,
      hosts: hosts.map((h) => (rack.includes(h.name) ? { ...h, rack: 'r99' } : h)),
    };
    show(rack.map(down), 'operator', '/', { getSnapshot: () => small });
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    expect(header('NodeDown')).toHaveTextContent(/\d firing on /);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    cleanup();

    show(STORM.slice(0, 10));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    cleanup();
    show(STORM.slice(0, 11));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps what a press chose, and what was open, through the next answers', () => {
    const { change } = show(STORM.slice(0, 11));
    fireEvent.click(header('NodeDown'));
    change(() => STORM.slice(0, 12));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    cleanup();

    // Open by itself at 10: the eleventh alert does not fold it under the reader.
    const { change: next } = show(STORM.slice(0, 10));
    next(() => STORM.slice(0, 11));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
  });

  it('does the same for the group that stands in once the first one is over', () => {
    const { change } = show([{ ...SMALL, severity: 'critical', name: 'A', fp: 'a' }]);
    expect(header('A')).toHaveAttribute('aria-expanded', 'true');
    change(() => STORM.slice(0, 10));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    change(() => STORM.slice(0, 11));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
  });

  it('is open again once the storm is over', () => {
    const { change } = show(STORM);
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'false');
    change(() => STORM.slice(0, 3));
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens by itself when a search leaves 10 of its alerts or fewer', () => {
    show(STORM);
    fireEvent.change(screen.getByLabelText('Filter alerts'), { target: { value: R05[3]! } });
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(screen.getByLabelText('Filter alerts'), { target: { value: '' } });
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'false');
  });

  it('is, once open, a line per whole rack and a table of the others', () => {
    show(STORM);
    fireEvent.click(header('NodeDown'));
    const line = rackButton()!.closest('li')!;
    expect(line).toHaveTextContent(
      /^Rack r05\s*c\[129-160\]\s*\(32, r05\)\s*Silence rack r05 2 h$/
    );
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).toEqual(['Host', 'Summary', 'State', 'Rack', 'For', 'Silence']);
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText(/Showing/)).toHaveTextContent('Showing 1 to 10 of 59');
    fireEvent.click(bodyRows()[0]!);
    expect(new URLSearchParams(search()!).get('alert')).toBe(`down-${ELSEWHERE[0]}`);
  });

  it('fits its columns in a narrow window', () => {
    setWindowWidth(1440);
    show(STORM);
    fireEvent.click(header('NodeDown'));
    const titles = () =>
      within(table())
        .getAllByRole('columnheader')
        .map((th) => th.textContent);
    expect(titles()).toEqual(['Host', 'Summary', 'State', 'For', 'Silence']);
    act(() => setWindowWidth(1024));
    expect(titles()).toEqual(['Host', 'Summary', 'State', 'Silence']);
  });

  it('silences the whole rack from the dialog, for 2 h, once', () => {
    const { source, change } = controllable(createSimulatorSource());
    change(() => STORM);
    const { silence } = renderAlerts('operator', source);
    fireEvent.click(header('NodeDown'));
    const button = rackButton()!;
    button.focus();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Silence NodeDown on 32 nodes' });
    expect(within(dialog).getByRole('radio', { name: 'Only NodeDown' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: '2 h' })).toBeChecked();
    const create = within(dialog).getByRole('button', { name: 'Create silence' });
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Comment/ }), {
      target: { value: 'PDU swap' },
    });
    expect(create).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Type 32/ }), {
      target: { value: '32' },
    });
    fireEvent.click(create);
    expect(silence).toHaveBeenCalledExactlyOnceWith(
      {
        alertname: 'NodeDown',
        hosts: R05,
        endsAt: source.getSnapshot().now + 2 * 3600e3,
        comment: 'PDU swap',
      },
      'jdoe'
    );
    // Alertmanager's next answer: the line says it, and its button has the focus again.
    change((list) =>
      list.map((a) => (R05.includes(a.host!) ? { ...a, state: 'silenced' as const } : a))
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(rackButton()).toBe(button);
    expect(button).toHaveFocus();
    expect(button.closest('li')).toHaveTextContent('Silenced');
  });

  it('says how many of a rack are silenced already, and what Alertmanager refused', () => {
    const { change } = show(STORM, 'operator', '/', {
      act: {
        ...createSimulatorSource().act,
        silence: () => {
          throw new Error('bad matcher');
        },
      },
    });
    change((list) =>
      list.map((a) => (R05.slice(0, 12).includes(a.host!) ? { ...a, state: 'silenced' } : a))
    );
    fireEvent.click(header('NodeDown'));
    expect(rackButton()!.closest('li')).toHaveTextContent('20 firing, 12 silenced');
    fireEvent.click(rackButton()!);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Comment/ }), {
      target: { value: 'PDU swap' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Type 32/ }), {
      target: { value: '32' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create silence' }));
    expect(dialog).toHaveTextContent('bad matcher');
    expect(within(dialog).getByRole('textbox', { name: /^Comment/ })).toHaveValue('PDU swap');
  });

  it('keeps the dialog of a rack, and what was typed, when the storm ends under it', () => {
    const { change } = show(STORM);
    fireEvent.click(header('NodeDown'));
    fireEvent.click(rackButton()!);
    fireEvent.change(screen.getByRole('textbox', { name: /^Comment/ }), {
      target: { value: 'PDU swap' },
    });
    change(() => [SMALL]);
    expect(screen.getByRole('textbox', { name: /^Comment/ })).toHaveValue('PDU swap');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Alerts', level: 1 })).toHaveFocus();
  });

  it.each([
    ['a viewer', 'viewer', {}],
    ['an operator of a site that cannot silence', 'operator', { can: CAN_NOTHING }],
  ] as const)('has the same lines and no button for %s', (_, role, over) => {
    show(STORM, role, '/', over);
    fireEvent.click(header('NodeDown'));
    expect(screen.getByText('Rack r05')).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(10);
    expect(screen.queryAllByRole('button', { name: /^Silence/ })).toEqual([]);
  });

  it('is under j, k, x, s and Shift + S as a small one', () => {
    const { silence } = show([...STORM, SMALL]);
    act(() => header('NodeDown').focus());
    press('x');
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'true');
    press('j');
    expect(bodyRows()[0]).toHaveFocus();
    press('j');
    expect(bodyRows()[1]).toHaveFocus();
    press('k');
    expect(bodyRows()[0]).toHaveFocus();
    press('s');
    expect(silence).toHaveBeenLastCalledWith(
      expect.objectContaining({ alertname: 'NodeDown', hosts: [ELSEWHERE[0]] }),
      'jdoe'
    );
    press('S', { shiftKey: true });
    expect(silence).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ alertname: 'NodeDown' }),
      'jdoe'
    );
    press('x');
    expect(header('NodeDown')).toHaveAttribute('aria-expanded', 'false');
    expect(header('NodeDown')).toHaveFocus();
    // From the button of a rack too.
    press('x');
    act(() => rackButton()!.focus());
    press('j');
    expect(bodyRows()[0]).toHaveFocus();
    act(() => rackButton()!.focus());
    press('x');
    expect(header('NodeDown')).toHaveFocus();
  });

  it('gives the focus to its header when a drawer closes on an alert that is not drawn', () => {
    const last = STORM.at(-1)!;
    show([...STORM, SMALL], 'operator', `/?alert=${last.fp}`);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Close/ }));
    expect(header('NodeDown')).toHaveFocus();
  });

  it('gives the focus to its header when the line of a rack goes with it, then to the list', () => {
    const { change } = show([...STORM, SMALL]);
    fireEvent.click(header('NodeDown'));
    act(() => rackButton()!.focus());
    change((all) => all.filter((a) => a.host === null || !R05.includes(a.host)));
    expect(rackButton()).toBeNull();
    expect(header('NodeDown')).toHaveFocus();
    change(() => [SMALL]);
    expect(screen.getByRole('heading', { name: 'Alerts', level: 2 })).toHaveFocus();
  });

  it('gives the focus back to the row of its table when the drawer closes', () => {
    show(STORM);
    fireEvent.click(header('NodeDown'));
    fireEvent.click(bodyRows()[2]!);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Close/ }));
    expect(bodyRows()[2]).toHaveFocus();
  });

  it('is a card per alert on a phone', () => {
    setWindowWidth(390);
    show(STORM);
    fireEvent.click(header('NodeDown'));
    const card = screen
      .getAllByRole('listitem')
      .find((li) => li.dataset.rowKey === `down-${ELSEWHERE[0]}`)!;
    expect(card).toHaveTextContent(`${ELSEWHERE[0]} is not answering`);
    expect(within(card).getByText('Firing')).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: `Silence 2 h: NodeDown on ${ELSEWHERE[0]}` })
    ).toBeInTheDocument();
  });
});

describe('the alerts by cause', () => {
  const pick = (name: 'By name' | 'By cause') =>
    fireEvent.click(screen.getByRole('radio', { name }));
  const causes = () =>
    [...document.querySelectorAll<HTMLElement>('[data-group]')].map((h) => h.dataset.group);
  const lineOf = (key: string) =>
    document.querySelector<HTMLElement>(`[data-group="${key}"]`)!.closest('li')!;
  /** The demo a minute and a half after r05 lost its power. */
  function fallen() {
    const world = createWorld(Date.now() - 90_000);
    const { director } = createSimulatorSource(world);
    director.select('rack');
    director.next();
    catchUp(world, world.now, Date.now());
    return createSimulatorSource(world);
  }

  afterEach(() => localStorage.clear());

  it('asks nothing of what Operations reads while it is by name', () => {
    const spy = vi.spyOn(operations, 'useOperations');
    renderAlerts();
    expect(screen.getByRole('radio', { name: 'By name' })).toBeChecked();
    expect(spy).not.toHaveBeenCalled();
    pick('By cause');
    expect(spy).toHaveBeenCalledWith('today', 'cause', { watch: false });
    spy.mockRestore();
  });

  it('has a rack that is down as one line, first, and each alert once', () => {
    const source = fallen();
    renderAlerts('operator', source);
    pick('By cause');
    expect(causes()[0]).toBe('Rack r05 is down');
    const line = lineOf('Rack r05 is down');
    expect(line).toHaveTextContent('NodeDown (32)');
    expect(line).toHaveTextContent('c[129-160] (32, r05)');
    // Its set leads to the hosts, beside the button and not in it.
    expect(within(line).getByRole('link').closest('button')).toBeNull();
    const counts = headers().map((h) => Number(/(\d+)$/.exec(h.textContent!)![1]));
    expect(counts.reduce((a, b) => a + b)).toBe(source.getSnapshot().alerts.length);
    expect(
      screen.getByText(/^\d+ alerts from \d+ causes, as Operations groups them/)
    ).toBeInTheDocument();
  });

  it('silences the rack of a cause on the alert that names it', () => {
    renderAlerts('operator', fallen());
    pick('By cause');
    fireEvent.click(document.querySelector('[data-group="Rack r05 is down"]')!);
    const table = screen.getByRole('table', { name: 'Rack r05 is down alerts' });
    expect(within(table).getAllByText('NodeDown').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Silence rack r05 2 h' }));
    expect(screen.getByRole('radio', { name: 'Only NodeDown' })).toBeChecked();
  });

  it('silences it on an alert of the list when the filters leave out that one', () => {
    renderAlerts('operator', fallen(), '/?rack=r05&severity=warning');
    pick('By cause');
    const group = document.querySelector<HTMLElement>('[data-group="Rack r05 is down"]')!;
    if (group.getAttribute('aria-expanded') === 'false') fireEvent.click(group);
    fireEvent.click(screen.getByRole('button', { name: 'Silence rack r05 2 h' }));
    expect(screen.getByRole('radio', { name: 'Only NodeBMCUnreachable' })).toBeChecked();
  });

  it('has last the alerts that no issue explains', () => {
    const { source, change } = controllable(createSimulatorSource());
    change((all) => [
      { ...all[0]!, fp: 'none', host: null, name: 'QueueFull', labels: {} },
      ...all,
    ]);
    renderAlerts('operator', source);
    pick('By cause');
    expect(causes().at(-1)).toBe('No cause known');
    expect(lineOf('No cause known')).toHaveTextContent('QueueFull');
  });

  it('holds the filters of the page', () => {
    renderAlerts('operator', fallen(), '/?rack=r05');
    pick('By cause');
    expect(causes()).toEqual(['Rack r05 is down']);
    fireEvent.click(screen.getByRole('button', { name: 'Critical' }));
    // The warnings of the same nodes stay, under the same cause.
    expect(causes()).toEqual(['Rack r05 is down']);
    expect(lineOf('Rack r05 is down')).not.toHaveTextContent('NodeDown');
  });

  it('gives a viewer no reason of a drain, in the page or in its attributes', () => {
    const base = createSimulatorSource();
    const drained = base
      .getSnapshot()
      .hosts.find((h) => h.slurm === 'drain' && h.packs.supervision === 'ok')!;
    const { source, change } = controllable(base);
    change((all) => [{ ...all[0]!, fp: 'on-drained', host: drained.name, state: 'pending' }]);
    // Without who wrote it, which no title says.
    const reason = drained.slurmReason.replace(/^\[\w+\] /, '');
    renderAlerts('operator', source);
    pick('By cause');
    expect(causes()).toEqual([`Slurm: drained, ${reason}`]);
    cleanup();
    renderAlerts('viewer', source);
    expect(causes()).toEqual(['Slurm: drained']);
    expect(document.body.innerHTML).not.toContain(reason);
  });

  it('gives a viewer no reason of a maintenance, in the page or in its attributes', () => {
    const source = createSimulatorSource();
    renderAlerts('operator', source);
    pick('By cause');
    expect(causes()).toContain('DIMM B2 swap');
    cleanup();
    renderAlerts('viewer', source);
    expect(causes()).toContain('In maintenance');
    expect(document.body.innerHTML).not.toContain('DIMM B2');
  });

  it('says the name of each alert of a small cause', () => {
    renderAlerts();
    pick('By cause');
    // The first group, of a few alerts, is open.
    const names = rowsOf(lineOf('BMC answers (bmc)')).map((r) => r.textContent);
    expect(names).toHaveLength(2);
    expect(names.some((text) => text.includes('NodeBMCUnreachable'))).toBe(true);
    expect(names.some((text) => text.includes('BlueBanquiseHostError'))).toBe(true);
  });

  it('waits for a pack that has never answered, and by name does not', () => {
    const { source: base } = controllable(createSimulatorSource());
    const snap = base.getSnapshot();
    const never = {
      ...snap,
      sources: { ...snap.sources, supervision: { ...snap.sources.supervision, asOf: null } },
      reads: {
        ...snap.reads,
        supervisionSummary: { ...snap.reads.supervisionSummary, asOf: null },
      },
    };
    renderAlerts('operator', { ...base, getSnapshot: () => never } as unknown as DataSource);
    expect(headers().length).toBeGreaterThan(0);
    pick('By cause');
    expect(headers()).toEqual([]);
    expect(screen.getByText('No data yet')).toBeInTheDocument();
    expect(screen.getByText('No answer yet from Supervision.')).toBeInTheDocument();
  });

  it('says above the causes which pack is old, of those that name them', () => {
    const { source: base } = controllable(createSimulatorSource());
    const snap = base.getSnapshot();
    const old = snap.now - 6 * 3_600_000;
    const stale = {
      ...snap,
      sources: {
        ...snap.sources,
        supervision: { ...snap.sources.supervision, asOf: old, judgedAt: snap.now },
        operation: { ...snap.sources.operation, asOf: old, judgedAt: snap.now },
      },
      reads: {
        ...snap.reads,
        supervisionSummary: { ...snap.reads.supervisionSummary, asOf: old },
        operationSummary: { ...snap.reads.operationSummary, asOf: old },
      },
    };
    renderAlerts('operator', { ...base, getSnapshot: () => stale } as unknown as DataSource);
    expect(screen.queryByText(/old checks and maintenances/)).not.toBeInTheDocument();
    pick('By cause');
    expect(screen.getByText(/old checks and maintenances are left out/)).toBeInTheDocument();
    // Power names no cause.
    expect(screen.queryByText(/power is shown as unknown/)).not.toBeInTheDocument();
    expect(headers().length).toBeGreaterThan(0);
  });

  it('keeps the choice', () => {
    renderAlerts();
    pick('By cause');
    cleanup();
    renderAlerts();
    expect(screen.getByRole('radio', { name: 'By cause' })).toBeChecked();
    pick('By name');
    expect(localStorage.getItem('bbui.alerts.groupBy')).toBeNull();
  });
});

describe('the filters in the URL', () => {
  it('a filter change updates the URL, and a reload keeps it', () => {
    renderAlerts();
    fireEvent.click(screen.getByRole('button', { name: 'Critical', pressed: true }));
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'State' })).getByRole('radio', {
        name: 'Firing',
      })
    );
    fireEvent.change(screen.getByLabelText('Filter alerts'), { target: { value: 'disk' } });
    const url = search()!;
    expect(new URLSearchParams(url).get('severity')).toBe('warning,info');
    expect(new URLSearchParams(url).get('state')).toBe('firing');
    expect(new URLSearchParams(url).get('q')).toBe('disk');
    cleanup();
    renderAlerts('operator', createSimulatorSource(), `/${url}`);
    expect(screen.getByRole('button', { name: 'Critical', pressed: false })).toBeInTheDocument();
    expect(screen.getByLabelText('Filter alerts')).toHaveValue('disk');
    expect(screen.getByRole('radio', { name: 'Firing' })).toBeChecked();
  });

  it('a filter changed beside an open drawer stays once the drawer is closed', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source);
    openGroups();
    fireEvent.click(rowButton(alert.name, alert.host));
    fireEvent.change(screen.getByLabelText('Filter alerts'), { target: { value: alert.name } });
    expect(new URLSearchParams(search()!).get('alert')).toBe(alert.fp);
    expect(new URLSearchParams(search()!).get('q')).toBe(alert.name);
    // Close does not go back: the entry before the drawer has the filters of then.
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /close/i })[0]!
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(new URLSearchParams(search()!).get('alert')).toBeNull();
    expect(new URLSearchParams(search()!).get('q')).toBe(alert.name);
    expect(screen.getByLabelText('Filter alerts')).toHaveValue(alert.name);
  });

  it('?rack= shows only that rack, as a tag, and removing the tag clears it', () => {
    const source = createSimulatorSource();
    const { alerts, hosts } = source.getSnapshot();
    const rackOf = (a: Alert) => a.rack ?? hosts.find((h) => h.name === a.host)?.rack;
    const racks = [...new Set(alerts.flatMap((a) => rackOf(a) ?? []))].sort();
    const rack = racks[0]!;
    const inRack = alerts.filter((a) => rackOf(a) === rack);
    expect(inRack.length).toBeLessThan(alerts.length);
    renderAlerts('operator', source, `/?rack=${rack}`);
    expect(screen.getByText(`Rack ${rack}`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${inRack.length} alerts?\\b`))).toBeInTheDocument();
    expect(groupButtons()).toHaveLength(new Set(inRack.map((a) => a.name)).size);
    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    expect(screen.queryByText(`Rack ${rack}`)).not.toBeInTheDocument();
    expect(search()).toBe('');
    expect(groupButtons()).toHaveLength(new Set(alerts.map((a) => a.name)).size);
  });

  describe('the focus after removing a label tag', () => {
    const removeButtons = () => screen.getAllByRole('button', { name: /remove/i });

    it('goes to the next tag', () => {
      renderAlerts('operator', createSimulatorSource(), '/?rack=r1&group=compute');
      fireEvent.click(removeButtons()[0]!);
      expect(screen.queryByText('Rack r1')).not.toBeInTheDocument();
      expect(removeButtons()[0]).toHaveFocus();
    });

    it('goes to the previous tag when it was the last', () => {
      renderAlerts('operator', createSimulatorSource(), '/?rack=r1&group=compute');
      fireEvent.click(removeButtons()[1]!);
      expect(screen.queryByText('Group compute')).not.toBeInTheDocument();
      expect(removeButtons()[0]).toHaveFocus();
    });

    it('goes to the search field when it was the only one', () => {
      renderAlerts('operator', createSimulatorSource(), '/?rack=r1');
      fireEvent.click(removeButtons()[0]!);
      expect(screen.getByLabelText('Filter alerts')).toHaveFocus();
    });
  });

  it('an unknown severity or state in the URL falls back to the default', () => {
    renderAlerts('operator', createSimulatorSource(), '/?severity=bogus&state=nope');
    expect(screen.getByRole('button', { name: 'Critical', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
  });
});

describe('the tabs', () => {
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  /** The simulator, whose reads of the alert rules are counted. */
  const watched = () => {
    const base = createSimulatorSource();
    const subscribe = vi.fn(base.rules.subscribe);
    return { base, subscribe, source: { ...base, rules: { ...base.rules, subscribe } } };
  };

  it.each(['viewer', 'operator'] as const)(
    'are Alerts and Rules, with their counts, for a %s',
    (role) => {
      renderAlerts(role);
      expect(tab(/^Alerts/)).toHaveTextContent(/^Alerts11$/);
      expect(tab(/^Rules/)).toHaveTextContent(/^Rules14$/);
      expect(tab(/^Alerts/)).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(tab(/^Rules/));
      expect(search()).toBe('?tab=rules');
      expect(screen.getByRole('table', { name: 'Rules' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Filter alerts')).toBeNull();
      fireEvent.click(tab(/^Alerts/));
      expect(search()).toBe('');
      expect(screen.getByLabelText('Filter alerts')).toBeInTheDocument();
    }
  );

  it('count nothing before the first answers', () => {
    const base = createSimulatorSource();
    const from = base.getSnapshot();
    // The pending ones come from Prometheus, which has answered.
    const snapshot: Snapshot = {
      ...from,
      alerts: from.alerts.filter((a) => a.state === 'pending'),
      reads: { ...from.reads, alerts: { asOf: null, failure: null } },
    };
    expect(snapshot.alerts).toHaveLength(1);
    renderAlerts('operator', {
      ...base,
      getSnapshot: () => snapshot,
      rules: { ...base.rules, get: () => NO_PART },
    });
    expect(tab(/^Alerts/)).toHaveTextContent(/^Alerts$/);
    expect(tab(/^Rules/)).toHaveTextContent(/^Rules$/);
  });

  it('read the rules on Rules alone', () => {
    const { source, subscribe } = watched();
    renderAlerts('operator', source);
    expect(subscribe).not.toHaveBeenCalled();
    fireEvent.click(tab(/^Rules/));
    expect(subscribe).toHaveBeenCalled();
  });

  it('drop the filters of the tab they leave, in the same entry', () => {
    renderAlerts('operator', undefined, [
      '/other',
      '/?x=1&severity=critical&state=firing&q=disk&rack=r01',
    ]);
    fireEvent.click(tab(/^Rules/));
    expect(search()).toBe('?x=1&tab=rules');
    fireEvent.click(screen.getByRole('button', { name: /^Critical/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
      target: { value: 'memory' },
    });
    expect(search()).toBe('?x=1&tab=rules&rule=critical&q=memory');
    // The open tab, again, changes nothing.
    fireEvent.click(tab(/^Rules/));
    expect(search()).toBe('?x=1&tab=rules&rule=critical&q=memory');
    fireEvent.click(tab(/^Alerts/));
    expect(search()).toBe('?x=1');
    fireEvent.click(screen.getByText('Back in history'));
    expect(screen.getByTestId('path')).toHaveTextContent('/other');
  });

  it('are Alerts for an unknown one, and for a link that names none', () => {
    renderAlerts('operator', undefined, '/?tab=bogus&severity=critical');
    expect(tab(/^Alerts/)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Critical', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Warning', pressed: false })).toBeInTheDocument();
  });

  it('take the reader from a rule to its alerts', () => {
    renderAlerts('operator', undefined, '/?tab=rules&rule=firing');
    fireEvent.click(screen.getByRole('link', { name: /^Alerts of NodeDown: / }));
    expect(search()).toBe('?q=NodeDown');
    expect(tab(/^Alerts/)).toHaveAttribute('aria-selected', 'true');
    expect(headers().map((h) => h.dataset.group)).toEqual(['NodeDown']);
  });

  it('link to the alerts of Prometheus on Rules, and to Alertmanager on Alerts', () => {
    const source = createSimulatorSource();
    renderAlerts('operator', source, '/?tab=rules', 'local', source.director);
    expect(screen.queryByRole('button', { name: 'Alertmanager' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Prometheus' }));
    expect(toast).toHaveBeenCalledWith(
      'Prometheus',
      expect.objectContaining({ description: 'Would open http://mg1:9090/alerts' })
    );
    fireEvent.click(tab(/^Alerts/));
    expect(screen.queryByRole('button', { name: 'Prometheus' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Alertmanager' })).toBeInTheDocument();
  });

  it('show the new threshold of a rule file reloaded while Rules is open', () => {
    const base = createSimulatorSource();
    let part = base.rules.get();
    let publish = () => {};
    const subscribe = (listener: () => void) => {
      publish = listener;
      return () => {};
    };
    renderAlerts(
      'operator',
      { ...base, rules: { ...base.rules, subscribe, get: () => part } },
      '/?tab=rules&q=HostOutOfMemory'
    );
    const row = () => screen.getByRole('row', { name: /^HostOutOfMemory/ });
    expect(row()).toHaveTextContent('Warning< 10Critical< 5');
    const field = screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ });
    const data = part.data!.map((rule) =>
      rule.condition?.value === 10 ? { ...rule, condition: { ...rule.condition, value: 12 } } : rule
    );
    act(() => {
      part = { data, at: Date.now(), failure: null };
      publish();
    });
    expect(row()).toHaveTextContent('Warning< 12Critical< 5');
    // The same page: what was typed in it stays.
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toBe(field);
    expect(field).toHaveValue('HostOutOfMemory');
  });

  it('ask for the rules again on Retry', () => {
    const base = createSimulatorSource();
    const refresh = vi.fn();
    const failure = {
      kind: 'down',
      message: 'No.',
      since: 0,
      count: 1,
      refusedLogin: false,
    } as const;
    const part = { data: null, at: null, failure };
    renderAlerts(
      'operator',
      { ...base, rules: { ...base.rules, get: () => part, refresh } },
      '/?tab=rules'
    );
    expect(tab(/^Rules/)).toHaveTextContent(/^Rules$/);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
