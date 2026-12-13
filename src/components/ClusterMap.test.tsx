import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { ClusterMap } from './ClusterMap';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function renderMap(role: Role, map: ReactNode) {
  return render(
    <DataSourceProvider source={createSimulatorSource()}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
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
    expect(legend.getByText(/Error under maintenance/)).toBeInTheDocument();
  });

  it('draws only the groups it is given', () => {
    renderMap('operator', <ClusterMap layer="slurm" groups={['fn_gpu']} />);
    expect(cells()).toHaveLength(64);
  });

  it('counts in the legend only the hosts it draws', () => {
    renderMap('operator', <ClusterMap layer="slurm" groups={['fn_gpu']} />);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    const counts = legend
      .getAllByRole('listitem')
      .map((item) => Number(item.textContent?.match(/\d+$/)?.[0]));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(64);
    expect(legend.getByText(/Not a Slurm node/)).toHaveTextContent(/ 0$/);
  });

  it('counts errors under maintenance only among the hosts it draws', () => {
    renderMap('operator', <ClusterMap layer="fed" groups={['fn_gpu']} />);
    const legend = within(screen.getByRole('list', { name: 'Legend' }));
    expect(legend.getByText(/Error under maintenance/)).toHaveTextContent(/ 0$/);
  });

  it('opens the host page when an operator clicks a cell', () => {
    renderMap('operator', <ClusterMap layer="fed" />);
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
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
    fireEvent.pointerMove(screen.getByRole('button', { name: /^c017,/ }));
    const tip = within(screen.getByRole('tooltip'));
    expect(tip.getByText('c017')).toBeInTheDocument();
    for (const source of ['Supervision', 'Operation', 'Slurm', 'Alerts']) {
      expect(tip.getByText(source)).toBeInTheDocument();
    }
    expect(tip.getByText(/click to open/)).toBeInTheDocument();
    fireEvent.pointerLeave(screen.getByRole('group', { name: /Cluster map/ }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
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
});
