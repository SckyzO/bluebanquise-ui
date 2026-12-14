import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Alerts } from './Alerts';
import { relatedAlerts } from './alerts/related';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function Where() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderAlerts(
  role: Role = 'operator',
  source: DataSource = createSimulatorSource(),
  url = '/'
) {
  const silence = vi.fn(source.act.silence);
  const expireSilence = vi.fn(source.act.expireSilence);
  const spied = { ...source, act: { ...source.act, silence, expireSilence } } as DataSource;
  render(
    <DataSourceProvider source={spied}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter initialEntries={[url]}>
          <Alerts />
          <Where />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { silence, expireSilence, alerts: spied.getSnapshot().alerts };
}

// The group buttons: they say whether they are open.
const groupButtons = () =>
  screen
    .getAllByRole('button', { expanded: true })
    .concat(screen.queryAllByRole('button', { expanded: false }));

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

  it('silences an alert for 2 h as jdoe and says so', () => {
    const { silence, alerts } = renderAlerts();
    const target = alerts.find((a) => a.state === 'firing')!;
    const label = `Silence ${target.name} on ${target.host ?? 'all hosts'} for 2 h`;
    // Its group may be folded: open every group.
    for (const b of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(b);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(silence).toHaveBeenCalledWith(
      { alertname: target.name, host: target.host ?? undefined },
      2,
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
    for (const b of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(b);
    fireEvent.click(
      screen.getAllByRole('button', { name: `Silence every alert of ${target.host} for 2 h` })[0]!
    );
    expect(silence).toHaveBeenCalledWith({ host: target.host }, 2, 'jdoe');
    expect(toast.success).toHaveBeenCalledWith(
      `Silence ${target.host}`,
      expect.objectContaining({
        description: expect.stringContaining(`Every alert of ${target.host}`),
      })
    );
  });

  it('says why a silence was refused in a toast', () => {
    const source = createSimulatorSource();
    source.act.silence = () => {
      throw new Error('no matcher');
    };
    renderAlerts('operator', source);
    fireEvent.click(screen.getAllByRole('button', { name: /^Silence .* for 2 h$/ })[0]!);
    expect(toast.error).toHaveBeenCalled();
  });

  it('expires a silence from the Silences card', () => {
    const source = createSimulatorSource();
    const alert = source.getSnapshot().alerts.find((a) => a.state === 'firing')!;
    const id = source.act.silence({ alertname: alert.name, host: alert.host! }, 2, 'jdoe');
    const { expireSilence } = renderAlerts('operator', source);
    fireEvent.click(screen.getByRole('button', { name: `Expire silence ${id}` }));
    expect(expireSilence).toHaveBeenCalledWith(id);
  });

  it('gives a viewer the alerts and silences read-only: no Silence, no Expire', () => {
    const source = createSimulatorSource();
    const alert = source.getSnapshot().alerts.find((a) => a.state === 'firing')!;
    source.act.silence({ alertname: alert.name, host: alert.host! }, 2, 'jdoe');
    renderAlerts('viewer', source);
    for (const b of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(b);
    expect(screen.getByRole('region', { name: 'Silences' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Silence / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Expire/ })).not.toBeInTheDocument();
  });

  it('links to Alertmanager with a toast naming the URL', () => {
    renderAlerts();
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
const rowButton = (name: string, host: string | null) =>
  screen.getByRole('button', { name: `${name} on ${host ?? 'all hosts'}` });

function openGroups() {
  for (const b of screen.queryAllByRole('button', { expanded: false })) fireEvent.click(b);
}

describe('the alert detail drawer', () => {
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

  it('?alert=unknown shows "This alert is no longer active" and Close', () => {
    renderAlerts('operator', createSimulatorSource(), '/?alert=unknown');
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByText(GONE)).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(search()).toBe('');
  });

  it('an open alert that resolves shows the same state', () => {
    const base = createSimulatorSource();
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
    const { alert } = pick(base);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
    act(() => {
      snap = { ...snap, alerts: snap.alerts.filter((a) => a.fp !== alert.fp) };
      for (const l of listeners) l();
    });
    expect(within(screen.getByRole('dialog')).getByText(GONE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('lists the labels and the related sections; a related alert opens in the same drawer', () => {
    const source = createSimulatorSource();
    const { alert, sections } = pick(source);
    const host = source.getSnapshot().hosts.find((h) => h.name === alert.host)!;
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    for (const value of [alert.name, host.group, host.hw, host.os]) {
      expect(within(drawer).getAllByText(value).length).toBeGreaterThan(0);
    }
    const section = sections[0]!;
    const region = within(drawer).getByRole('region', { name: new RegExp(`${section.value}`) });
    expect(region).toHaveTextContent(String(section.total));
    const other = section.alerts[0]!;
    fireEvent.click(
      within(region).getByRole('button', { name: `${other.name} on ${other.host ?? 'all hosts'}` })
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(new URLSearchParams(search()!).get('alert')).toBe(other.fp);
  });

  it('an operator gets the silence actions and the host link; a viewer gets neither', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    renderAlerts('operator', source, `/?alert=${alert.fp}`);
    const drawer = screen.getByRole('dialog');
    expect(
      within(drawer).getByRole('button', { name: /^Silence this alert for 2 h$/ })
    ).toBeInTheDocument();
    expect(
      within(drawer).getByRole('button', { name: `Silence ${alert.host} for 2 h` })
    ).toBeInTheDocument();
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

  it('silences from the drawer with the same call as the row', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    const { silence } = renderAlerts('operator', source, `/?alert=${alert.fp}`);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Silence this alert for 2 h' })
    );
    expect(silence).toHaveBeenCalledWith({ alertname: alert.name, host: alert.host! }, 2, 'jdoe');
  });

  it('switching to viewer with the drawer open removes the actions', () => {
    const source = createSimulatorSource();
    const { alert } = pick(source);
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={{ role, setRole: set, canAct: role !== 'viewer' }}>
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
      within(drawer).getByRole('button', { name: 'Silence this alert for 2 h' })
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
});
