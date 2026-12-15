import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import { DataSourceProvider } from '../data/source';
import { filterInput } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import { Hosts } from './Hosts';

function Location() {
  const { pathname, search } = useLocation();
  return <output aria-label="Location">{pathname + search}</output>;
}

function SetSearch() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate('/hosts?q=c')}>Set the search</button>;
}

function renderHosts(path = '/hosts', role: Role = 'operator') {
  return render(
    <DataSourceProvider source={createSimulatorSource()}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/hosts" element={<Hosts />} />
            <Route path="/hosts/:name" element={<p>Host page</p>} />
          </Routes>
          <Location />
          <SetSearch />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

const chip = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const bodyRows = () =>
  screen.getAllByRole('row').filter((row) => within(row).queryAllByRole('cell').length > 0);

describe('the filter the / key reaches', () => {
  it('is the search box of the table', () => {
    renderHosts();
    const input = filterInput();
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input).toBe(screen.getByRole('searchbox'));
  });
});

describe('Hosts', () => {
  it('lists every host of the cluster, with no state picked', () => {
    renderHosts();
    expect(screen.getByRole('heading', { level: 1, name: 'Hosts' })).toBeInTheDocument();
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    for (const state of ['Error', 'Unknown', 'Maintenance', 'OK']) {
      expect(chip(state)).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('opens on the states of the URL, the hosts that need a look first', () => {
    renderHosts('/hosts?state=error,unknown,maintenance');
    expect(chip('Error')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/^\d+ of 488 hosts/)).toBeInTheDocument();
    // The State column, the second: a pack column may still say OK for a host that is not.
    const stateOf = (row: HTMLElement) => within(row).getAllByRole('cell')[1]?.textContent;
    expect(stateOf(bodyRows()[0] as HTMLElement)).toBe('Error');
    expect(bodyRows().map(stateOf)).not.toContain('OK');
  });

  it('?nodes=c[001-004] lists those four hosts, and the Nodes tag brings every host back', () => {
    renderHosts('/hosts?nodes=c[001-004]');
    expect(screen.getByText(/^4 of 488 hosts/)).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent(/^\/hosts$/);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(screen.queryByText('Nodes c[001-004]')).toBeNull();
  });

  it('keeps the Nodes tag out of the State group', () => {
    renderHosts('/hosts?nodes=c[001-004]');
    const group = screen.getByRole('group', { name: 'State' });
    const tag = screen.getByText('Nodes c[001-004]');
    expect(group).not.toContainElement(tag);
  });

  it('applies nodes, state and q together, and the Nodes tag leaves state and q alone', () => {
    renderHosts('/hosts?nodes=c[001-004]&state=ok&q=c00');
    const location = () => screen.getByRole('status', { name: 'Location' });
    expect(location()).toHaveTextContent('/hosts?nodes=c[001-004]&state=ok&q=c00');
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox')).toHaveValue('c00');
    const names = bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent);
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThanOrEqual(4);
    for (const name of names) expect(name).toMatch(/^c00[1-4]/);
    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    expect(location()).toHaveTextContent(/^\/hosts\?(state=ok&q=c00|q=c00&state=ok)$/);
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox')).toHaveValue('c00');
    expect(screen.queryByText(/^Nodes /)).toBeNull();
  });

  it.each(['c[001-', 'c[480-500]', 'nope'])(
    'a nodes value that does not parse, or names a host not in the inventory (%s), lists every host and shows no tag',
    (nodes) => {
      renderHosts(`/hosts?nodes=${encodeURIComponent(nodes)}`);
      expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
      expect(screen.queryByText(/^Nodes /)).toBeNull();
    }
  );

  it('writes the picked states in the URL', () => {
    renderHosts();
    fireEvent.click(chip('Maintenance'));
    fireEvent.click(chip('Error'));
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent(
      '/hosts?state=error%2Cmaintenance'
    );
  });

  it('the search goes to ?q=, and ?q= fills the search', () => {
    renderHosts();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'c001' } });
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent('/hosts?q=c001');
    fireEvent.click(chip('Error'));
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent(
      '/hosts?q=c001&state=error'
    );
  });

  it('a search set from the URL on page 3 shows page 1', () => {
    renderHosts();
    const page = (n: number) => screen.getByRole('button', { name: new RegExp(`^(Page )?${n}$`) });
    fireEvent.click(page(3));
    expect(page(3)).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Set the search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('c');
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('says no host matches the filters when a search empties the table', () => {
    renderHosts('/hosts?q=nosuchhost');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
  });

  it('opens on the search of the URL', () => {
    renderHosts('/hosts?q=c001');
    expect(screen.getByRole('searchbox')).toHaveValue('c001');
    expect(bodyRows().length).toBeLessThan(50);
    expect(within(bodyRows()[0] as HTMLElement).getByText('c001')).toBeInTheDocument();
  });

  it('links each host to its page for an operator', () => {
    renderHosts('/hosts?state=error');
    const link = within(bodyRows()[0] as HTMLElement).getByRole('link');
    expect(link.getAttribute('href')).toMatch(/^\/hosts\/[a-z]+\d+$/);
  });

  it('gives a viewer the list without links, as host pages need the operator level', () => {
    renderHosts('/hosts?state=error', 'viewer');
    expect(within(bodyRows()[0] as HTMLElement).queryByRole('link')).toBeNull();
    expect(screen.getByText(/Host pages need the operator level/)).toBeInTheDocument();
  });
});
