import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { RequireOperator } from '../../app/RoleProvider';
import { RoleContext, type Role } from '../../app/role';
import type { Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { HostOldPage } from './HostOldPage';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

// The simulator, with the actions the page sends spied on.
function spied(source: DataSource = createSimulatorSource()) {
  const acts = {
    ...source.act,
    drain: vi.fn(source.act.drain),
    probe: vi.fn(source.act.probe),
    resume: vi.fn(source.act.resume),
    power: vi.fn(source.act.power),
  };
  return { source: { ...source, act: acts } as DataSource, acts };
}

function Page({
  role,
  source,
  name,
  url = `/hosts_oldpage/${name}`,
  times = 'local',
}: {
  role: Role;
  source: DataSource;
  name: string;
  url?: string;
  times?: 'local' | 'utc';
}) {
  return (
    <DataSourceProvider source={source}>
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path="/hosts_oldpage/:name" element={<HostOldPage />} />
            </Routes>
          </MemoryRouter>
        </RoleContext>
      </PreferencesContext>
    </DataSourceProvider>
  );
}

function renderHost(
  name: string,
  role: Role = 'operator',
  source: DataSource = createSimulatorSource()
) {
  return render(<Page role={role} source={source} name={name} />);
}

const button = (name: string) => screen.getByRole('button', { name });

describe('the host page', () => {
  it('shows the header, the probes, the metrics and the inventory of the host', () => {
    renderHost('c017');
    expect(screen.getByRole('heading', { name: 'c017', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Federated state')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'States by source' })).toBeInTheDocument();
    for (const region of ['Probes', 'Metrics', 'Events', 'Drift', 'Inventory', 'Actions']) {
      expect(screen.getByRole('region', { name: region })).toBeInTheDocument();
    }
    expect(screen.getByRole('tab', { name: /Logs/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Console/ })).toBeInTheDocument();
  });

  it('the Logs tab says "Times in UTC." in UTC only', () => {
    const utc = render(
      <Page role="operator" source={createSimulatorSource()} name="c017" times="utc" />
    );
    const logs = within(screen.getByRole('region', { name: 'Logs and console' }));
    expect(logs.getByText('Times in UTC.')).toBeInTheDocument();
    utc.unmount();
    renderHost('c017');
    expect(screen.queryByText('Times in UTC.')).toBeNull();
  });

  it('names a failed check by its label, then its id in mono', () => {
    renderHost('c017');
    const tiles = screen.getByRole('list', { name: 'States by source' });
    // The tile reads "failed: Kernel errors (dmesg)", the id in mono.
    expect(within(tiles).getByText(/failed:\s*Kernel errors/)).toBeInTheDocument();
    expect(within(tiles).getByText('dmesg')).toHaveClass('font-mono');
    // The list names the check by its label; its target is the id, then the arguments.
    const probes = screen.getByRole('region', { name: 'Probes' });
    expect(within(probes).getByText('Kernel errors')).toBeInTheDocument();
    const target = within(probes).getByText('dmesg crit');
    expect(target.closest('[class*="mono"]')).not.toBeNull();
  });

  it('says no data, not stale, on the Operation tile when Operation never answered', () => {
    const base = createSimulatorSource();
    let last: { from: Snapshot; to: Snapshot } | null = null;
    const source: DataSource = {
      ...base,
      getSnapshot() {
        const from = base.getSnapshot();
        if (last?.from !== from) {
          const operation = { ...from.sources.operation, asOf: 0 };
          last = { from, to: { ...from, sources: { ...from.sources, operation } } };
        }
        return last.to;
      },
    };
    renderHost('c017', 'operator', source);
    const tiles = screen.getByRole('list', { name: 'States by source' });
    expect(within(tiles).getByText('No data')).toBeInTheDocument();
    // Neutral, not the amber of a stale source.
    expect(within(tiles).getByText('No data').parentElement!.className).not.toMatch(/amber/);
    expect(within(tiles).queryByText('Stale')).toBeNull();
  });

  it('lists the failed check first, by its label', () => {
    renderHost('c017');
    const probes = screen.getByRole('region', { name: 'Probes' });
    const names = [...probes.querySelectorAll('li')].map((li) => li.textContent ?? '');
    expect(names.length).toBeGreaterThan(1);
    expect(names[0]).toContain('Kernel errors');
  });

  it('puts Hosts in the breadcrumb, and no link that goes nowhere', () => {
    renderHost('c017');
    const trail = screen.getByRole('navigation', { name: /breadcrumb/i });
    const links = within(trail).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/hosts']);
    expect(links[0]).toHaveTextContent('Hosts');
  });

  it('draws the host cards over the chosen range, each with its time axis', async () => {
    const source = createSimulatorSource();
    const queryRange = vi.fn(source.queryRange);
    render(
      <Page
        role="operator"
        source={{ ...source, queryRange } as DataSource}
        name="c017"
        url="/hosts_oldpage/c017?range=6h"
      />
    );
    const metrics = within(screen.getByRole('region', { name: 'Metrics' }));
    expect(
      metrics.getByText('Prometheus, last 6 hours · min, average and max over the range')
    ).toBeInTheDocument();
    // Each chart is named with its range, and its time axis is the 6 hours'.
    expect(await metrics.findByLabelText('Load (1 min), last 6 hours')).toBeInTheDocument();
    // Each card asks for the range, and for the last 30 s that its value is read from.
    const asked = queryRange.mock.calls.map(([q]) => q);
    const charts = asked.filter((q) => q.end - q.start === 6 * 3_600_000);
    expect(charts.map((q) => q.metric).sort()).toEqual(['cpu', 'memory', 'powerW', 'temperature']);
    for (const q of charts) expect(q).toMatchObject({ host: 'c017', stepMs: 60_000 });
    const values = asked.filter((q) => q.end - q.start === 30_000);
    expect(values.map((q) => q.metric).sort()).toEqual(['cpu', 'memory', 'powerW', 'temperature']);
    for (const q of values) expect(q).toMatchObject({ host: 'c017', stepMs: 5000 });
  });

  it('shows the host events in a feed named apart from its panel', () => {
    renderHost('c017');
    const events = within(screen.getByRole('region', { name: 'Events' }));
    expect(events.getByRole('list', { name: 'Event log' })).toBeInTheDocument();
    // The panel is the one thing named Events: a screen reader does not read the name twice.
    expect(screen.getAllByLabelText('Events')).toHaveLength(1);
  });

  it('shows an empty state, not a table, when a host has no action yet', () => {
    renderHost('c017');
    const actions = within(screen.getByRole('region', { name: 'Actions' }));
    expect(actions.getByText('No action on this host yet')).toBeInTheDocument();
    expect(actions.queryByRole('table', { name: 'Actions on this host' })).not.toBeInTheDocument();
  });

  // The simulator, with no alert and no event on any host.
  const quiet = (): DataSource => {
    let last: { from: Snapshot; to: Snapshot } | null = null;
    const source = createSimulatorSource();
    return {
      ...source,
      getSnapshot() {
        const from = source.getSnapshot();
        if (last?.from !== from) last = { from, to: { ...from, alerts: [], events: [] } };
        return last.to;
      },
    };
  };

  it.each([
    [
      'Alerts',
      'No alert on c017',
      'Alertmanager has nothing firing, pending or silenced on this host.',
    ],
    [
      'Actions',
      'No action on this host yet',
      'Probes, maintenances, drains and power actions run on it show up here.',
    ],
    ['Events', 'No event yet', 'Nothing happened on this host yet.'],
  ])('says why the %s of a host are empty', (region, title, sentence) => {
    renderHost('c017', 'operator', quiet());
    const panel = within(screen.getByRole('region', { name: region }));
    expect(panel.getByText(title)).toBeInTheDocument();
    expect(panel.getByText(sentence)).toBeInTheDocument();
  });

  it('opens Explore on the LogQL of the host, in the panes parameter', () => {
    renderHost('c017');
    fireEvent.click(button('Explore'));
    const [, options] = vi.mocked(toast).mock.calls[0]!;
    const url = new URL(String(options!.description).replace('Would open ', ''));
    const panes = JSON.parse(url.searchParams.get('panes')!) as Record<
      string,
      { queries: { expr: string }[] }
    >;
    expect(Object.values(panes)[0]!.queries[0]!.expr).toBe(
      '{job="systemd-journal", host=~"c017.*"}'
    );
  });

  it('says so for a host the inventory does not have', () => {
    renderHost('zz9');
    expect(screen.getByText('No host named zz9')).toBeInTheDocument();
  });

  it('enables Acknowledge error… only for a latched error', () => {
    const source = createSimulatorSource();
    const hosts = source.getSnapshot().hosts;
    const latched = hosts.find((h) => h.latched)!;
    const quiet = hosts.find((h) => !h.latched)!;
    const { unmount } = renderHost(latched.name, 'operator', source);
    expect(button('Acknowledge error…')).toBeEnabled();
    unmount();
    renderHost(quiet.name, 'operator', source);
    expect(button('Acknowledge error…')).toBeDisabled();
  });

  it('offers Drain or Resume on a Slurm node, and neither elsewhere', () => {
    const source = createSimulatorSource();
    const hosts = source.getSnapshot().hosts;
    const idle = hosts.find((h) => h.slurm !== null && h.slurm !== 'drain' && h.slurm !== 'down')!;
    const drained = hosts.find((h) => h.slurm === 'drain')!;
    const notNode = hosts.find((h) => h.slurm === null)!;
    const { unmount: a } = renderHost(idle.name, 'operator', source);
    expect(button('Drain…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    a();
    const { unmount: b } = renderHost(drained.name, 'operator', source);
    expect(button('Resume')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drain…' })).not.toBeInTheDocument();
    b();
    renderHost(notNode.name, 'operator', source);
    expect(screen.queryByRole('button', { name: 'Drain…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
  });

  it('draws "Not a Slurm node" with its mark, as the map does', () => {
    const source = createSimulatorSource();
    const notNode = source.getSnapshot().hosts.find((h) => h.slurm === null)!;
    renderHost(notNode.name, 'operator', source);
    const badge = screen.getByText('Not a Slurm node').closest('span') as HTMLElement;
    expect(badge.querySelector('.forced-color-adjust-none')).not.toBeNull();
  });

  it('shows Edit inventory, disabled, to an admin only', () => {
    const { unmount } = renderHost('c001', 'admin');
    expect(button('Edit inventory')).toBeDisabled();
    expect(screen.getByText('Coming next')).toBeInTheDocument();
    unmount();
    renderHost('c001', 'operator');
    expect(screen.queryByRole('button', { name: 'Edit inventory' })).not.toBeInTheDocument();
  });

  it('switches the maintenance button with the host', () => {
    const source = createSimulatorSource();
    const { unmount } = renderHost('c001', 'operator', source);
    fireEvent.click(button('Start maintenance…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start maintenance' }));
    expect(toast.success).toHaveBeenCalledWith('Start maintenance c001', expect.anything());
    unmount();
    renderHost('c001', 'operator', source);
    expect(button('End maintenance…')).toBeInTheDocument();
  });

  it('drains a node with the reason, as jdoe, and closes the dialog', () => {
    const { source, acts } = spied();
    renderHost('c001', 'operator', source);
    fireEvent.click(button('Drain…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: ' disk swap ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain' }));
    expect(acts.drain).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('the toast of an action writes its job id in mono', () => {
    const { source } = spied();
    renderHost('c001', 'operator', source);
    fireEvent.click(button('Drain…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain' }));
    const { description } = vi.mocked(toast.success).mock.calls[0]![1] as {
      description: ReactNode;
    };
    const { container } = render(<>{description}</>);
    expect(container).toHaveTextContent(/^Job \S+ started$/);
    expect(container.querySelector('.font-mono')).not.toBeNull();
  });

  it('Add note… writes to the store, and the Notes panel lists the note', () => {
    const source = createSimulatorSource();
    const addNote = vi.fn(source.store.addNote);
    renderHost('c017', 'operator', {
      ...source,
      store: { ...source.store, addNote },
    } as DataSource);
    fireEvent.click(button('Add note…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: ' waiting for NVMe ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add note' }));
    expect(addNote).toHaveBeenCalledWith(['c017'], 'waiting for NVMe', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Note added to c017');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const panel = within(screen.getByRole('region', { name: 'Notes' }));
    expect(panel.getByText('waiting for NVMe')).toBeInTheDocument();
  });

  it('says why an action was refused in a toast', () => {
    const { source, acts } = spied();
    acts.drain.mockImplementation(() => {
      throw new Error('c001 is held by a running job');
    });
    renderHost('c001', 'operator', source);
    fireEvent.click(button('Drain…'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'disk swap' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain' }));
    expect(toast.error).toHaveBeenCalledWith(
      'Drain c001: refused',
      expect.objectContaining({ description: 'c001 is held by a running job' })
    );
  });

  it('probes at once, and asks before it powers off', () => {
    const { source, acts } = spied();
    renderHost('c001', 'operator', source);
    fireEvent.click(button('Probe now'));
    expect(acts.probe).toHaveBeenCalledWith(['c001'], 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Probe now c001', expect.anything());

    fireEvent.click(button('Power'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Power on' }));
    expect(acts.power).toHaveBeenCalledWith(['c001'], 'on', 'jdoe');
    acts.power.mockClear();

    fireEvent.click(button('Power'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Power off…' }));
    expect(acts.power).not.toHaveBeenCalled();
    const alert = screen.getByRole('alertdialog');
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }));
    expect(acts.power).not.toHaveBeenCalled();

    fireEvent.click(button('Power'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Power off…' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Power off' })
    );
    expect(acts.power).toHaveBeenCalledWith(['c001'], 'off', 'jdoe');
  });

  it('lists the Power items by their names', () => {
    renderHost('c001', 'operator');
    fireEvent.click(button('Power'));
    // An item is named by its label alone: its description is linked, not part of the name.
    const names = ['Power on', 'Power off…', 'Power reset…', 'Network (PXE)', 'Disk', 'BIOS setup'];
    expect(screen.getAllByRole('menuitem')).toHaveLength(names.length);
    screen.getAllByRole('menuitem').forEach((el, i) => expect(el).toHaveAccessibleName(names[i]));
  });

  it('shows the target of a deep link in a toast', () => {
    renderHost('c001');
    fireEvent.click(button('Open in Grafana'));
    expect(toast).toHaveBeenCalledWith('Open in Grafana', {
      description: 'Would open http://mg1:3000/d/bb-node/node?var-host=c001',
    });
  });

  it('locks the page at once on a downgrade, closing the open dialog and sending nothing', () => {
    const { source, acts } = spied();
    function Harness() {
      const [role, setRole] = useState<Role>('operator');
      return (
        <RoleContext value={{ role, setRole, canAct: role !== 'viewer' }}>
          <button onClick={() => setRole('viewer')}>Become viewer</button>
          <MemoryRouter initialEntries={['/hosts_oldpage/c001']}>
            <Routes>
              <Route
                path="/hosts_oldpage/:name"
                element={
                  <RequireOperator what="Host pages">
                    <HostOldPage />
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
        <Harness />
      </DataSourceProvider>
    );
    fireEvent.click(button('Drain…'));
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
    function Go() {
      const navigate = useNavigate();
      return <button onClick={() => void navigate('/hosts_oldpage/c018')}>next host</button>;
    }
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
          <MemoryRouter initialEntries={['/hosts_oldpage/c017']}>
            <Go />
            <Routes>
              <Route path="/hosts_oldpage/:name" element={<HostOldPage />} />
            </Routes>
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    fireEvent.click(screen.getByText('next host'));
    expect(screen.getByRole('heading', { name: 'c018', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });
});
