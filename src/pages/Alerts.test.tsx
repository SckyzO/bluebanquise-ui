import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Alerts } from './Alerts';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function renderAlerts(role: Role = 'operator', source: DataSource = createSimulatorSource()) {
  const silence = vi.fn(source.act.silence);
  const expireSilence = vi.fn(source.act.expireSilence);
  const spied = { ...source, act: { ...source.act, silence, expireSilence } } as DataSource;
  render(
    <DataSourceProvider source={spied}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter>
          <Alerts />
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
