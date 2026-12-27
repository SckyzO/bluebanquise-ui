import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import type { Host, ProbeGroup, Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { filterInput } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import { LinkProvider, nodeGridStateClass } from '@sckyzo/cosmos-react';
import { DEFAULT_NODE_MAP_STYLE, lookOf } from '../components/nodeMapStyle';
import { Hosts } from './Hosts';

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

function Location() {
  const { pathname, search } = useLocation();
  return <output aria-label="Location">{pathname + search}</output>;
}

function Navigation() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => void navigate('/hosts?q=c')}>Set the search</button>
      <button onClick={() => void navigate(-1)}>Go back</button>
    </>
  );
}

function renderHosts(
  path = '/hosts',
  role: Role = 'operator',
  source: DataSource = createSimulatorSource()
) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter initialEntries={[path]}>
          <LinkProvider component={AppLink}>
            <Routes>
              <Route path="/hosts" element={<Hosts />} />
              <Route path="/hosts/:name" element={<p>Host page</p>} />
            </Routes>
          </LinkProvider>
          <Location />
          <Navigation />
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

describe('the tabs and the group filter', () => {
  const location = () => screen.getByRole('status', { name: 'Location' });
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const names = () => bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent);
  const groupTag = () => screen.queryByRole('button', { name: /^Remove Group / });

  /** The simulator, whose groups come when the test says: `answer` gives them, `refuse` an error. */
  function heldGroups() {
    const real = createSimulatorSource();
    const asked: { answer: (g: ProbeGroup[]) => void; refuse: (e: Error) => void }[] = [];
    const queryProbeGroups = vi.fn(
      () => new Promise<ProbeGroup[]>((answer, refuse) => asked.push({ answer, refuse }))
    );
    return {
      source: { ...real, queryProbeGroups } as DataSource,
      queryProbeGroups,
      answer: async (n = 0) => {
        const groups = await real.queryProbeGroups();
        await act(async () => asked[n]!.answer(groups));
      },
      refuse: (n = 0) => act(async () => asked[n]!.refuse(new Error('The groups are away.'))),
    };
  }

  /** The page once its groups have come. */
  async function renderReady(path: string) {
    const held = heldGroups();
    renderHosts(path, 'operator', held.source);
    await held.answer();
  }

  it('?group=rack_g03 lists its 16 hosts, and its tag brings every host back', async () => {
    await renderReady('/hosts?group=rack_g03&range=1h');
    // The count of the group is beside its tag: the header's "need a look" is the cluster's.
    expect(screen.getByText('16 of 488 hosts')).toBeInTheDocument();
    expect(screen.getByText(/^488 hosts, \d+ need a look$/)).toBeInTheDocument();
    expect(names().sort()).toEqual(Array.from({ length: 16 }, (_, i) => `g0${String(i + 33)}`));
    expect(groupTag()).toHaveAccessibleName('Remove Group rack_g03');
    expect(screen.getByRole('group', { name: 'State' })).not.toContainElement(groupTag());
    fireEvent.click(groupTag()!);
    expect(location()).toHaveTextContent(/^\/hosts\?range=1h$/);
    expect(screen.queryByText(/ of 488 hosts/)).toBeNull();
    expect(groupTag()).toBeNull();
  });

  it('applies the group with the states, the node set and the search', async () => {
    await renderReady('/hosts?group=rack_g03&nodes=g[030-040]&state=ok&q=g034');
    // g033 to g040 are in both.
    expect(screen.getByText('8 of 488 hosts')).toBeInTheDocument();
    expect(names()).toEqual(['g034']);
    fireEvent.click(chip('OK'));
    fireEvent.click(chip('Error'));
    expect(screen.getByText(/^0 of 488 hosts/)).toBeInTheDocument();
    const params = () =>
      Object.fromEntries(new URLSearchParams(location().textContent!.split('?')[1]));
    const others = { nodes: 'g[030-040]', state: 'error', q: 'g034' };
    expect(params()).toEqual({ group: 'rack_g03', ...others });
    fireEvent.click(groupTag()!);
    expect(params()).toEqual(others);
    // With no group, the header counts the filtered hosts.
    expect(screen.getByText(/^0 of 488 hosts, \d+ need a look$/)).toBeInTheDocument();
  });

  it('waits for the members of the group: no host, and no word that none matches', async () => {
    const held = heldGroups();
    renderHosts('/hosts?group=rack_g03&state=ok', 'operator', held.source);
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('link', { name: /^[a-z]+\d+$/ })).toBeNull();
    expect(screen.queryByText('No host matches these filters')).toBeNull();
    // Nor a count it does not know.
    expect(screen.queryByText(/ of 488 hosts/)).toBeNull();
    expect(groupTag()).toBeInTheDocument();
    await held.answer();
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-busy');
    expect(bodyRows()).toHaveLength(16);
  });

  it('its tag, removed while the groups load, gives every host at once', async () => {
    const held = heldGroups();
    renderHosts('/hosts?group=rack_g03', 'operator', held.source);
    fireEvent.click(groupTag()!);
    expect(location()).toHaveTextContent(/^\/hosts$/);
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-busy');
    await held.answer();
    expect(bodyRows()).toHaveLength(50);
  });

  it('its tag, removed after an error, gives every host and no error', async () => {
    const held = heldGroups();
    renderHosts('/hosts?group=rack_g03', 'operator', held.source);
    await held.refuse();
    fireEvent.click(groupTag()!);
    expect(screen.queryByText('The groups are away.')).toBeNull();
    expect(bodyRows()).toHaveLength(50);
  });

  it('says that the groups could not be read, and asks again on Retry', async () => {
    const held = heldGroups();
    renderHosts('/hosts?group=rack_g03', 'operator', held.source);
    await held.refuse();
    expect(screen.getByText('The groups are away.')).toBeInTheDocument();
    // In place of the table, whose width would center the error off a phone's screen.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/ of 488 hosts/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText('The groups are away.')).toBeNull();
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    await held.answer(1);
    expect(bodyRows()).toHaveLength(16);
  });

  it('without ?group=, lists the hosts before the groups come, and whether they come or not', async () => {
    const held = heldGroups();
    renderHosts('/hosts', 'operator', held.source);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-busy');
    expect(tab(/^Groups/)).toHaveTextContent(/^Groups$/);
    await held.refuse();
    expect(bodyRows()).toHaveLength(50);
    expect(tab(/^Groups/)).toHaveTextContent(/^Groups$/);
  });

  it('an unknown group keeps its tag and matches no host', async () => {
    await renderReady('/hosts?group=nope');
    expect(groupTag()).toHaveAccessibleName('Remove Group nope');
    expect(screen.getByText('0 of 488 hosts')).toBeInTheDocument();
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Clear the search, the group, the node set, the state chips or the column filters to see more.'
      )
    ).toBeInTheDocument();
  });

  it('an empty ?group= is no filter', async () => {
    await renderReady('/hosts?group=');
    expect(groupTag()).toBeNull();
    expect(bodyRows()).toHaveLength(50);
  });

  it('goes from one tab to the other, with the counts, and keeps the other parameters', async () => {
    await renderReady('/hosts?state=error');
    expect(tab(/^Hosts/)).toHaveTextContent(/^Hosts488$/);
    expect(tab(/^Hosts/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/^Groups/)).toHaveTextContent(/^Groups12$/);
    fireEvent.click(tab(/^Groups/));
    expect(location()).toHaveTextContent(/^\/hosts\?state=error&tab=groups$/);
    expect(tab(/^Groups/)).toHaveAttribute('aria-selected', 'true');
    // The header stays, and counts no filtered host over a list of groups.
    expect(screen.getByRole('heading', { level: 1, name: 'Hosts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save filter' })).toBeInTheDocument();
    expect(screen.getByText(/^488 hosts, \d+ need a look$/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'State' })).toBeNull();
    fireEvent.click(tab(/^Hosts/));
    expect(location()).toHaveTextContent(/^\/hosts\?state=error$/);
    expect(chip('Error')).toHaveAttribute('aria-pressed', 'true');
  });

  it('an unknown ?tab= is the Hosts tab', async () => {
    await renderReady('/hosts?tab=nope');
    expect(tab(/^Hosts/)).toHaveAttribute('aria-selected', 'true');
  });

  it.each(['/hosts?tab=groups', '/hosts?group=fn_gpu', '/hosts?tab=groups&group=fn_gpu'])(
    'a viewer gets the plain list on %s, and the groups are not asked for',
    (path) => {
      const held = heldGroups();
      renderHosts(path, 'viewer', held.source);
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(groupTag()).toBeNull();
      expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
      expect(bodyRows()).toHaveLength(50);
      expect(held.queryProbeGroups).not.toHaveBeenCalled();
    }
  );

  it('gives an operator the links, the tabs and the group filter on a source that only reads', async () => {
    const held = heldGroups();
    renderHosts('/hosts?group=rack_g03', 'operator', { ...held.source, can: CAN_NOTHING });
    await held.answer();
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(groupTag()).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(16);
    expect(within(bodyRows()[0]!).getByRole('link').getAttribute('href')).toMatch(
      /^\/hosts\/g\d+$/
    );
  });

  it('follows a role that changes while the page is open', async () => {
    const held = heldGroups();
    const page = (role: Role) => (
      <DataSourceProvider source={held.source}>
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
          <MemoryRouter initialEntries={['/hosts?group=rack_g03']}>
            <Hosts />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    );
    const { rerender } = render(page('viewer'));
    expect(bodyRows()).toHaveLength(50);
    rerender(page('operator'));
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    await held.answer();
    expect(bodyRows()).toHaveLength(16);
    rerender(page('viewer'));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(groupTag()).toBeNull();
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(held.queryProbeGroups).toHaveBeenCalledTimes(1);
  });
});

describe('the table across the tabs, the filters and an error', () => {
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const names = () => bodyRows().map((row) => within(row).getAllByRole('cell')[0]?.textContent);
  const page = (n: number) => screen.getByRole('button', { name: new RegExp(`^(Page )?${n}$`) });
  const sortOn = (label: string) =>
    fireEvent.click(
      within(screen.getByRole('columnheader', { name: new RegExp(label) })).getByRole('button', {
        name: label,
      })
    );
  const pickSlurm = (state: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: state }));
  };
  const list = () => screen.getByRole('group', { name: 'Host list' });
  const location = () => screen.getByRole('status', { name: 'Location' });

  /** The page with its groups read, or refused as many times as `failures` says first. */
  async function open(path: string, failures = 0) {
    const real = createSimulatorSource();
    let left = failures;
    const queryProbeGroups = () =>
      left-- > 0 ? Promise.reject(new Error('The groups are away.')) : real.queryProbeGroups();
    await act(async () => {
      renderHosts(path, 'operator', { ...real, queryProbeGroups });
    });
  }

  it('comes back from the Groups tab with its sort, its page and its column filters', async () => {
    await open('/hosts');
    pickSlurm('Idle');
    sortOn('Host');
    sortOn('Host');
    fireEvent.click(page(2));
    const before = names();
    fireEvent.click(tab(/^Groups/));
    expect(screen.queryByRole('group', { name: 'State' })).toBeNull();
    fireEvent.click(tab(/^Hosts/));
    expect(page(2)).toHaveAttribute('aria-current', 'page');
    expect(names()).toEqual(before);
  });

  it('comes back from the Groups tab with every host still on one page', async () => {
    await open('/hosts');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(names()).toHaveLength(488);
    fireEvent.click(tab(/^Groups/));
    fireEvent.click(tab(/^Hosts/));
    expect(names()).toHaveLength(488);
    fireEvent.click(screen.getByRole('button', { name: 'Show paginated' }));
    expect(names()).toHaveLength(50);
  });

  it('opens a group from the Groups tab without the column filters, in the same order', async () => {
    await open('/hosts');
    pickSlurm('Not a Slurm node');
    sortOn('Host');
    sortOn('Host');
    fireEvent.click(tab(/^Groups/));
    fireEvent.click(screen.getAllByRole('link', { name: 'rack_g03' })[0]!);
    expect(screen.getByText('16 of 488 hosts')).toBeInTheDocument();
    expect(names()).toEqual(Array.from({ length: 16 }, (_, i) => `g0${String(48 - i)}`));
  });

  it('opens the group that was already picked without the column filters too', async () => {
    await open('/hosts?group=rack_g03');
    pickSlurm('Not a Slurm node');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
    fireEvent.click(tab(/^Groups/));
    fireEvent.click(screen.getAllByRole('link', { name: 'rack_g03' })[0]!);
    expect(names()).toHaveLength(16);
  });

  it('gives the Groups tab back its kind, its search and its sort, after a group or a tab', async () => {
    await open('/hosts?tab=groups');
    fireEvent.click(chip('Function'));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'fn_' } });
    sortOn('Group');
    sortOn('Group');
    const before = names();
    expect(before).toHaveLength(6);
    expect(before).toEqual([...before].sort().reverse());
    const kept = () => {
      expect(chip('Function')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('searchbox')).toHaveValue('fn_');
      expect(names()).toEqual(before);
    };
    fireEvent.click(tab(/^Hosts/));
    // The search of the hosts is another one.
    expect(screen.getByRole('searchbox')).toHaveValue('');
    fireEvent.click(tab(/^Groups/));
    kept();
    fireEvent.click(screen.getAllByRole('link', { name: 'fn_gpu' })[0]!);
    expect(location()).toHaveTextContent(/^\/hosts\?group=fn_gpu$/);
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(location()).toHaveTextContent(/^\/hosts\?tab=groups$/);
    kept();
  });

  it.each([
    [
      'the group',
      '/hosts?group=fn_compute',
      () => screen.getByRole('button', { name: /^Remove Group/ }),
    ],
    [
      'the node set',
      '/hosts?nodes=c[001-200]',
      () => screen.getByRole('button', { name: /remove/i }),
    ],
    ['the states', '/hosts', () => chip('OK')],
  ])('goes back to its first page when %s changes', async (_, path, control) => {
    await open(path);
    fireEvent.click(page(3));
    expect(page(3)).toHaveAttribute('aria-current', 'page');
    fireEvent.click(control());
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('takes the focus when a tag is removed', async () => {
    await open('/hosts?group=rack_g03&nodes=g[030-040]');
    for (const name of [/^Remove Group/, /remove/i]) {
      const remove = screen.getByRole('button', { name });
      remove.focus();
      fireEvent.click(remove);
      expect(remove).not.toBeInTheDocument();
      expect(list()).toHaveFocus();
    }
    expect(list()).toContainElement(screen.getByRole('table'));
  });

  it('keeps the focus from one Retry to the next, until the groups come', async () => {
    await open('/hosts?group=rack_g03', 2);
    for (const left of [1, 0]) {
      const retry = screen.getByRole('button', { name: 'Try again' });
      retry.focus();
      await act(async () => fireEvent.click(retry));
      expect(retry).not.toBeInTheDocument();
      expect(screen.queryAllByText('The groups are away.')).toHaveLength(left);
      expect(list()).toHaveFocus();
    }
    expect(names()).toHaveLength(16);
  });

  it.each([
    [
      'the group already picked',
      '/hosts?group=fn_compute',
      () => screen.getAllByRole('link', { name: 'fn_compute' })[0]!,
    ],
    ['a search', '/hosts', () => screen.getByRole('button', { name: 'Set the search' })],
  ])('opens on its first page from the Groups tab, on a link to %s', async (_, path, link) => {
    await open(path);
    fireEvent.click(page(2));
    fireEvent.click(tab(/^Groups/));
    fireEvent.click(link());
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('keeps its sort through an error of the groups in its place', async () => {
    await open('/hosts?group=rack_g03', 1);
    fireEvent.click(screen.getByRole('button', { name: /^Remove Group/ }));
    sortOn('Host');
    sortOn('Host');
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('table')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
    expect(names()).toEqual(Array.from({ length: 16 }, (_, i) => `g0${String(48 - i)}`));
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

  const bare = (h: Host): Host => ({ ...h, rack: null, hw: null, os: null });

  it('has no Rack column and no Rack filter when no host has a rack', () => {
    renderHosts(
      '/hosts',
      'operator',
      withHosts((hosts) => hosts.map(bare))
    );
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Host',
      'State',
      'Group',
      'Supervision',
      'Power',
      'Slurm',
    ]);
    expect(screen.queryByRole('button', { name: 'Filter Rack' })).not.toBeInTheDocument();
    expect(screen.queryByText(/null/)).not.toBeInTheDocument();
  });

  it('reads "Unknown" for a host with no rack among others, last in both orders, and filters on it', () => {
    const source = withHosts((hosts) => {
      const named = (name: string) => hosts.find((h) => h.name === name) as Host;
      return [bare(named('c001')), named('c040'), named('c002')];
    });
    renderHosts('/hosts', 'operator', source);
    expect(cellsOf('Rack')).toEqual(['Unknown', 'r01', 'r02']);
    sortOn('Rack');
    expect(cellsOf('Rack')).toEqual(['r01', 'r02', 'Unknown']);
    sortOn('Rack');
    expect(cellsOf('Rack')).toEqual(['r02', 'r01', 'Unknown']);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Rack' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unknown' }));
    expect(cellsOf('Host')).toEqual(['c001']);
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
