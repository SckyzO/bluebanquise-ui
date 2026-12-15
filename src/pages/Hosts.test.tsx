import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, type Role } from '../app/role';
import type { Host, Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { filterInput } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { DEFAULT_NODE_MAP_STYLE, lookOf } from '../components/nodeMapStyle';
import { Hosts } from './Hosts';

function Location() {
  const { pathname, search } = useLocation();
  return <output aria-label="Location">{pathname + search}</output>;
}

function SetSearch() {
  const navigate = useNavigate();
  return <button onClick={() => void navigate('/hosts?q=c')}>Set the search</button>;
}

function renderHosts(
  path = '/hosts',
  role: Role = 'operator',
  source: DataSource = createSimulatorSource()
) {
  return render(
    <DataSourceProvider source={source}>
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

describe('the Supervision and Slurm columns', () => {
  const column = (name: string) =>
    screen.getAllByRole('columnheader').findIndex((h) => h.textContent?.includes(name));
  const cellsOf = (name: string) => {
    const i = column(name);
    return bodyRows().map((row) => within(row).getAllByRole('cell')[i]?.textContent);
  };

  it('sorts the Supervision column worst first', () => {
    renderHosts();
    fireEvent.click(
      within(screen.getAllByRole('columnheader')[column('Supervision')] as HTMLElement).getByRole(
        'button',
        { name: 'Supervision' }
      )
    );
    const cells = cellsOf('Supervision');
    expect(cells[0]).toBe('Error');
    const rank = (c: string | undefined) =>
      ['Error', 'Unknown', 'Maintenance', 'OK'].indexOf(c ?? '');
    const known = cells.filter((c) => rank(c) >= 0).map(rank);
    expect(known).toEqual([...known].sort((a, b) => a - b));
  });

  it('filters the Slurm column on Drained', () => {
    renderHosts();
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Drained' }));
    const cells = cellsOf('Slurm');
    expect(cells.length).toBeGreaterThan(0);
    expect(new Set(cells)).toEqual(new Set(['Drained']));
  });

  it('"Not a Slurm node" keeps the hosts without Slurm', () => {
    renderHosts();
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Not a Slurm node' }));
    const cells = cellsOf('Slurm');
    expect(cells.length).toBeGreaterThan(0);
    expect(new Set(cells)).toEqual(new Set(['—']));
  });

  it('says why no host matches', () => {
    renderHosts('/hosts?q=nosuchhost');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Clear the search, the node set, the state chips or the column filters to see more.'
      )
    ).toBeInTheDocument();
  });

  // The simulator with hosts given by `shape`, so one page holds them all.
  const withHosts = (shape: (hosts: Host[]) => Host[]): DataSource => {
    const source = createSimulatorSource();
    let last: { from: Snapshot; to: Snapshot } | null = null;
    return {
      ...source,
      getSnapshot() {
        const from = source.getSnapshot();
        if (last?.from !== from) last = { from, to: { ...from, hosts: shape(from.hosts) } };
        return last.to;
      },
    };
  };
  const sortOn = (name: string) =>
    fireEvent.click(
      within(screen.getAllByRole('columnheader')[column(name)] as HTMLElement).getByRole('button', {
        name,
      })
    );

  it('puts the hosts Supervision does not report last when it sorts', () => {
    const source = withHosts((hosts) => {
      const pick = (state: string) => hosts.find((h) => h.packs.supervision === state) as Host;
      const unreported = (h: Host | undefined): Host => {
        const { supervision: _s, ...packs } = (h as Host).packs;
        void _s;
        return { ...(h as Host), name: 'zz-' + (h as Host).name, packs };
      };
      return [
        unreported(hosts[0]),
        pick('ok'),
        unreported(hosts[1]),
        pick('maintenance'),
        pick('unknown'),
        pick('error'),
      ];
    });
    renderHosts('/hosts', 'operator', source);
    sortOn('Supervision');
    expect(cellsOf('Supervision')).toEqual(['Error', 'Unknown', 'Maintenance', 'OK', '—', '—']);
  });

  it('sorts and filters a stale Slurm read as Unknown, distinct from no Slurm', () => {
    const source = withHosts((hosts) => {
      const pick = (state: Host['slurm']) => hosts.find((h) => h.slurm === state) as Host;
      const allocated = pick('alloc');
      return [
        pick('idle'),
        pick(null),
        pick('mix'),
        allocated,
        pick('drain'),
        pick('down'),
        { ...allocated, name: 'stale', packs: { ...allocated.packs, slurm: 'unknown' } },
      ];
    });
    renderHosts('/hosts', 'operator', source);
    sortOn('Slurm');
    expect(cellsOf('Slurm')).toEqual([
      'Down',
      'Unknown',
      'Drained',
      'Allocated',
      'Mixed',
      'Idle',
      '—',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unknown' }));
    expect(cellsOf('Host')).toEqual(['stale']);
  });
});

describe('Hosts Slurm badges', () => {
  it('shows Mixed and Allocated with their own marks', () => {
    const source = createSimulatorSource();
    const slurm = (state: string) =>
      source.getSnapshot().hosts.find((h) => h.slurm === state)?.name ?? '';
    renderHosts(`/hosts?nodes=${slurm('mix')},${slurm('alloc')}`, 'operator', source);
    const cellOf = (word: string) => screen.getByText(word).closest('td') as HTMLElement;
    const mark = (cell: HTMLElement) =>
      cell.querySelector('.forced-color-adjust-none') as HTMLElement;
    const look = (state: string) => lookOf(DEFAULT_NODE_MAP_STYLE, 'slurm', state);
    for (const [word, state, color] of [
      ['Mixed', 'mix', /teal/],
      ['Allocated', 'alloc', /violet/],
    ] as const) {
      const m = mark(cellOf(word));
      for (const c of nodeGridStateClass(look(state)).trim().split(/\s+/)) {
        expect(m.classList.contains(c), c).toBe(true);
      }
      expect(m.className).toMatch(color);
    }
  });
});
