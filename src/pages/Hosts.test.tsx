import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLink } from '../app/AppLink';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import type { Host, ProbeGroup, Snapshot } from '../data/model';
import { ReadError } from '../data/readError';
import { DataSourceProvider, type DataSource } from '../data/source';
import { filterInput } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import { createWorld, DEFAULT_SEED } from '../sim/world';
import { heldAnswer } from '../test-answer';
import { setWindowWidth } from '../test-window';
import { LinkProvider, nodeGridStateClass } from '@sckyzo/cosmos-react';
import { DEFAULT_NODE_MAP_STYLE, lookOf } from '../components/nodeMapStyle';
import { openProbePanel } from '../components/probes/fixtures/openPanel';
import { Cut } from '../components/table/cells';
import { Hosts } from './Hosts';

// The cells as they are, counted: a test looks at whether a table draws its rows again.
vi.mock('../components/table/cells', async (importOriginal) => {
  const real = await importOriginal<typeof import('../components/table/cells')>();
  return { ...real, Cut: vi.fn(real.Cut) };
});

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
  source: DataSource = createSimulatorSource(),
  /** False draws a navigation at once, with what else changes then, and not in a render of its own. */
  useTransitions?: false
) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter initialEntries={[path]} useTransitions={useTransitions}>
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

const column = (name: string) =>
  screen.getAllByRole('columnheader').findIndex((h) => h.textContent?.includes(name));
const cellsOf = (name: string) => {
  const i = column(name);
  return bodyRows().map((row) => within(row).getAllByRole('cell')[i]?.textContent);
};

/** The simulator with hosts given by `shape`, so one page holds them all. */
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

const ALL_COLUMNS = [
  'Host',
  'State',
  'For',
  'Reason',
  'Supervision',
  'Power',
  'Slurm',
  'Group',
  'Rack',
];
/** The names of the columns, without the one of the boxes, which has none. */
const headers = () =>
  screen
    .getAllByRole('columnheader')
    .map((h) => h.textContent)
    .filter((name) => name !== '');
/** The hosts of a phone. */
const cards = () => screen.getAllByRole('listitem').filter((li) => li.dataset.rowKey !== undefined);
const nodesField = () => screen.getByRole('textbox', { name: 'Nodes' });
/** Writes a node set in its field, and leaves the field. */
const setNodes = (text: string) => {
  fireEvent.change(nodesField(), { target: { value: text } });
  fireEvent.blur(nodesField());
};
const hostNamed = (hosts: Host[], name: string) => hosts.find((h) => h.name === name)!;

/** For a test that draws the 488 rows twice: 1.7 s of work, and three times that in the CI. */
const EVERY_ROW = { timeout: 20_000 };

describe('the filter the / key reaches', () => {
  it('is the search of the list', () => {
    renderHosts();
    const input = filterInput();
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input).toBe(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }));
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

  it('writes a count of thousands with a space', async () => {
    const large = createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'large'));
    renderHosts('/hosts?group=fn_compute', 'operator', large);
    expect(screen.getByText(/^10 000 hosts, /)).toBeInTheDocument();
    expect(await screen.findByText(/^8 960 of 10 000 hosts$/)).toBeInTheDocument();
  }, 20_000);

  it('opens on the states of the URL, the hosts that need a look first', () => {
    renderHosts('/hosts?state=error,unknown,maintenance');
    expect(chip('Error')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/^\d+ of 488 hosts/)).toBeInTheDocument();
    // The State column: a pack column may still say OK for a host that is not.
    expect(cellsOf('State')[0]).toBe('Error');
    expect(cellsOf('State')).not.toContain('OK');
  });

  it('applies nodes, state and q together, and an emptied Nodes field leaves state and q alone', () => {
    renderHosts('/hosts?nodes=c[001-004]&state=ok&q=c00');
    const location = () => screen.getByRole('status', { name: 'Location' });
    expect(location()).toHaveTextContent('/hosts?nodes=c[001-004]&state=ok&q=c00');
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('c00');
    const names = cellsOf('Host');
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThanOrEqual(4);
    for (const name of names) expect(name).toMatch(/^c00[1-4]/);
    setNodes('');
    expect(location()).toHaveTextContent(/^\/hosts\?(state=ok&q=c00|q=c00&state=ok)$/);
    expect(chip('OK')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('c00');
  });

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
    fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
      target: { value: 'c001' },
    });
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
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('c');
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('says no host matches the filters when a search empties the table', () => {
    renderHosts('/hosts?q=nosuchhost');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
  });

  it('opens on the search of the URL', () => {
    renderHosts('/hosts?q=c001');
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue(
      'c001'
    );
    expect(bodyRows().length).toBeLessThan(50);
    expect(within(bodyRows()[0] as HTMLElement).getByText('c001')).toBeInTheDocument();
  });

  it('links each host to its page for an operator', () => {
    renderHosts('/hosts?state=error');
    const [row] = bodyRows();
    const name = cellsOf('Host')[0]!;
    expect(name).toMatch(/^[a-z]+\d+$/);
    expect(within(row!).getByRole('link', { name })).toHaveAttribute('href', `/hosts/${name}`);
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
  const names = () => cellsOf('Host');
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
    'a viewer gets every host on %s, with no Groups tab, and the groups are not asked for',
    (path) => {
      const held = heldGroups();
      renderHosts(path, 'viewer', held.source);
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Hosts488', 'Racks17']);
      expect(tab(/^Hosts/)).toHaveAttribute('aria-selected', 'true');
      expect(groupTag()).toBeNull();
      expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
      expect(bodyRows()).toHaveLength(50);
      expect(held.queryProbeGroups).not.toHaveBeenCalled();
    }
  );

  it('gives an operator the links, the tabs and the group filter on a source with no action', async () => {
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
    expect(screen.queryByRole('tab', { name: /^Groups/ })).toBeNull();
    expect(groupTag()).toBeNull();
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(held.queryProbeGroups).toHaveBeenCalledTimes(1);
  });
});

describe('Add a probe', () => {
  const button = () => screen.queryByRole('button', { name: 'Add a probe' });
  const tab = (name: RegExp) => screen.getByRole('tab', { name });

  /** The simulator, whose groups the test gives or refuses, one question after the other. */
  function heldGroups() {
    const real = createSimulatorSource();
    const asked: ReturnType<typeof heldAnswer<ProbeGroup[]>>[] = [];
    const queryProbeGroups = () => {
      asked.push(heldAnswer());
      return asked.at(-1)!.answer;
    };
    return {
      source: { ...real, queryProbeGroups } as DataSource,
      answer: async () => {
        const groups = await real.queryProbeGroups();
        await act(async () => asked.at(-1)!.resolve(groups));
      },
      refuse: (why: Error) => act(async () => asked.at(-1)!.reject(why)),
    };
  }

  const page = (source: DataSource, role: Role, path: string) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter initialEntries={[path]}>
          <Hosts />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );

  it('is on the Groups tab, not on the Hosts one', async () => {
    const held = heldGroups();
    render(page(held.source, 'operator', '/hosts'));
    await held.answer();
    expect(button()).toBeNull();
    fireEvent.click(tab(/^Groups/));
    expect(button()).toBeInTheDocument();
    fireEvent.click(tab(/^Hosts/));
    expect(button()).toBeNull();
  });

  it('is on the hosts of a site that does not give its groups, whatever BBUI may do there', async () => {
    const held = heldGroups();
    render(page({ ...held.source, can: CAN_NOTHING }, 'operator', '/hosts'));
    await held.refuse(new ReadError('absent', 'Not there.'));
    expect(screen.queryByRole('tab', { name: /^Groups/ })).toBeNull();
    expect(button()).toBeInTheDocument();
  });

  it.each(['/hosts', '/hosts?tab=groups'])('is nowhere on %s before the groups answer', (path) => {
    render(page(heldGroups().source, 'operator', path));
    expect(button()).toBeNull();
  });

  it('is on the Groups tab when they could not be read, and while they are asked again', async () => {
    const held = heldGroups();
    render(page(held.source, 'operator', '/hosts?tab=groups'));
    await held.refuse(new ReadError('down', 'The groups are away.'));
    expect(button()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText('The groups are away.')).toBeNull();
    expect(button()).toBeInTheDocument();
  });

  it.each(['/hosts', '/hosts?tab=groups'])('is nowhere on %s for a viewer', async (path) => {
    await act(async () => void render(page(createSimulatorSource(), 'viewer', path)));
    expect(button()).toBeNull();
  });

  it('opens the panel on Groups, and gives its place back to the focus', async () => {
    const held = heldGroups();
    render(page(held.source, 'operator', '/hosts?tab=groups'));
    await held.answer();
    const panel = await openProbePanel();
    expect(panel.getByRole('radio', { name: 'Groups' })).toBeChecked();
    fireEvent.click(panel.getByRole('button', { name: 'Close drawer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button()).toHaveFocus();
  });

  it('closes the panel of a reader who becomes a viewer, for good', async () => {
    const held = heldGroups();
    const path = '/hosts?tab=groups';
    const { rerender } = render(page(held.source, 'operator', path));
    await held.answer();
    await openProbePanel();
    rerender(page(held.source, 'viewer', path));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    rerender(page(held.source, 'operator', path));
    expect(button()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the table across the tabs, the filters and an error', () => {
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const names = () => cellsOf('Host');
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
  async function open(path: string, failures = 0, useTransitions?: false) {
    const real = createSimulatorSource();
    let left = failures;
    const queryProbeGroups = () =>
      left-- > 0 ? Promise.reject(new Error('The groups are away.')) : real.queryProbeGroups();
    await act(async () => {
      renderHosts(path, 'operator', { ...real, queryProbeGroups }, useTransitions);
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

  it('comes back from the Groups tab with every host still on one page', EVERY_ROW, async () => {
    await open('/hosts');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(names()).toHaveLength(488);
    fireEvent.click(tab(/^Groups/));
    fireEvent.click(tab(/^Hosts/));
    expect(names()).toHaveLength(488);
    fireEvent.click(screen.getByRole('button', { name: 'Show paginated' }));
    expect(names()).toHaveLength(50);
  });

  it('clears the search with the column filters that hide the hosts it found', async () => {
    await open('/hosts?q=c00');
    pickSlurm('Not a Slurm node');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('textbox', { name: 'Search the hosts' })).toHaveValue('');
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(names().length).toBeGreaterThan(9);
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
    const groupNames = () => cellsOf('Group');
    await open('/hosts?tab=groups');
    fireEvent.click(chip('Function'));
    fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
      target: { value: 'fn_' },
    });
    sortOn('Group');
    sortOn('Group');
    const before = groupNames();
    expect(before).toHaveLength(6);
    expect(before).toEqual([...before].sort().reverse());
    const kept = () => {
      expect(chip('Function')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue(
        'fn_'
      );
      expect(groupNames()).toEqual(before);
    };
    fireEvent.click(tab(/^Hosts/));
    // The search of the hosts is another one.
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('');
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
      () => fireEvent.click(screen.getByRole('button', { name: /^Remove Group/ })),
    ],
    ['the node set', '/hosts?nodes=c[001-200]', () => setNodes('c[001-150]')],
    ['the states', '/hosts', () => fireEvent.click(chip('OK'))],
  ])('goes back to its first page when %s changes', async (_, path, change) => {
    await open(path);
    fireEvent.click(page(3));
    expect(page(3)).toHaveAttribute('aria-current', 'page');
    change();
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('opens a group without any column filter when a column goes in the same render', async () => {
    await open('/hosts', 0, false);
    pickSlurm('Not a Slurm node');
    fireEvent.click(screen.getByRole('button', { name: 'Filter Supervision' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'OK' }));
    fireEvent.click(tab(/^Groups/));
    act(() => {
      fireEvent.click(screen.getAllByRole('link', { name: 'rack_g03' })[0]!);
      setWindowWidth(1440);
    });
    expect(headers()).not.toContain('Supervision');
    expect(names()).toHaveLength(16);
  });

  it('opens on its first page when its sort left with a column under the Groups tab', async () => {
    await open('/hosts');
    const first = names();
    sortOn('Supervision');
    fireEvent.click(page(2));
    fireEvent.click(tab(/^Groups/));
    act(() => setWindowWidth(1440));
    fireEvent.click(tab(/^Hosts/));
    expect(page(1)).toHaveAttribute('aria-current', 'page');
    expect(names()).toEqual(first);
  });

  it('takes the focus when a tag is removed', async () => {
    // Where both are: the node set of a wider window is in its field.
    setWindowWidth(390);
    await open('/hosts?group=rack_g03&nodes=g[030-040]');
    for (const name of [/^Remove Group/, /^Remove Nodes/]) {
      const remove = screen.getByRole('button', { name });
      remove.focus();
      fireEvent.click(remove);
      expect(remove).not.toBeInTheDocument();
      expect(list()).toHaveFocus();
    }
    expect(list()).toContainElement(screen.getByRole('list', { name: 'Hosts' }));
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

describe('the Racks tab', () => {
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const tabs = () => screen.queryAllByRole('tab').map((t) => t.textContent);
  const location = () => screen.getByRole('status', { name: 'Location' });
  const racks = () => cellsOf('Rack');
  const row = (name: string) => bodyRows()[racks().indexOf(name)]!;
  const search = (text: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
      target: { value: text },
    });
  const noGroups = () => Promise.reject(new ReadError('absent', 'Not found.'));

  async function open(
    path: string,
    source: DataSource = createSimulatorSource(),
    role: Role = 'operator'
  ) {
    await act(async () => {
      renderHosts(path, role, source);
    });
  }

  /** r05 down to its last host but one, in maintenance; r01 with one in 32 unknown; the rest OK. */
  const touched = (island: (h: Host) => string | null = () => null) =>
    withHosts((hosts) =>
      hosts.map((h) => ({
        ...h,
        island: island(h),
        fed:
          h.name === 'c160'
            ? 'maintenance'
            : h.rack === 'r05'
              ? 'error'
              : h.name === 'c001'
                ? 'unknown'
                : 'ok',
      }))
    );

  it('is between the hosts and the groups', async () => {
    await open('/hosts');
    expect(tabs()).toEqual(['Hosts488', 'Racks17', 'Groups12']);
    fireEvent.click(tab(/^Racks/));
    expect(location()).toHaveTextContent(/^\/hosts\?tab=racks$/);
    expect(screen.getByRole('tabpanel', { name: /^Racks/ })).toBeInTheDocument();
    expect(screen.getByText(/^488 hosts, \d+ need a look$/)).toBeInTheDocument();
  });

  it('is there without the probe groups', async () => {
    await open('/hosts?tab=racks', { ...createSimulatorSource(), queryProbeGroups: noGroups });
    expect(tabs()).toEqual(['Hosts488', 'Racks17']);
    expect(racks()).toHaveLength(17);
  });

  it('gives a viewer the racks, each of which opens its hosts', async () => {
    await open('/hosts?tab=racks', touched(), 'viewer');
    fireEvent.click(within(row('r05')).getByRole('link', { name: 'r05' }));
    expect(location()).toHaveTextContent('/hosts?nodes=c%5B129-160%5D');
    expect(cellsOf('Host')).toHaveLength(32);
  });

  it('has no tab at all with neither racks nor groups', async () => {
    const source = withHosts((hosts) => hosts.map((h) => ({ ...h, rack: null })));
    await open('/hosts?tab=racks', { ...source, queryProbeGroups: noGroups });
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(cellsOf('Host')).toHaveLength(50);
  });

  it('is the hosts on ?tab=racks where no host has a rack', async () => {
    await open(
      '/hosts?tab=racks',
      withHosts((hosts) => hosts.map((h) => ({ ...h, rack: null })))
    );
    expect(tabs()).toEqual(['Hosts488', 'Groups12']);
    expect(tab(/^Hosts/)).toHaveAttribute('aria-selected', 'true');
  });

  it('counts the hosts of each rack by state, the most touched rack first', async () => {
    await open('/hosts?tab=racks', touched());
    expect(headers()).toEqual([
      'Rack',
      'Hosts',
      'States',
      'Error',
      'Maintenance',
      'Unknown',
      'Not OK',
    ]);
    expect(racks().slice(0, 4)).toEqual(['r05', 'r01', 'g01', 'g02']);
    const cells = (name: string) =>
      within(row(name))
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    expect(cells('r05')).toEqual(['r05', 'c[129-160]', '', '31', '1', '—none', '32 / 32']);
    expect(cells('r01')).toEqual(['r01', 'c[001-032]', '', '—none', '—none', '1', '1 / 32']);
    expect(within(row('r05')).getByRole('img')).toHaveAccessibleName('Error 31, Maintenance 1');
  });

  it('sorts the racks and the islands in natural order', async () => {
    const source = withHosts((hosts) =>
      hosts.map((h) => ({
        ...h,
        rack: h.rack === 'r05' ? 'r9' : h.rack === 'r01' ? 'r10' : null,
        island: h.rack === 'r05' ? 'Island 9' : h.rack === 'r01' ? 'Island 10' : null,
      }))
    );
    await open('/hosts?tab=racks', source);
    for (const name of ['Rack', 'Island']) {
      sortOn(name);
      expect(racks()).toEqual(['r9', 'r10']);
      sortOn(name);
      expect(racks()).toEqual(['r10', 'r9']);
    }
  });

  it('has the island of each rack where a host has one, and finds a rack by either', async () => {
    await open(
      '/hosts?tab=racks',
      touched((h) => (h.rack === 'r05' ? 'Island 2' : null))
    );
    expect(cellsOf('Island').slice(0, 2)).toEqual(['Island 2', '—none']);
    search('island 2');
    expect(racks()).toEqual(['r05']);
    search('g0');
    expect(racks().every((name) => name!.startsWith('g0'))).toBe(true);
    search('nothing');
    expect(screen.getByText('No rack matches this search')).toBeInTheDocument();
  });

  it('keeps its search, its sort and its page while another tab is shown', async () => {
    // A host a rack: more than a page of them.
    await open(
      '/hosts?tab=racks',
      withHosts((hosts) => hosts.map((h) => ({ ...h, rack: `r-${h.name}` })))
    );
    const page = (n: number) => screen.getByRole('button', { name: new RegExp(`^(Page )?${n}$`) });
    search('r-c');
    sortOn('Rack');
    sortOn('Rack');
    fireEvent.click(page(2));
    const before = racks();
    expect(before).toHaveLength(50);
    fireEvent.click(tab(/^Hosts/));
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('');
    fireEvent.click(tab(/^Racks/));
    expect(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ })).toHaveValue('r-c');
    expect(racks()).toEqual(before);
    // Another search starts from its first page, and "Clear filters" ends one that finds nothing.
    search('r-c0');
    expect(page(1)).toHaveAttribute('aria-current', 'page');
    search('nothing');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('textbox', { name: 'Search the racks' })).toHaveValue('');
    expect(racks()).toHaveLength(50);
  });

  it('opens the hosts of a rack from their first page, though they were listed already', async () => {
    const set = 'c%5B001-100%5D';
    await open(
      `/hosts?nodes=${set}`,
      withHosts((hosts) => hosts.map((h) => ({ ...h, rack: h.name <= 'c100' ? 'r01' : null })))
    );
    const page = (n: number) => screen.getByRole('button', { name: new RegExp(`^(Page )?${n}$`) });
    fireEvent.click(page(2));
    fireEvent.click(tab(/^Racks/));
    fireEvent.click(within(row('r01')).getByRole('link', { name: 'r01' }));
    expect(location()).toHaveTextContent(`/hosts?nodes=${set}`);
    expect(page(1)).toHaveAttribute('aria-current', 'page');
  });

  it('opens the hosts of a rack without the column filters', async () => {
    await open('/hosts', touched());
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Not a Slurm node' }));
    fireEvent.click(tab(/^Racks/));
    fireEvent.click(within(row('r05')).getByRole('link', { name: 'r05' }));
    expect(cellsOf('Host')).toHaveLength(32);
  });

  it('leaves "Add a probe" to the groups', async () => {
    await open('/hosts?tab=racks');
    expect(screen.queryByRole('button', { name: 'Add a probe' })).toBeNull();
    fireEvent.click(tab(/^Groups/));
    expect(screen.getByRole('button', { name: 'Add a probe' })).toBeInTheDocument();
  });

  it('leaves it to the hosts on a site that does not give its groups', async () => {
    await open('/hosts?tab=racks', { ...createSimulatorSource(), queryProbeGroups: noGroups });
    expect(screen.queryByRole('button', { name: 'Add a probe' })).toBeNull();
    fireEvent.click(tab(/^Hosts/));
    expect(screen.getByRole('button', { name: 'Add a probe' })).toBeInTheDocument();
  });

  it('draws no row again on a snapshot with the same hosts', async () => {
    const real = createSimulatorSource();
    let snapshot = real.getSnapshot();
    const listeners = new Set<() => void>();
    await open('/hosts?tab=racks', {
      ...real,
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    expect(Cut).toHaveBeenCalled();
    vi.mocked(Cut).mockClear();
    act(() => {
      snapshot = { ...snapshot, reads: { ...snapshot.reads } };
      for (const listener of listeners) listener();
    });
    expect(Cut).not.toHaveBeenCalled();
  });

  it('names no state while a pack is waited for', async () => {
    const source = touched();
    const from = source.getSnapshot();
    const { reads } = from;
    const snapshot = {
      ...from,
      reads: { ...reads, supervisionSummary: { ...reads.supervisionSummary, asOf: null } },
    };
    await open('/hosts?tab=racks', { ...source, getSnapshot: () => snapshot });
    expect(racks()[0]).toBe('g01');
    expect(cellsOf('Not OK')[0]).toBe('—no data yet');
    expect(within(row('r05')).getByRole('img')).toHaveAccessibleName('No data yet');
  });

  it('has the total alone under 1400 px, and no sort left from a column that went', async () => {
    await open('/hosts?tab=racks', touched());
    const first = racks();
    sortOn('Unknown');
    expect(racks()).not.toEqual(first);
    act(() => setWindowWidth(1024));
    expect(headers()).toEqual(['Rack', 'Hosts', 'States', 'Not OK']);
    expect(racks()).toEqual(first);
  });

  it('is a card per rack on a phone, with its name, how much is not OK and its hosts', async () => {
    setWindowWidth(390);
    await open(
      '/hosts?tab=racks',
      touched(() => 'Island 1')
    );
    expect(cards()[0]).toHaveTextContent('r0532 / 32 not OKIsland 1 · c[129-160]');
    expect(cards()[2]).toHaveTextContent('g01All OK');
  });

  it('gives no link to a rack whose hosts are too many for an address', async () => {
    // Every other host: the set does not fold, and passes 2,048 characters.
    const source = withHosts((hosts) =>
      Array.from({ length: 700 }, (_, i) => ({
        ...hosts[0]!,
        name: `c${String(i * 2).padStart(5, '0')}`,
        rack: 'r01',
      }))
    );
    await open('/hosts?tab=racks', source);
    expect(within(row('r01')).queryByRole('link')).toBeNull();
  });
});

describe('the Supervision and Slurm columns', () => {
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
    // c212 is powered off as well.
    expect(new Set(cells)).toEqual(new Set(['Drained', 'Drained not responding']));
  });

  it('"Not a Slurm node" keeps the hosts without Slurm', () => {
    renderHosts();
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Not a Slurm node' }));
    const cells = cellsOf('Slurm');
    expect(cells.length).toBeGreaterThan(0);
    expect(new Set(cells)).toEqual(new Set(['—not a Slurm node']));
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
    expect(cellsOf('Supervision')).toEqual([
      'Error',
      'Unknown',
      'Maintenance',
      'OK',
      '—not in Supervision',
      '—not in Supervision',
    ]);
  });

  const bare = (h: Host): Host => ({ ...h, rack: null, hw: null, os: null });

  it('has no Rack column and no Rack filter when no host has a rack', () => {
    renderHosts(
      '/hosts',
      'operator',
      withHosts((hosts) => hosts.map(bare))
    );
    expect(headers()).toEqual(ALL_COLUMNS.filter((name) => name !== 'Rack'));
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
      '—not a Slurm node',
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
      ['Mixed', 'mix', /green/],
      ['Allocated', 'alloc', /green/],
    ] as const) {
      const m = mark(cellOf(word));
      for (const c of nodeGridStateClass(look(state)).trim().split(/\s+/)) {
        expect(m.classList.contains(c), c).toBe(true);
      }
      expect(m.className).toMatch(color);
    }
  });
});

describe('the columns at each width of the window', () => {
  const names = () => cellsOf('Host');
  const without = (...left: string[]) => ALL_COLUMNS.filter((name) => !left.includes(name));
  const pickError = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Filter Supervision' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Error' }));
  };
  const filtered = () => screen.queryByRole('button', { name: 'Clear all' }) !== null;

  it.each([
    [1920, ALL_COLUMNS],
    [1440, without('Supervision')],
    [1280, without('Supervision', 'Group')],
  ])('are, at %i px, %j', (px, shown) => {
    setWindowWidth(px);
    renderHosts();
    expect(headers()).toEqual(shown);
  });

  it('take their filter with them, and come back with none', () => {
    renderHosts();
    const every = names();
    pickError();
    expect(new Set(cellsOf('Supervision'))).toEqual(new Set(['Error']));
    expect(filtered()).toBe(true);
    act(() => setWindowWidth(1440));
    expect(names()).toEqual(every);
    expect(filtered()).toBe(false);
    act(() => setWindowWidth(1920));
    expect(headers()).toContain('Supervision');
    expect(names()).toEqual(every);
    expect(filtered()).toBe(false);
  });

  it('take their sort with them, and leave the sort and the filters of the others', () => {
    renderHosts();
    const every = names();
    sortOn('Group');
    expect(names()).not.toEqual(every);
    act(() => setWindowWidth(1280));
    expect(names()).toEqual(every);
    act(() => setWindowWidth(1920));
    expect(names()).toEqual(every);

    sortOn('Slurm');
    fireEvent.click(screen.getByRole('button', { name: 'Filter Slurm' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Drained' }));
    const drained = names();
    act(() => setWindowWidth(1280));
    expect(names()).toEqual(drained);
    expect(screen.getByRole('columnheader', { name: /Slurm/ })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
  });

  it('keep every filter on a phone, which has them all in its sheet', () => {
    renderHosts();
    pickError();
    const failing = names();
    act(() => setWindowWidth(390));
    expect(cards().map((card) => card.dataset.rowKey)).toEqual(failing);
  });

  it.each(['fn_gpu', 'maintenance'])('find the same hosts for "%s"', (q) => {
    renderHosts(`/hosts?q=${q}`);
    const found = names();
    expect(found.length).toBeGreaterThan(0);
    for (const px of [1440, 1280]) {
      act(() => setWindowWidth(px));
      expect(names()).toEqual(found);
    }
  });
});

describe('since when and why a host is not OK', () => {
  const NOT_OK = '/hosts?state=error,unknown,maintenance';
  const picked = (...names: string[]) =>
    withHosts((hosts) => names.map((name) => hostNamed(hosts, name)));

  it('is blank on a host that is OK, and a dash where nobody knows', () => {
    const lost = (h: Host): Host => ({ ...h, name: 'lost', packs: {}, fed: 'unknown' });
    const source = withHosts((hosts) => [
      hostNamed(hosts, 'c001'),
      hostNamed(hosts, 'c301'),
      lost(hostNamed(hosts, 'c002')),
    ]);
    renderHosts('/hosts', 'operator', source);
    expect(cellsOf('Host')).toEqual(['c301', 'lost', 'c001']);
    expect(cellsOf('For')).toEqual(['—unknown', '—unknown', '']);
    expect(cellsOf('Reason')).toEqual(['Never probed', '—unknown', '']);
  });

  it('sorts the oldest first, then the newest, the hosts with no time last in both orders', () => {
    renderHosts(NOT_OK);
    const dated = [
      ['c098', '1 d 2 h'],
      ['g013', '5 h'],
      ['c017', '3 h'],
      ['c330', '2 h 12'],
      ['c211', '2 h'],
      ['c212', '2 h'],
      ['io07', '52 min'],
      ['c145', '41 min'],
    ];
    const undated = ['c301', 'c302', 'c303'].map((name) => [name, '—unknown']);
    const shown = () => {
      const ages = cellsOf('For');
      return cellsOf('Host').map((name, i) => [name, ages[i]]);
    };
    sortOn('For');
    expect(shown()).toEqual([...dated, ...undated]);
    sortOn('For');
    const ages = shown();
    expect(ages.slice(0, 3)).toEqual([
      ['c145', '41 min'],
      ['io07', '52 min'],
      ['c211', '2 h'],
    ]);
    expect(ages.slice(-3)).toEqual(undated);
  });

  it.each([
    ['operator', ['c211', 'io07'], ['DIMM B2 swap', 'Disk health (SMART) (disk_smart)']],
    ['viewer', ['io07', 'c211'], ['Disk health (SMART) (disk_smart)', 'In maintenance']],
  ] as const)('sorts for the %s by the reason they read', (role, names, reasons) => {
    renderHosts('/hosts', role, picked('c001', 'c211', 'io07'));
    sortOn('Reason');
    expect(cellsOf('Host')).toEqual([...names, 'c001']);
    expect(cellsOf('Reason')).toEqual([...reasons, '']);
  });

  it('finds a host by the reason, for who reads it', () => {
    const { unmount } = renderHosts('/hosts?q=flapping');
    expect(cellsOf('Host')).toEqual(['c098']);
    expect(cellsOf('Reason')).toEqual(['Slurm: drained, IB link flapping, investigating']);
    unmount();
    renderHosts('/hosts?q=flapping', 'viewer');
    expect(screen.getByText('No host matches these filters')).toBeInTheDocument();
  });

  it.each([
    ['operator', 'Slurm: drained, IB link flapping, investigating'],
    ['viewer', 'Slurm: drained'],
  ] as const)('finds c098 by its name, as %s', (role, reason) => {
    renderHosts('/hosts?q=c098', role);
    expect(cellsOf('Host')).toEqual(['c098']);
    expect(cellsOf('Reason')).toEqual([reason]);
  });

  it('opens the host from its reason too, said once and with no Tab stop of its own', () => {
    renderHosts('/hosts?nodes=c017');
    const row = within(bodyRows()[0]!);
    const text = 'Kernel errors (dmesg)';
    expect(row.getAllByText(text)).toHaveLength(1);
    expect(row.getByTitle(text)).toHaveTextContent(text);
    const link = row.getByRole('link', { name: text });
    expect(link).toHaveAccessibleDescription('');
    const stops = row.getAllByRole('link').filter((a) => a.tabIndex >= 0);
    expect(stops).toEqual([row.getByRole('link', { name: 'c017' })]);
    fireEvent.click(link);
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent(/^\/hosts\/c017$/);
  });

  it('gives a viewer the reason as a text', () => {
    renderHosts('/hosts?nodes=c017', 'viewer');
    const row = within(bodyRows()[0]!);
    expect(row.getByTitle('Kernel errors (dmesg)')).toBeInTheDocument();
    expect(row.queryByRole('link')).toBeNull();
  });

  it.each(['operator', 'viewer'] as const)('has a long name whole in its title, as %s', (role) => {
    const name = 'x'.repeat(40);
    const long = withHosts((hosts) => [{ ...hosts[0]!, name }]);
    renderHosts('/hosts', role, long);
    expect(screen.getByTitle(name)).toHaveTextContent(name);
  });

  it.each([
    // Only the table's search reads its power.
    ['a host the search leaves out', 'c001'],
    // Its cell reads it too.
    ['a host on the page', 'c017'],
  ])('counts on as the clock ticks, and neither searches nor draws again %s', (_, name) => {
    const real = createSimulatorSource();
    let snapshot = real.getSnapshot();
    let reads = 0;
    const counted = (h: Host): Host =>
      Object.defineProperty({ ...h }, 'power', { get: () => (reads++, h.power) });
    const hosts = ['c017', 'c001'].map((n) => hostNamed(snapshot.hosts, n));
    snapshot = { ...snapshot, hosts: hosts.map((h) => (h.name === name ? counted(h) : h)) };
    const listeners = new Set<() => void>();
    const source: DataSource = {
      ...real,
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    renderHosts('/hosts?q=c017', 'operator', source);
    expect(cellsOf('For')).toEqual(['3 h']);
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    act(() => {
      snapshot = { ...snapshot, now: snapshot.now + 60_000 };
      for (const listener of listeners) listener();
    });
    expect(cellsOf('For')).toEqual(['3 h 01']);
    expect(reads).toBe(0);
  });
});

// Where the table stands in the page needs a layout: tests/e2e/hosts.spec.ts.
describe('the box the rows scroll in', () => {
  const box = () => screen.getByRole('table', { name: 'Hosts' }).parentElement!;

  it('goes back to its top for other rows, and stays through new data', () => {
    const real = createSimulatorSource();
    let snapshot = real.getSnapshot();
    const listeners = new Set<() => void>();
    renderHosts('/hosts?nodes=c[001-200]', 'operator', {
      ...real,
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    box().scrollTop = 900;
    act(() => {
      const hosts = snapshot.hosts.map((h) => ({ ...h, fed: 'error' as const }));
      snapshot = { ...snapshot, hosts, now: snapshot.now + 60_000 };
      for (const listener of listeners) listener();
    });
    expect(new Set(cellsOf('State'))).toEqual(new Set(['Error']));
    expect(box().scrollTop).toBe(900);

    const changes: [string, () => void][] = [
      ['page', () => fireEvent.click(screen.getByRole('button', { name: /^(Page )?2$/ }))],
      ['sort', () => sortOn('Host')],
      ['every row', () => fireEvent.click(screen.getByRole('button', { name: 'Show all' }))],
      ['pages', () => fireEvent.click(screen.getByRole('button', { name: 'Show paginated' }))],
      [
        'search',
        () =>
          fireEvent.change(screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }), {
            target: { value: 'c' },
          }),
      ],
      [
        'column filter',
        () => {
          fireEvent.click(screen.getByRole('button', { name: 'Filter Power' }));
          fireEvent.click(screen.getByRole('checkbox', { name: 'On' }));
        },
      ],
      ['state', () => fireEvent.click(chip('Error'))],
      ['node set', () => setNodes('')],
    ];
    for (const [name, change] of changes) {
      box().scrollTop = 900;
      change();
      expect(box().scrollTop, name).toBe(0);
    }
  });
});

describe('the Power column', () => {
  it('is a badge, sorted by what needs a look first', () => {
    const source = withHosts((hosts) => {
      const stale = hostNamed(hosts, 'c002');
      return [
        hostNamed(hosts, 'c001'),
        { ...stale, packs: { ...stale.packs, operation: 'unknown' } },
        hostNamed(hosts, 'c212'),
        hostNamed(hosts, 'c330'),
      ];
    });
    renderHosts('/hosts', 'operator', source);
    sortOn('Power');
    expect(cellsOf('Power')).toEqual(['BMC error', 'Off', 'Unknown', 'On']);
    const i = column('Power');
    const looks = ['error', 'off', 'unknown', 'ok'].map((state) =>
      nodeGridStateClass(lookOf(DEFAULT_NODE_MAP_STYLE, 'power', state))
        .trim()
        .split(/\s+/)
    );
    bodyRows().forEach((row, at) => {
      const mark = within(row).getAllByRole('cell')[i]!.querySelector('.forced-color-adjust-none');
      expect(mark).toHaveClass(...looks[at]!);
    });
  });
});

describe('a host on a phone', () => {
  const card = (name: string) => cards().find((li) => li.dataset.rowKey === name)!;
  beforeEach(() => setWindowWidth(390));

  it('has its name and state, then since when and why', () => {
    renderHosts('/hosts?state=error,unknown,maintenance');
    expect(card('c017')).toHaveTextContent(/^c017\s*Maintenance\s*3 h · Kernel errors \(dmesg\)$/);
    expect(within(card('c017')).getByTitle('3 h · Kernel errors (dmesg)')).toBeInTheDocument();
    expect(card('c301')).toHaveTextContent(/^c301\s*Unknown\s*Never probed$/);
    expect(card('c098')).toHaveTextContent('IB link flapping');
  });

  it('has the dash, read as unknown, when nobody knows why it is not OK', () => {
    const source = withHosts((hosts) =>
      hosts.map((h) =>
        h.name === 'c001' ? { ...h, fed: 'error', packs: { ...h.packs, slurm: 'error' } } : h
      )
    );
    renderHosts('/hosts?nodes=c001', 'operator', source);
    expect(card('c001')).toHaveTextContent(/^c001\s*Error\s*—unknown$/);
  });

  it('gives a viewer no text that someone typed', () => {
    renderHosts('/hosts?nodes=c[098,211]', 'viewer');
    expect(card('c098')).toHaveTextContent(/^c098\s*Maintenance\s*1 d 2 h · Slurm: drained$/);
    expect(card('c211')).toHaveTextContent(/^c211\s*Maintenance\s*2 h · In maintenance$/);
  });

  it('has its Slurm state and its rack when it is OK', () => {
    const source = withHosts((hosts) => {
      const allocated = hosts.find(
        (h) => h.slurm === 'alloc' && h.fed === 'ok' && h.rack === 'r01'
      );
      const outside = hosts.find((h) => h.slurm === null && h.fed === 'ok')!;
      return [
        { ...allocated!, name: 'a1' },
        { ...outside, name: 'a2', rack: 'r00' },
        { ...outside, name: 'a3', rack: null },
      ];
    });
    renderHosts('/hosts', 'operator', source);
    expect(card('a1')).toHaveTextContent(/^a1\s*OK\s*Slurm: Allocated · r01$/);
    expect(card('a2')).toHaveTextContent(/^a2\s*OK\s*r00$/);
    expect(card('a3')).toHaveTextContent(/^a3\s*OK$/);
  });
});

describe('the Nodes field', () => {
  const location = () => screen.getByRole('status', { name: 'Location' });
  const type = (text: string) => fireEvent.change(nodesField(), { target: { value: text } });
  const enter = () => fireEvent.keyDown(nodesField(), { key: 'Enter' });
  const goBack = () => fireEvent.click(screen.getByRole('button', { name: 'Go back' }));

  /** Takes the focus to the search. */
  const leave = () =>
    act(() => screen.getByRole('textbox', { name: /^(Search the|Filter alerts)/ }).focus());
  /** What a screen reader is told, wherever the focus is. */
  const said = () =>
    screen
      .getAllByRole('status')
      .filter((el) => el !== location() && el.getAttribute('aria-label') !== 'Selected hosts')
      .map((el) => el.textContent);

  it.each(['operator', 'viewer'] as const)('lists the hosts of its set on Enter, as %s', (role) => {
    renderHosts('/hosts', role);
    type('c[001-032]');
    expect(location()).toHaveTextContent(/^\/hosts$/);
    enter();
    expect(location()).toHaveTextContent(/^\/hosts\?nodes=c%5B001-032%5D$/);
    expect(screen.getByText(/^32 of 488 hosts/)).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(32);
    expect(nodesField()).toHaveValue('c[001-032]');
    expect(nodesField()).not.toBeInvalid();
  });

  it('lists them when it is left, once: the back button undoes both ways to ask', () => {
    renderHosts();
    setNodes(' c[001-003] ');
    expect(location()).toHaveTextContent(/^\/hosts\?nodes=c%5B001-003%5D$/);
    expect(nodesField()).toHaveValue('c[001-003]');
    type('c001');
    enter();
    fireEvent.blur(nodesField());
    expect(location()).toHaveTextContent(/^\/hosts\?nodes=c001$/);
    goBack();
    expect(nodesField()).toHaveValue('c[001-003]');
    expect(bodyRows()).toHaveLength(3);
    goBack();
    expect(nodesField()).toHaveValue('');
    expect(location()).toHaveTextContent(/^\/hosts$/);
  });

  it('brings every host back once it is empty', () => {
    renderHosts('/hosts?nodes=c[001-004]');
    expect(screen.getByText(/^4 of 488 hosts/)).toBeInTheDocument();
    setNodes('');
    expect(location()).toHaveTextContent(/^\/hosts$/);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
  });

  it.each([
    ['does not parse', 'c[001-', '"[" not closed in "c[001-".'],
    [
      'names hosts that are not there',
      'c[001-003],c[998-999]',
      'Not in the inventory: c[998-999].',
    ],
    ['is too long', `c[${'001,'.repeat(600)}001]`, 'A node set is at most 2048 characters.'],
    ['is cut in its reason', 'x'.repeat(61), `Not in the inventory: ${'x'.repeat(60)}…`],
  ])('says why a set that %s is not applied, and leaves the list as it was', (_, set, why) => {
    const reason = `${why} The list still shows c[001-004].`;
    renderHosts('/hosts?nodes=c[001-004]');
    const before = location().textContent;
    type(set);
    expect(nodesField()).not.toBeInvalid();
    enter();
    expect(nodesField()).toBeInvalid();
    expect(nodesField()).toHaveAccessibleDescription(reason);
    expect(screen.getByTitle(reason)).toContainElement(nodesField());
    expect(said()).toEqual([reason]);
    expect(nodesField()).toHaveValue(set);
    expect(location().textContent).toBe(before);
    expect(cellsOf('Host')).toEqual(['c001', 'c002', 'c003', 'c004']);
    // The reason is the one of the text it was said of.
    type('c00');
    expect(nodesField()).not.toBeInvalid();
    setNodes('c[001-002]');
    expect(nodesField()).not.toBeInvalid();
    expect(cellsOf('Host')).toEqual(['c001', 'c002']);
  });

  it('says why the set of a link that does not parse lists every host', () => {
    renderHosts(`/hosts?nodes=${encodeURIComponent('c[001-')}`);
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(nodesField()).toHaveValue('c[001-');
    expect(nodesField()).toHaveAccessibleDescription('"[" not closed in "c[001-"');
    setNodes('');
    expect(nodesField()).not.toBeInvalid();
    expect(location()).toHaveTextContent(/^\/hosts$/);
  });

  /** The sentence on the hosts that left has a warning sign, which a screen reader does not hear. */
  const expectWarned = (text: string) =>
    expect(
      screen.getByText(text, { selector: 'p:not(.sr-only) *' }).closest('p')?.querySelector('svg')
    ).toHaveAttribute('aria-hidden', 'true');

  it('lists the hosts of a link that are still in the inventory, and names the others', () => {
    renderHosts('/hosts?nodes=c[001-003],c[998-999]');
    const said999 = 'Not in the inventory: c[998-999]. The list shows the others.';
    expect(screen.getByText(/^3 of 488 hosts/)).toBeInTheDocument();
    expect(cellsOf('Host')).toEqual(['c001', 'c002', 'c003']);
    expect(nodesField()).toHaveValue('c[001-003],c[998-999]');
    // The set filters the list: it is no error.
    expect(nodesField()).not.toBeInvalid();
    expect(nodesField()).toHaveAccessibleDescription(said999);
    expect(said()).toEqual([said999]);
    expectWarned(said999);
    setNodes('c997');
    expect(nodesField()).toBeInvalid();
    expect(nodesField()).toHaveAccessibleDescription(
      'Not in the inventory: c997. The list still shows c[001-003].'
    );
  });

  it.each(['c[480-500]', 'nope'])(
    'lists no host for a link with none of the inventory (%s), and says so',
    (set) => {
      renderHosts(`/hosts?state=error&nodes=${encodeURIComponent(set)}`);
      expect(screen.getByText(/^0 of 488 hosts/)).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: /^Select row / })).toBeNull();
      expect(screen.getByText('None of these hosts is in the inventory')).toBeInTheDocument();
      expect(screen.getByText('Clear the node set to see other hosts.')).toBeInTheDocument();
      expect(screen.queryByText('No host matches these filters')).toBeNull();
      expect(nodesField()).toHaveValue(set);
      expect(nodesField()).toBeInvalid();
      expect(nodesField()).toHaveAccessibleDescription(`Not in the inventory: ${set}`);
      setNodes('');
      expect(nodesField()).not.toBeInvalid();
      expect(location()).toHaveTextContent(/^\/hosts\?state=error$/);
      expect(cellsOf('State')).toContain('Error');
    }
  );

  it('tells whoever has left it why its set is not applied', () => {
    renderHosts('/hosts?nodes=c[001-004]');
    expect(said()).toEqual(['']);
    nodesField().focus();
    type('c999');
    leave();
    expect(said()).toEqual(['Not in the inventory: c999. The list still shows c[001-004].']);
    expect(nodesField()).toBeInvalid();
    expect(nodesField()).toHaveValue('c999');
    expect(location()).toHaveTextContent('/hosts?nodes=c[001-004]');
    expect(cellsOf('Host')).toEqual(['c001', 'c002', 'c003', 'c004']);
    type('c99');
    expect(said()).toEqual(['']);
  });

  it('says a long set that the list still shows as short as the missing hosts', () => {
    const odd = Array.from({ length: 60 }, (_, i) => String(i * 2 + 1).padStart(3, '0'));
    renderHosts(`/hosts?nodes=c[${odd.join(',')}]`);
    setNodes('c999');
    expect(nodesField()).toHaveAccessibleDescription(
      'Not in the inventory: c999. The list still shows c[001,003,005] and 57 more.'
    );
  });

  it('says nothing of the list when no set is applied', () => {
    renderHosts('/hosts');
    setNodes('c999');
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(nodesField()).toHaveAccessibleDescription('Not in the inventory: c999');
  });

  it('says that the list still shows no host when the set of the address has none', () => {
    renderHosts('/hosts?nodes=c[480-500]');
    setNodes('c999');
    expect(screen.getByText(/^0 of 488 hosts/)).toBeInTheDocument();
    expect(nodesField()).toHaveAccessibleDescription(
      'Not in the inventory: c999. The list still shows no host.'
    );
  });

  it.each(['c[480-500]', 'c[001-004]'])('writes nothing when left as a link gave it, %s', (set) => {
    renderHosts(`/hosts?nodes=${set}`);
    nodesField().focus();
    leave();
    // Written, it would have its brackets encoded.
    expect(location()).toHaveTextContent(`/hosts?nodes=${set}`);
    expect(nodesField()).toHaveValue(set);
  });

  it('keeps the focus on Enter, whether the set is applied or not', () => {
    renderHosts();
    nodesField().focus();
    for (const set of ['c[001-003]', 'c999', '']) {
      type(set);
      enter();
      expect(nodesField()).toHaveFocus();
    }
  });

  it.each([
    ['many names', '[1-10000]x', 'Not in the inventory: 1x,2x,3x and 9997 more'],
    [
      'many numbers',
      `x[${Array.from({ length: 40 }, (_, i) => i * 2 + 10).join(',')}]`,
      'Not in the inventory: x[10,12,14] and 37 more',
    ],
    ['a long name', 'x'.repeat(2000), `Not in the inventory: ${'x'.repeat(60)}…`],
    ['a long text', `c[${'1'.repeat(2000)}`, `"[" not closed in "c[${'1'.repeat(57)}…"`],
    [
      'a long part',
      `c[${'x'.repeat(2000)}]`,
      `"${'x'.repeat(59)}…" is not a number or a range in "c[${'x'.repeat(57)}…"`,
    ],
  ])('keeps the reason short for a link with %s', (_, set, reason) => {
    renderHosts(`/hosts?nodes=${encodeURIComponent(set)}`);
    expect(nodesField()).toHaveAccessibleDescription(reason);
    expect(said()).toEqual([reason]);
    expect(screen.getByTitle(reason)).toContainElement(nodesField());
  });

  it('takes the place of the tag', () => {
    renderHosts('/hosts?nodes=c[001-004]');
    expect(nodesField()).toHaveValue('c[001-004]');
    expect(screen.queryByText('Nodes c[001-004]')).toBeNull();
    expect(screen.getByRole('group', { name: 'State' })).not.toContainElement(nodesField());
  });

  it('is not on a phone, where a tag has the set and brings every host back', () => {
    setWindowWidth(390);
    renderHosts('/hosts?nodes=c[001-004]');
    expect(screen.queryByRole('textbox', { name: 'Nodes' })).toBeNull();
    expect(screen.getByRole('group', { name: 'State' })).not.toContainElement(
      screen.getByText('Nodes c[001-004]')
    );
    expect(cards()).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: /^Remove Nodes/ }));
    expect(location()).toHaveTextContent(/^\/hosts$/);
    expect(screen.queryByText('Nodes c[001-004]')).toBeNull();
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
  });

  it('says nothing of a set it cannot read on a phone, and lists every host', () => {
    setWindowWidth(390);
    renderHosts('/hosts?nodes=c[001-');
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
    expect(screen.queryByText(/c\[001-/, { ignore: 'output' })).toBeNull();
  });

  it('names on a phone the hosts of a link that are not in the inventory', () => {
    setWindowWidth(390);
    renderHosts('/hosts?nodes=c[001-003],c[998-999]');
    expect(cards()).toHaveLength(3);
    expect(screen.getByText('Nodes c[001-003]')).toBeInTheDocument();
    expectWarned('Not in the inventory: c[998-999]. The list shows the others.');
  });

  it('lists no host on a phone for a link with none of the inventory, and its tag clears it', () => {
    setWindowWidth(390);
    renderHosts('/hosts?nodes=c[480-500]');
    expect(screen.getByText(/^0 of 488 hosts/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /^Select row / })).toBeNull();
    // Cosmos says it once more, to a screen reader.
    expect(screen.getAllByText('None of these hosts is in the inventory')[0]).toBeVisible();
    expectWarned('Not in the inventory: c[480-500]');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Nodes c[480-500]' }));
    expect(location()).toHaveTextContent(/^\/hosts$/);
    expect(screen.queryByText(/Not in the inventory/)).toBeNull();
    expect(screen.getByText(/^488 hosts/)).toBeInTheDocument();
  });
});
