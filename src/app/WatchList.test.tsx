import { LinkProvider, Sidebar, toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Host, Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import type { PackState } from '../data/wire';
import { createSimulatorSource } from '../sim';
import { AppLink } from './AppLink';
import { RoleContext, roleValue, type Role } from './role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { WatchList } from './WatchList';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function renderList(
  role: Role,
  {
    compact = false,
    rail = false,
    can = CAN_ALL,
    source = createSimulatorSource(),
  }: { compact?: boolean; rail?: boolean; can?: DataSource['can']; source?: DataSource } = {}
) {
  return render(
    <DataSourceProvider source={{ ...source, can }}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, can, () => {})}>
        <MemoryRouter>
          <LinkProvider component={AppLink}>
            <Routes>
              <Route
                path="/"
                element={
                  <Sidebar variant={compact ? 'compact' : 'default'} collapsed={rail}>
                    <WatchList compact={compact} rail={rail} />
                  </Sidebar>
                }
              />
              <Route path="/hosts/:name" element={<p>Host page</p>} />
            </Routes>
          </LinkProvider>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

describe('WatchList', () => {
  it('lists the hosts that need a look, 6 at most, with their state in words', () => {
    renderList('operator');
    expect(screen.getByText('Watch list')).toBeInTheDocument();
    const hosts = screen.getAllByRole('link', { name: /^[a-z]+\d+/ });
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.length).toBeLessThanOrEqual(6);
  });

  it('keeps the state word off the icon in the compact sidebar, for screen readers only', () => {
    renderList('operator', { compact: true });
    // The compact sidebar pins a badge on the corner of the icon: room for a count, not a word.
    const word = screen.getAllByText('Error')[0] as HTMLElement;
    expect(word).toHaveClass('sr-only');
    expect(screen.getAllByRole('link', { name: /Error/ }).length).toBeGreaterThan(0);
  });

  it('ends with a link to every host that needs a look, on the Hosts page', () => {
    renderList('viewer');
    expect(screen.getByRole('link', { name: /^See all \d+$/ })).toHaveAttribute(
      'href',
      '/hosts?state=error,unknown,maintenance'
    );
  });

  it('counts every host that needs a look at the end of its title, past the 6 it lists', () => {
    renderList('viewer');
    const seeAll = screen.getByRole('link', { name: /^See all \d+$/ });
    const total = seeAll.textContent!.replace('See all ', '');
    const title = screen.getByText('Watch list').parentElement!;
    expect(title.querySelector('[data-sidebar-section-badge]')).toHaveTextContent(
      new RegExp(`^${total}$`)
    );
  });

  it('links each host to its page for an operator, so it opens in a new tab too', () => {
    renderList('operator');
    const first = screen.getAllByRole('link', { name: /Error/ })[0] as HTMLElement;
    expect(first.getAttribute('href')).toMatch(/^\/hosts\/[a-z]+\d+$/);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    fireEvent.click(first);
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('links each host to its page for an operator on a source with no action', () => {
    renderList('operator', { can: CAN_NOTHING });
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('link', { name: /Error/ })[0]!);
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('shows a toast to a viewer', () => {
    renderList('viewer');
    expect(screen.queryByRole('link', { name: /Error/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement);
    expect(toast.warning).toHaveBeenCalledWith('Operator level needed', expect.anything());
    expect(screen.queryByText('Host page')).not.toBeInTheDocument();
  });
});

/** A cluster of `size` hosts, all OK but for `counts`; `change` makes its snapshot another one. */
function clusterOf(
  size: number,
  counts: Partial<Record<PackState, number>>,
  change: (s: Snapshot) => Snapshot = (s) => s
): DataSource {
  const source = createSimulatorSource();
  const from = source.getSnapshot();
  const states = Object.entries(counts).flatMap(([state, n]) =>
    Array.from({ length: n }, () => state as PackState)
  );
  const hosts = Array.from({ length: size }, (_, i): Host => ({
    ...from.hosts[0]!,
    name: `c${String(i + 1).padStart(5, '0')}`,
    fed: states[i] ?? 'ok',
  }));
  const inventory = hosts.map(({ name }) => ({ ...from.inventory[0]!, name }));
  const snapshot = change({ ...from, hosts, inventory });
  return { ...source, getSnapshot: () => snapshot };
}

/** Supervision, which the site has, has not answered yet. */
const waitingForSupervision = (s: Snapshot): Snapshot => ({
  ...s,
  reads: {
    ...s.reads,
    supervisionSummary: { ...s.reads.supervisionSummary, asOf: null },
  },
});

describe('WatchList of a large cluster', () => {
  const COUNTS = { error: 127, unknown: 35, maintenance: 318 };
  const links = () =>
    screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);

  it.each<Role>(['operator', 'viewer'])('has a line per state for a %s', (role) => {
    renderList(role, { source: clusterOf(1001, COUNTS) });
    expect(links()).toEqual([
      ['Error127', '/hosts?state=error'],
      ['Unknown35', '/hosts?state=unknown'],
      ['Maintenance318', '/hosts?state=maintenance'],
    ]);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    const title = screen.getByText('Watch list').parentElement!;
    expect(title.querySelector('[data-sidebar-section-badge]')).toHaveTextContent(/^480$/);
  });

  it('writes the thousands with a space, in the title too', () => {
    renderList('viewer', { source: clusterOf(9000, { error: 1200, unknown: 34 }) });
    expect(links()[0]![0]).toBe('Error1\u00a0200');
    const title = screen.getByText('Watch list').parentElement!;
    expect(title.querySelector('[data-sidebar-section-badge]')!.textContent).toBe('1\u00a0234');
  });

  it('has no line for a state that no host is in', () => {
    renderList('viewer', { source: clusterOf(1001, { maintenance: 2 }) });
    expect(links()).toEqual([['Maintenance2', '/hosts?state=maintenance']]);
  });

  it('is not there when every host is OK', () => {
    renderList('viewer', { source: clusterOf(1001, {}) });
    expect(screen.queryByText('Watch list')).toBeNull();
    expect(links()).toEqual([]);
  });

  it('leaves the unknown hosts out while a pack is waited for', () => {
    renderList('viewer', { source: clusterOf(1001, COUNTS, waitingForSupervision) });
    expect(links()).toEqual([
      ['Error127', '/hosts?state=error'],
      ['Maintenance318', '/hosts?state=maintenance'],
    ]);
  });

  it('says that no host has data yet when a pack is waited for and no other says anything', () => {
    renderList('viewer', { source: clusterOf(1001, { unknown: 1001 }, waitingForSupervision) });
    expect(links()).toEqual([['No host data yet', '/hosts']]);
  });

  it('says the state and the count in the name of each line, collapsed or compact', () => {
    const source = clusterOf(1001, COUNTS);
    const { unmount } = renderList('viewer', { source, rail: true });
    expect(screen.getByRole('link', { name: 'Error 127' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Maintenance 318' })).toBeInTheDocument();
    unmount();
    renderList('viewer', { source, compact: true });
    // A browser puts a space between the two, which jsdom does not lay out.
    expect(screen.getByRole('link', { name: /^Error ?127$/ })).toBeInTheDocument();
  });

  it('starts above 1,000 hosts', () => {
    renderList('viewer', { source: clusterOf(1000, COUNTS) });
    expect(screen.getByRole('link', { name: 'See all 480' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(6);
  });
});
