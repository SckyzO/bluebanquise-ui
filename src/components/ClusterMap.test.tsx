import { NodeGrid, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler, useEffect, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreferencesProvider } from '../app/PreferencesProvider';
import { PreferencesContext, type PreferencesContextValue } from '../app/preferencesContext';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_NOTHING } from '../data/fixtures/can';
import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import type { Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { handTicked } from '../test-ticks';
import { ClusterMap } from './ClusterMap';
import { legend } from './mapLayers';
import { makeHosts } from '../pages/operations/fixtures/ops';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-react')>();
  return {
    ...actual,
    NodeGrid: vi.fn(actual.NodeGrid),
    toast: Object.assign(vi.fn(), { warning: vi.fn() }),
  };
});

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

function renderMap(role: Role, map: ReactNode, source: DataSource = createSimulatorSource()) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={map} />
            <Route path="/hosts/:name" element={<p>Host page</p>} />
          </Routes>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

const cells = () => screen.getAllByRole('button');

describe('ClusterMap', () => {
  it('draws one cell per host, named by host and state', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    expect(cells()).toHaveLength(488);
    expect(
      screen.getByRole('button', { name: 'c017, Maintenance, error under maintenance' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'mg1, OK' })).toBeInTheDocument();
  });

  it('keeps the legend counts and names the dot', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    expect(legend.getByText(/Maintenance/)).toBeInTheDocument();
    // c017 fails its probes, c212 is drained and off: the pack counts it in error.
    expect(legend.getByText(/Error under maintenance/)).toHaveTextContent(/ 2$/);
  });

  it('puts the legend under the groups', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    const legend = screen.getByRole('list', { name: 'Legend' });
    const lastGroup = screen.getByRole('list', { name: 'fn_service' });
    expect(
      lastGroup.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('names each group by its id, its size and its states to look at on its line', () => {
    const snapshot = createSimulatorSource().getSnapshot();
    const compute = snapshot.hosts.filter((h) => h.group === 'fn_compute');
    const notable = legend('fed', snapshot, compute).filter((e) => e.count > 0 && e.key !== 'ok');
    expect(notable.map((e) => e.key)).toContain('maintenance');
    renderMap('operator', <ClusterMap layer="fed" />);
    const group = screen.getByRole('list', { name: 'fn_compute' });
    expect(within(group).getAllByRole('button')).toHaveLength(384);
    const line = within(group.previousElementSibling as HTMLElement);
    expect(line.getByText('384 hosts')).toBeInTheDocument();
    for (const e of notable) expect(line.getByText(`${e.count} ${e.label}`)).toBeInTheDocument();
    expect(line.queryByText(/ OK$/)).not.toBeInTheDocument();
  });

  it('writes a long count of hosts with a space', () => {
    const { source, tick } = handTicked(createSimulatorSource());
    tick((s) => ({ ...s, hosts: makeHosts('c[0001-1200]') }));
    renderMap('operator', <ClusterMap layer="fed" />, source);
    expect(
      screen.getByText('1\u00a0200 hosts', { normalizer: (text) => text })
    ).toBeInTheDocument();
  });

  it('draws the big groups first', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    const names = screen
      .getAllByRole('list', { name: (name) => name !== 'Legend' })
      .map((l) => document.getElementById(l.getAttribute('aria-labelledby') ?? '')?.textContent);
    expect(names.slice(0, 2)).toEqual(['fn_compute', 'fn_gpu']);
  });

  it('opens the host page when an operator clicks a cell', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('opens host pages for an operator on a source with no action', () => {
    renderMap('operator', <ClusterMap layer="fed" />, {
      ...createSimulatorSource(),
      can: CAN_NOTHING,
    });
    const c017 = screen.getByRole('button', { name: /^c017,/ });
    fireEvent.mouseOver(c017);
    expect(within(screen.getByRole('tooltip')).getByText(/Click to open/)).toBeInTheDocument();
    fireEvent.click(c017);
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('shows a toast, and no page, when a viewer clicks a cell', () => {
    renderMap('viewer', <ClusterMap layer="fed" />);
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
    expect(toast.warning).toHaveBeenCalledWith('Operator level needed', expect.anything());
    expect(screen.queryByText('Host page')).not.toBeInTheDocument();
  });

  it('hands the click to onHostClick when there is one', () => {
    const onHostClick = vi.fn();
    renderMap('viewer', <ClusterMap layer="fed" onHostClick={onHostClick} />);
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
    expect(onHostClick).toHaveBeenCalledWith('c017');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('shares one tooltip, with a row per source', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    const c017 = screen.getByRole('button', { name: /^c017,/ });
    fireEvent.mouseOver(c017);
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    const tip = within(screen.getByRole('tooltip'));
    expect(tip.getByText('c017')).toBeInTheDocument();
    expect(tip.getByText('Maintenance')).toBeInTheDocument();
    expect(tip.getByText('Error under maintenance')).toBeInTheDocument();
    for (const source of ['Supervision', 'Operation', 'Slurm', 'Alerts']) {
      expect(tip.getByText(source)).toBeInTheDocument();
    }
    expect(tip.getByText(/Click to open/)).toBeInTheDocument();
    fireEvent.mouseOver(screen.getByRole('button', { name: /^mg1,/ }));
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    expect(within(screen.getByRole('tooltip')).getByText('mg1')).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByRole('button', { name: /^mg1,/ }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('says where a host is in the tooltip, without the rack of a host that has none', () => {
    const { source, tick } = handTicked(createSimulatorSource());
    renderMap('operator', <ClusterMap layer="fed" />, source);
    fireEvent.mouseOver(screen.getByRole('button', { name: /^c017,/ }));
    const tip = () => within(screen.getByRole('tooltip'));
    expect(tip().getByText('fn_compute, rack r01')).toBeInTheDocument();
    act(() => tick((s) => ({ ...s, hosts: s.hosts.map((h) => ({ ...h, rack: null })) })));
    expect(tip().getByText('fn_compute')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).not.toHaveTextContent(/rack|null/);
  });

  it('tells a viewer in the tooltip that host pages need the operator level', () => {
    renderMap('viewer', <ClusterMap layer="fed" />);
    fireEvent.mouseOver(screen.getByRole('button', { name: /^c017,/ }));
    const tip = within(screen.getByRole('tooltip'));
    expect(tip.getByText(/Host pages need the operator level/)).toBeInTheDocument();
    expect(tip.queryByText(/Click to open/)).not.toBeInTheDocument();
  });

  it('has a single tab stop, which the arrow keys move', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    const stops = () => cells().filter((c) => c.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    const first = stops()[0];
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(stops()).toHaveLength(1);
    expect(stops()[0]).not.toBe(first);
    expect(document.activeElement).toBe(stops()[0]);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  // A tick makes a new snapshot every second: drawing 488 hosts again for each kept a slow machine
  // busy from one tick to the next (#232).
  describe('on a tick', () => {
    const errorOn = (name: string) => (s: Snapshot) => ({
      ...s,
      hosts: s.hosts.map((h) => (h.name === name ? { ...h, fed: 'error' as const } : h)),
    });

    it('draws nothing again when no host looks different', () => {
      const { source, tick } = handTicked(createSimulatorSource());
      const onRender = vi.fn();
      renderMap(
        'operator',
        <Profiler id="map" onRender={onRender}>
          <ClusterMap layer="fed" />
        </Profiler>,
        source
      );
      onRender.mockClear();
      act(() => tick());
      expect(onRender).not.toHaveBeenCalled();
    });

    // The Overview is drawn again with each answer of its queries, and its cards with it.
    it('draws no mark again when the page around it is drawn again', () => {
      let redraw = () => {};
      function Page() {
        const [, count] = useState(0);
        useEffect(() => {
          redraw = () => count((n) => n + 1);
        }, []);
        return <ClusterMap layer="fed" />;
      }
      renderMap('operator', <Page />);
      vi.mocked(NodeGrid).mockClear();
      act(() => redraw());
      expect(vi.mocked(NodeGrid)).not.toHaveBeenCalled();
    });

    it('draws the new state of a host', () => {
      const { source, tick } = handTicked(createSimulatorSource());
      renderMap('operator', <ClusterMap layer="fed" />, source);
      expect(screen.getByRole('button', { name: 'mg1, OK' })).toBeInTheDocument();
      act(() => tick(errorOn('mg1')));
      expect(screen.getByRole('button', { name: 'mg1, Error' })).toBeInTheDocument();
    });

    it('keeps the open tooltip up to date, whatever the map draws', () => {
      const { source, tick } = handTicked(createSimulatorSource());
      renderMap('operator', <ClusterMap layer="fed" />, source);
      fireEvent.mouseOver(screen.getByRole('button', { name: 'mg1, OK' }));
      const tip = () => within(screen.getByRole('tooltip'));
      expect(tip().queryByText('BMC error')).not.toBeInTheDocument();
      act(() =>
        tick((s) => ({
          ...s,
          hosts: s.hosts.map((h) => (h.name === 'mg1' ? { ...h, power: 'bmc' as const } : h)),
        }))
      );
      expect(tip().getByText('BMC error')).toBeInTheDocument();
    });
  });

  describe('the effective node map style', () => {
    it('draws the states with the effective style', () => {
      const personal = { preset: 'shapes', states: {} } as const;
      const prefs = {
        preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle: personal },
      } as PreferencesContextValue;
      renderMap(
        'operator',
        <PreferencesContext value={prefs}>
          <ClusterMap layer="slurm" />
        </PreferencesContext>
      );
      const allocated = screen.getAllByRole('button', { name: /, Allocated/ })[0];
      const mark = allocated.querySelector('span');
      for (const c of nodeGridStateClass({ intent: 'neutral', fill: 'solid' })
        .trim()
        .split(/\s+/)) {
        expect(mark?.classList.contains(c), c).toBe(true);
      }
    });

    it('draws from a corrupt personal style', () => {
      localStorage.setItem(
        'bbui.preferences',
        JSON.stringify({
          version: 1,
          nodeMapStyle: { preset: 'bluebanquise', states: { slurm: { mix: { intent: 'plaid' } } } },
        })
      );
      renderMap(
        'operator',
        <PreferencesProvider>
          <ClusterMap layer="slurm" />
        </PreferencesProvider>
      );
      expect(cells()).toHaveLength(488);
      const mixed = screen.getAllByRole('button', { name: /, Mixed/ })[0];
      const mark = mixed.querySelector('span');
      for (const c of nodeGridStateClass({ intent: 'success', fill: 'half' }).trim().split(/\s+/)) {
        expect(mark?.classList.contains(c), c).toBe(true);
      }
    });
  });
});
