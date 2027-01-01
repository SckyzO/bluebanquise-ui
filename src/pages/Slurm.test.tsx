import { nodeGridStateClass, toast, type MarkStyle } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { OPTIONAL_TOOLS } from '../app/mode';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../app/preferencesContext';
import { RoleContext, roleValue } from '../app/role';
import { ToolsContext } from '../app/site';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { legendStates } from '../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, lookOf, type NodeMapStyle } from '../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../config';
import type { Snapshot } from '../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import type { ClusterSize } from '../sim/site';
import { createWorld, DEFAULT_SEED } from '../sim/world';
import { freeLastTest } from '../test-free';
import { setWindowWidth } from '../test-window';
import { Slurm } from './Slurm';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

beforeEach(freeLastTest);
beforeEach(() => localStorage.clear());
afterEach(() => vi.clearAllMocks());

function renderSlurm(
  slurm: Partial<Config['slurm']> = {},
  partitionsOf: (partitions: string[]) => string[] = (p) => p,
  shape: (snapshot: Snapshot) => Snapshot = (s) => s,
  user = 'jdoe',
  can: Can = CAN_ALL,
  sim = createSimulatorSource(),
  maps: Partial<Config['maps']> = {},
  tools: { slurmrestd: boolean } = { slurmrestd: true }
) {
  // A snapshot stub: the same cluster, with the partitions each node is in changed.
  let last: { from: Snapshot; to: Snapshot } | null = null;
  const real: DataSource = {
    ...sim,
    can,
    getSnapshot: () => {
      const from = sim.getSnapshot();
      if (last?.from !== from) {
        const hosts = from.hosts.map((h) => ({ ...h, partitions: partitionsOf(h.partitions) }));
        last = { from, to: shape({ ...from, hosts }) };
      }
      return last.to;
    },
  };
  const drain = vi.fn(real.act.drain);
  const resume = vi.fn(real.act.resume);
  const recordAction = vi.fn(real.store.recordAction);
  const source = {
    ...real,
    act: { ...real.act, drain, resume },
    store: { ...real.store, recordAction },
  } as DataSource;
  const config = {
    ...DEFAULT_CONFIG,
    slurm: { ...DEFAULT_CONFIG.slurm, ...slurm },
    maps: { ...DEFAULT_CONFIG.maps, ...maps },
  };
  const ui = (
    <ToolsContext
      value={new Set(OPTIONAL_TOOLS.filter((t) => t !== 'slurmrestd' || tools.slurmrestd))}
    >
      <ConfigContext value={{ config, warning: null }}>
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user, role: 'operator' }, can, () => {})}>
            <MemoryRouter>
              <Routes>
                <Route path="/" element={<Slurm />} />
                <Route path="/hosts/:name" element={<p>Host page</p>} />
              </Routes>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      </ConfigContext>
    </ToolsContext>
  );
  const { unmount } = render(ui);
  return { drain, resume, recordAction, unmount, ui };
}

const nodes = () => screen.getByLabelText('Nodes') as HTMLInputElement;
const reason = () => screen.getByLabelText(/^Reason/);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const drainButton = () => screen.getByRole('button', { name: 'Drain' });
const resumeButton = () => screen.getByRole('button', { name: 'Resume' });
const mapCell = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });

describe('the drain and resume form', () => {
  it('starts with both buttons disabled and no error', () => {
    renderSlurm();
    expect(drainButton()).toBeDisabled();
    expect(resumeButton()).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['c[010-001]', /goes backwards/],
    ['c[001-', /not closed/],
    ['zz9', 'Not in the inventory: zz9'],
    ['io01', 'Not Slurm nodes: io01'],
    ['c001,io01', 'Not Slurm nodes: io01'],
  ])('refuses the node set %s inline, and sends nothing', (input, message) => {
    const { drain, resume } = renderSlurm();
    type(reason(), 'disk swap');
    type(nodes(), input);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(drainButton()).toBeDisabled();
    expect(resumeButton()).toBeDisabled();
    fireEvent.click(drainButton());
    fireEvent.click(resumeButton());
    expect(drain).not.toHaveBeenCalled();
    expect(resume).not.toHaveBeenCalled();
  });

  it("says the session's user in the reason and counts their name in its length", () => {
    const { drain } = renderSlurm({}, undefined, undefined, 'alice');
    expect(screen.getByText(/Slurm stores it as "\[alice\] <reason>"/)).toBeInTheDocument();
    type(nodes(), 'c[001-002]');
    type(reason(), 'x'.repeat(192));
    expect(screen.getByText('192/192')).toBeInTheDocument();
    fireEvent.click(drainButton());
    expect(drain).toHaveBeenCalledWith(['c001', 'c002'], 'x'.repeat(192), 'alice');
  });

  it('needs a reason to drain, but not to resume', () => {
    renderSlurm();
    type(nodes(), 'c[001-002]');
    expect(screen.getByText('2 nodes: c[001-002]')).toBeInTheDocument();
    expect(drainButton()).toBeDisabled();
    expect(resumeButton()).toBeEnabled();
  });

  it('takes a reason of 193 characters, the most for jdoe, and refuses 194 with their count', () => {
    renderSlurm();
    type(nodes(), 'c001');
    type(reason(), 'x'.repeat(193));
    expect(screen.getByText('193/193')).toBeInTheDocument();
    expect(drainButton()).toBeEnabled();
    type(reason(), 'x'.repeat(194));
    expect(screen.getByText('At most 193 characters: this reason has 194.')).toBeInTheDocument();
    expect(drainButton()).toBeDisabled();
  });

  it.each([
    ['-f', 'A reason cannot start with "-".'],
    ['disk\nswap', 'One line only: the reason holds a line break.'],
  ])('refuses the reason %j', (input, message) => {
    renderSlurm();
    type(nodes(), 'c001');
    type(reason(), input);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(drainButton()).toBeDisabled();
  });

  it('moves the focus to the Nodes field when the Drain button disables itself', () => {
    renderSlurm();
    type(nodes(), 'c001');
    type(reason(), 'disk swap');
    act(() => drainButton().focus());
    fireEvent.click(drainButton());
    expect(drainButton()).toBeDisabled();
    expect(nodes()).toHaveFocus();
  });

  it('drains the node set with the reason as typed, once, then clears the reason', () => {
    const { drain } = renderSlurm();
    type(nodes(), 'c[001-002],c001');
    type(reason(), '  disk swap ');
    fireEvent.click(drainButton());
    expect(drain).toHaveBeenCalledExactlyOnceWith(['c001', 'c002'], 'disk swap', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith(
      'Drain 2 nodes',
      expect.objectContaining({ description: expect.anything() })
    );
    const { description } = vi.mocked(toast.success).mock.calls[0]![1] as {
      description: ReactNode;
    };
    expect(render(<>{description}</>).container).toHaveTextContent(/^c\[001-002\] Job .+ started$/);
    expect(reason()).toHaveValue('');
    expect(nodes().value).toBe('c[001-002],c001');
  });

  it('resumes the node set', () => {
    const { resume } = renderSlurm();
    type(nodes(), 'c017');
    fireEvent.click(resumeButton());
    expect(resume).toHaveBeenCalledExactlyOnceWith(['c017'], 'jdoe');
    expect(toast.success).toHaveBeenLastCalledWith('Resume c017', expect.anything());
    type(nodes(), 'c[020-021]');
    fireEvent.click(resumeButton());
    expect(toast.success).toHaveBeenLastCalledWith('Resume 2 nodes', expect.anything());
  });

  it('says why in a toast when the source refuses, and keeps the reason', () => {
    const { drain } = renderSlurm();
    drain.mockImplementationOnce(() => {
      throw new Error('c001 is held by a running job');
    });
    type(nodes(), 'c001');
    type(reason(), 'disk swap');
    fireEvent.click(drainButton());
    expect(toast.error).toHaveBeenCalledWith('Drain c001: refused', {
      description: 'c001 is held by a running job',
    });
    expect(reason()).toHaveValue('disk swap');
  });
});

describe('the node map', () => {
  it('adds a clicked node to the form, folds the set, and removes it on a second click', () => {
    renderSlurm();
    fireEvent.click(mapCell('c001'));
    expect(nodes().value).toBe('c001');
    fireEvent.click(mapCell('c002'));
    expect(nodes().value).toBe('c[001-002]');
    fireEvent.click(mapCell('c001'));
    expect(nodes().value).toBe('c002');
    expect(resumeButton()).toBeEnabled();
  });

  it('replaces a set that does not parse by the clicked node', () => {
    renderSlurm();
    type(nodes(), 'c[010-001]');
    fireEvent.click(mapCell('c005'));
    expect(nodes().value).toBe('c005');
    expect(screen.queryByText(/goes backwards/)).not.toBeInTheDocument();
  });

  it('draws the compute and GPU nodes only', () => {
    renderSlurm();
    const map = within(screen.getByRole('group', { name: 'Cluster map, Slurm layer' }));
    // Each group is a list named by its id; the legend is the other list of the map.
    expect(map.getByRole('list', { name: 'fn_compute' })).toBeInTheDocument();
    expect(map.getByRole('list', { name: 'fn_gpu' })).toBeInTheDocument();
    expect(map.getAllByRole('list', { name: (name) => name !== 'Legend' })).toHaveLength(2);
  });
});

describe('the nodes of a small cluster', () => {
  const small = (
    can: Can = CAN_ALL,
    slurm: Partial<Config['slurm']> = {},
    shape?: (s: Snapshot) => Snapshot
  ) =>
    renderSlurm(
      slurm,
      undefined,
      shape,
      'jdoe',
      can,
      createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'small'))
    );
  const views = () => screen.queryByRole('radiogroup', { name: 'Nodes view' });
  const view = (name: string) => within(views()!).getByRole('radio', { name });
  /** The cards of the page, by their titles. */
  const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

  it('starts with a table at 20 hosts, in place of what its rows say', () => {
    small();
    expect(
      within(views()!)
        .getAllByRole('radio')
        .map((radio) => radio.textContent)
    ).toEqual(['Table', 'Tiles', 'Map']);
    expect(view('Table')).toBeChecked();
    expect(titles()).toEqual(['Nodes', 'Jobs', 'Last Slurm actions']);
    expect(screen.queryByLabelText('Nodes', { selector: 'input' })).toBeNull();
    expect(screen.getByText('In production')).toBeInTheDocument();
  });

  it('has the page of today in Map', () => {
    small();
    fireEvent.click(view('Map'));
    expect(titles()).toEqual([
      'Partitions',
      'Node map',
      'Drain or resume',
      'Out of production',
      'Jobs',
      'Last Slurm actions',
    ]);
  });

  it('fills the form from the tiles, which a second click empties', () => {
    small();
    fireEvent.click(view('Tiles'));
    expect(titles()).toEqual(['Nodes', 'Drain or resume', 'Jobs', 'Last Slurm actions']);
    const field = () => screen.getByRole('textbox', { name: 'Nodes' });
    expect(mapCell('c05')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(mapCell('c05'));
    fireEvent.click(mapCell('c06'));
    expect(field()).toHaveValue('c[05-06]');
    expect(mapCell('c05')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(mapCell('c05'));
    fireEvent.click(mapCell('c06'));
    expect(field()).toHaveValue('');
    expect(mapCell('c05')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /^login1,/ })).toBeNull();
  });

  it('says in the form that a click on a tile adds a node, and on the map in Map', () => {
    small();
    const says = (where: string) =>
      screen.queryByText(
        `A node or a node set, such as c[001-004]. A click on ${where} adds or removes a node.`
      );
    fireEvent.click(view('Tiles'));
    expect(says('a tile')).toBeInTheDocument();
    fireEvent.click(view('Map'));
    expect(says('a tile')).toBeNull();
    expect(says('the map')).toBeInTheDocument();
  });

  it('keeps what the form holds from Tiles to Map, through Table', () => {
    small();
    fireEvent.click(view('Tiles'));
    fireEvent.click(mapCell('c05'));
    type(reason(), 'disk swap');
    fireEvent.click(view('Table'));
    fireEvent.click(view('Map'));
    expect(screen.getByRole('textbox', { name: 'Nodes' })).toHaveValue('c05');
    expect(reason()).toHaveValue('disk swap');
  });

  it('has no form for who cannot act, and each tile is a link to its host', () => {
    small(CAN_NOTHING);
    fireEvent.click(view('Tiles'));
    expect(titles()).toEqual(['Nodes', 'Jobs', 'Last Slurm actions']);
    fireEvent.click(screen.getByRole('link', { name: /^c05,/ }));
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it("starts with the site's layout, and offers the others", () => {
    small(CAN_ALL, { nodesLayout: 'tiles' });
    expect(view('Tiles')).toBeChecked();
    fireEvent.click(view('Table'));
    expect(screen.getByRole('table', { name: 'Slurm nodes' })).toBeInTheDocument();
  });

  it('has no button above 200 hosts, whatever the site asks, and takes the choice up again below', () => {
    vi.useFakeTimers();
    try {
      let hosts = 200;
      const { unmount } = small(CAN_ALL, {}, (s) => ({
        ...s,
        inventory: Array.from({ length: hosts }, (_, i) => ({
          ...s.inventory[i % s.inventory.length]!,
          name: `n${i}`,
        })),
      }));
      const goTo = (n: number) => {
        hosts = n;
        act(() => void vi.advanceTimersByTime(60_000));
      };
      expect(view('Map')).toBeChecked();
      fireEvent.click(view('Tiles'));
      goTo(201);
      expect(views()).toBeNull();
      expect(titles()).toContain('Node map');
      goTo(200);
      expect(view('Tiles')).toBeChecked();
      unmount();
      renderSlurm({ nodesLayout: 'table' });
      expect(views()).toBeNull();
      expect(titles()).toContain('Node map');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['its layout', { nodesLayout: 'map' as const }, {}, 'Map'],
    ['its number of hosts with a tile each', {}, { hostsMax: 100 }, 'Table'],
  ])('starts again from the setting once the site changes %s', (_, slurm, maps, start) => {
    const { unmount } = small();
    fireEvent.click(view('Tiles'));
    unmount();
    const world = createWorld(Date.now(), DEFAULT_SEED, 'small');
    const sim = createSimulatorSource(world);
    renderSlurm(slurm, undefined, undefined, 'jdoe', CAN_ALL, sim, maps);
    expect(view(start)).toBeChecked();
  });

  it('waits for the inventory with no button', () => {
    small(CAN_ALL, {}, (s) => ({
      ...s,
      reads: { ...s.reads, inventory: { asOf: null, failure: null } },
      inventory: [],
      hosts: [],
    }));
    expect(views()).toBeNull();
  });
});

describe('the node map, by the size of the cluster', () => {
  const LARGE_TIMEOUT = 30_000;
  const renderSize = (size: ClusterSize, can: Can = CAN_ALL) =>
    renderSlurm(
      {},
      undefined,
      undefined,
      'jdoe',
      can,
      createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, size))
    );
  // By its attribute: a search by role goes through the whole page, too long at 10,000 hosts.
  const tile = (name: string) => document.querySelector<HTMLElement>(`[data-unit="${name}"]`)!;
  const mapPanel = () => within(screen.getByText('Node map').closest('section')!);
  const modeNames = () =>
    within(mapPanel().getByRole('radiogroup', { name: 'Map view' }))
      .getAllByRole('radio')
      .map((radio) => radio.textContent);

  it('keeps its line and its marks at 488 hosts, with the views beside', () => {
    renderSlurm();
    expect(modeNames()).toEqual(['Marks', 'Racks', 'Bars']);
    expect(
      mapPanel().getByText('Slurm nodes, by Slurm state. Click a node to add it to the form.')
    ).toBeInTheDocument();
    fireEvent.click(mapPanel().getByRole('radio', { name: 'Bars' }));
    expect(
      mapPanel().getByText('One bar per group. Click a whole rack to add its nodes to the form.')
    ).toBeInTheDocument();
  });

  it('has no button for its view at 20 hosts, where there is one', () => {
    renderSize('small');
    fireEvent.click(screen.getByRole('radio', { name: 'Map' }));
    expect(mapPanel().getByRole('group', { name: 'Cluster map, Slurm layer' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Map view' })).toBeNull();
  });

  it(
    'adds the nodes of a rack to the form on a click, and takes them out on a second one',
    () => {
      renderSize('large');
      expect(
        mapPanel().getByText('One tile per rack. Click a rack to add its nodes to the form.')
      ).toBeInTheDocument();
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(tile('r202'));
      expect(nodes().value).toBe('c[0033-0064]');
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.change(nodes(), { target: { value: 'c[0001-1200]' } });
      expect(screen.getByText(/^1\s200 nodes: c\[0001-1200\]$/)).toBeInTheDocument();
      fireEvent.change(nodes(), { target: { value: 'c[0033-0064]' } });
      fireEvent.click(tile('r202'));
      expect(nodes().value).toBe('');
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'false');
      // Typed by hand, a set that holds the whole rack presses it too.
      type(nodes(), 'c[0001-0064]');
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'true');
      type(nodes(), 'c[0001-0064');
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'false');
    },
    LARGE_TIMEOUT
  );

  it(
    'hands the form only the nodes of a rack that Slurm knows, which press its tile',
    () => {
      renderSlurm(
        {},
        undefined,
        (s) => ({
          ...s,
          hosts: s.hosts.map((h) => (h.name === 'c0033' ? { ...h, slurm: null } : h)),
        }),
        'jdoe',
        CAN_ALL,
        createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'large'))
      );
      fireEvent.click(tile('r202'));
      expect(nodes().value).toBe('c[0034-0064]');
      expect(screen.queryByText(/Not Slurm nodes/)).toBeNull();
      expect(resumeButton()).toBeEnabled();
      expect(tile('r202')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(tile('r202'));
      expect(nodes().value).toBe('');
    },
    LARGE_TIMEOUT
  );

  it(
    'presses a whole rack of the bars whose nodes are in the form',
    () => {
      renderSize('large');
      fireEvent.click(mapPanel().getByRole('radio', { name: 'Bars' }));
      const bar = () =>
        document.querySelector<HTMLElement>('button[aria-label^="rack r202, whole"]')!;
      expect(bar()).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(bar());
      expect(nodes().value).toBe('c[0033-0064]');
      expect(bar()).toHaveAttribute('aria-pressed', 'true');
    },
    LARGE_TIMEOUT
  );

  it('says in the form what a click on the map adds, in each view', () => {
    renderSlurm();
    const says = (what: string) =>
      screen.getByText(
        `A node or a node set, such as c[001-004]. A click on the map adds or removes ${what}.`
      );
    expect(says('a node')).toBeInTheDocument();
    for (const view of ['Racks', 'Bars']) {
      fireEvent.click(mapPanel().getByRole('radio', { name: view }));
      expect(says('a rack')).toBeInTheDocument();
    }
  });

  it('speaks of slices of names in the form where the inventory has no rack', () => {
    renderSlurm({}, undefined, (s) => ({
      ...s,
      inventory: s.inventory.map((h) => ({ ...h, rack: null })),
      hosts: s.hosts.map((h) => ({ ...h, rack: null })),
    }));
    fireEvent.click(mapPanel().getByRole('radio', { name: 'Bars' }));
    expect(screen.getByText(/adds or removes a slice of 32 names\.$/)).toBeInTheDocument();
  });

  it('has no button for its view while the map waits for Slurm', () => {
    renderSlurm({}, undefined, (s) => ({
      ...s,
      reads: { ...s.reads, slurmSummary: { asOf: null, failure: null } },
    }));
    expect(screen.queryByRole('radiogroup', { name: 'Map view' })).toBeNull();
  });

  it(
    'opens the rack for who cannot act',
    () => {
      renderSize('large', CAN_NOTHING);
      expect(tile('r202')).not.toHaveAttribute('aria-pressed');
      expect(
        mapPanel().getByText('One tile per rack. A click opens its nodes')
      ).toBeInTheDocument();
      fireEvent.click(tile('r202'));
      expect(screen.getByText('Rack r202')).toBeInTheDocument();
    },
    LARGE_TIMEOUT
  );
});

describe('the tables', () => {
  it('shows Unknown instead of the last drained state when the Slurm read is stale', () => {
    renderSlurm({}, undefined, (snapshot) => ({
      ...snapshot,
      hosts: snapshot.hosts.map((h) =>
        h.name === 'c211' ? { ...h, packs: { ...h.packs, slurm: 'unknown' } } : h
      ),
    }));
    const table = within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
    const row = table.getByRole('row', { name: /c211/ });
    expect(within(row).getByRole('cell', { name: 'Unknown' })).toBeInTheDocument();
  });

  it('gives the date of every node out of production, from the reason time', () => {
    renderSlurm();
    const table = within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
    for (const name of ['c145', 'c017', 'c098', 'g013']) {
      const row = table.getByRole('row', { name: new RegExp(name) });
      expect(within(row).queryByText('—'), name).not.toBeInTheDocument();
    }
  });

  it('lists the drained nodes with their reason, and a Resume for each', () => {
    const { resume } = renderSlurm();
    const table = within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
    const row = table.getByRole('row', { name: /c211/ });
    expect(within(row).getByText('[jdoe] DIMM B2 swap')).toBeInTheDocument();
    expect(within(row).getByText('2 h')).toBeInTheDocument();
    // With its day in the first hours of one, when two hours ago was the day before.
    expect(within(row).getByText(/^(\d+ [A-Z][a-z]{2} )?\d\d:\d\d$/).tagName).toBe('TIME');
    fireEvent.click(within(row).getByRole('button', { name: 'Resume c211' }));
    expect(resume).toHaveBeenCalledExactlyOnceWith(['c211'], 'jdoe');
  });

  it('on a source with no action: no form, no Resume, and the map opens the host page', () => {
    renderSlurm({}, undefined, undefined, 'jdoe', CAN_NOTHING);
    expect(screen.queryByLabelText('Nodes')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Drain|Resume.*)$/ })).toBeNull();
    expect(screen.queryByText(/add it to the form/)).toBeNull();
    const table = within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
    expect(table.getAllByText('[jdoe] DIMM B2 swap')).not.toHaveLength(0);
    expect(table.queryByRole('columnheader', { name: 'Resume' })).toBeNull();
    fireEvent.click(mapCell('c001'));
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('Resume from Out of production writes "Resume" in the journal', () => {
    const { recordAction } = renderSlurm();
    const table = within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
    fireEvent.click(table.getByRole('button', { name: 'Resume c211' }));
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c211'], action: 'Resume', text: '', outSince: expect.any(Number) },
      'jdoe'
    );
  });

  // A resume leaves a node whose slurmd does not answer out of production, so its row never goes:
  // c145, whose slurmd fails, and c212, powered off. The focus cases below run on the cluster
  // without them.
  const silent = new Set(['c145', 'c212']);
  const answering = (s: Snapshot) => ({ ...s, hosts: s.hosts.filter((h) => !silent.has(h.name)) });

  it('moves the focus to the heading of the panel when the last Resume empties the table', () => {
    vi.useFakeTimers();
    try {
      renderSlurm({}, undefined, answering);
      const table = () => within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
      const buttons = table().getAllByRole('button', { name: /^Resume / });
      act(() => buttons.at(-1)!.focus());
      for (const button of buttons) fireEvent.click(button);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(screen.getByText('Every node is in production')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Out of production' })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves the focus to the next row when a Resume removes its own row', () => {
    vi.useFakeTimers();
    try {
      renderSlurm({}, undefined, answering);
      const table = () => within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
      const resumes = () => table().getAllByRole('button', { name: /^Resume / });
      const [first, second] = resumes();
      const gone = first.getAttribute('aria-label')!;
      const next = second.getAttribute('aria-label')!;
      act(() => first.focus());
      fireEvent.click(first);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(table().queryByRole('button', { name: gone })).toBeNull();
      expect(table().getByRole('button', { name: next })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves the focus to the row after the last of several Resumes', () => {
    vi.useFakeTimers();
    try {
      renderSlurm({}, undefined, answering);
      const table = () => within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
      const resumes = () => table().getAllByRole('button', { name: /^Resume / });
      const [first, second, third, ...rest] = resumes();
      const next = third.getAttribute('aria-label')!;
      expect(rest.length).toBeGreaterThan(0);
      for (const button of [first, second]) {
        act(() => button.focus());
        fireEvent.click(button);
      }
      act(() => void vi.advanceTimersByTime(60_000));
      expect(resumes()).toHaveLength(1 + rest.length);
      expect(table().getByRole('button', { name: next })).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps to the order the reader has put the rows in when a Resume removes one', () => {
    vi.useFakeTimers();
    try {
      renderSlurm({}, undefined, answering);
      const table = () => within(screen.getByRole('table', { name: 'Out of production in Slurm' }));
      const resumes = () => table().getAllByRole('button', { name: /^Resume / });
      const names = () => resumes().map((b) => b.getAttribute('aria-label')!);
      const unsorted = names();
      const node = () => table().getByRole('columnheader', { name: /^Node/ });
      fireEvent.click(within(node()).getByRole('button'));
      fireEvent.click(within(node()).getByRole('button'));
      const sorted = names();
      expect(sorted).toEqual([...unsorted].sort().reverse());
      expect(sorted).not.toEqual(unsorted);
      act(() => resumes()[0]!.focus());
      fireEvent.click(resumes()[0]!);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(names()).toEqual(sorted.slice(1));
      expect(resumes()[0]).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  const outTable = () => within(screen.getByRole('table', { name: 'Out of production in Slurm' }));

  it('says which drained node no longer responds, and keeps the reason and the time of its drain', () => {
    renderSlurm();
    const cells = (node: string) =>
      within(outTable().getByRole('row', { name: new RegExp(node) }))
        .getAllByRole('cell')
        .slice(1, 5)
        .map((c) => c.textContent);
    // The same drain: c212 was powered off after it.
    const [state, ...rest] = cells('c211');
    expect(state).toBe('Drained');
    expect(rest.at(-1)).toBe('[jdoe] DIMM B2 swap');
    expect(cells('c212')).toEqual(['Drained not responding', ...rest]);
  });

  describe('a node that was just resumed', () => {
    const only = (state: 'resuming' | null) => (s: Snapshot) => ({
      ...s,
      hosts: s.hosts.map((h) => ({
        ...h,
        ...(h.slurm !== null && { slurm: h.name === 'c001' && state ? state : ('idle' as const) }),
      })),
    });
    const card = (label: string) =>
      screen.getAllByText(label).map((e) => e.closest('[class*="rounded"]')?.textContent ?? '');

    it('is neither in production, nor drained, nor down: the card counts it apart', () => {
      renderSlurm({}, undefined, only('resuming'));
      expect(card('In production').join()).toContain('447 / 448');
      expect(card('Out of production').join()).toMatch(/0 drained\s*0 down\s*1 resuming/);
      // The empty table does not say that every node is in production.
      expect(screen.queryByText('Every node is in production')).toBeNull();
      expect(screen.getByText('No node is drained or down in Slurm.')).toBeInTheDocument();
    });

    it('has no count when there is none', () => {
      renderSlurm({}, undefined, only(null));
      expect(screen.getByText('Every node is in production')).toBeInTheDocument();
      expect(screen.queryByText(/ resuming$/)).toBeNull();
    });
  });

  it('has Node, State, Since, For and Reason, and sorts on each', () => {
    // Three nodes out, the last one with nothing said of it.
    const out: Record<string, Partial<Snapshot['hosts'][number]>> = {
      c001: { slurm: 'drain', slurmReason: 'b', slurmReasonAt: 3 },
      c002: { slurm: 'down', slurmReason: 'a', slurmReasonAt: 5 },
      c003: { slurm: 'drain', slurmReason: '', slurmReasonAt: null },
    };
    renderSlurm({}, undefined, (s) => ({
      ...s,
      hosts: s.hosts.slice(0, 40).map((h) => ({
        ...h,
        slurm: h.slurm === null ? null : ('idle' as const),
        ...(out[h.name] && {
          ...out[h.name],
          slurmReasonAt: out[h.name]!.slurmReasonAt
            ? s.now - out[h.name]!.slurmReasonAt! * 3_600_000
            : null,
        }),
      })),
    }));
    const names = () =>
      outTable()
        .getAllByRole('button', { name: /^Resume / })
        .map((b) => b.getAttribute('aria-label')!.slice(-4));
    const headers = outTable().getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual([
      'Node',
      'State',
      'Since',
      'For',
      'Reason',
      'Resume',
    ]);
    expect(within(headers[5]!).queryByRole('button')).not.toBeInTheDocument();
    // Down first, as nothing is sorted yet.
    expect(names()).toEqual(['c002', 'c001', 'c003']);
    const cells = within(outTable().getByRole('row', { name: /c003/ })).getAllByRole('cell');
    expect(cells.slice(2, 5).map((c) => c.textContent)).toEqual(['—unknown', '—unknown', '—none']);
    for (const [column, expected] of [
      ['Node', ['c001', 'c002', 'c003']],
      ['State', ['c002', 'c001', 'c003']],
      ['Since', ['c002', 'c001', 'c003']],
      ['For', ['c001', 'c002', 'c003']],
      ['Reason', ['c002', 'c001', 'c003']],
    ] as const) {
      const header = outTable().getByRole('columnheader', { name: new RegExp(`^${column}`) });
      fireEvent.click(within(header).getByRole('button'));
      expect(names(), column).toEqual(expected);
    }
  });

  describe('on a phone', () => {
    beforeEach(() => setWindowWidth(390));
    const cardOf = (text: string) =>
      screen
        .getAllByRole('listitem')
        .find((li) => li.hasAttribute('data-row-key') && li.textContent.includes(text))!;

    it('gives a node out of production its state, its Resume, for how long and why', () => {
      const { resume } = renderSlurm();
      const card = cardOf('c098');
      expect(card).toHaveTextContent(
        /^c098\s*Drained\s*Resume\s*1 d 2 h · \[mlefevre\] IB link flapping, investigating$/
      );
      fireEvent.click(within(card).getByRole('button', { name: 'Resume c098' }));
      expect(resume).toHaveBeenCalledExactlyOnceWith(['c098'], 'jdoe');
    });

    it('moves the focus to the next card when a Resume removes its own', () => {
      vi.useFakeTimers();
      try {
        renderSlurm({}, undefined, answering);
        const resumes = () =>
          screen
            .getAllByRole('button', { name: /^Resume / })
            .filter((b) => b.closest('li') !== null);
        const [first, second] = resumes();
        const next = second!.getAttribute('aria-label')!;
        act(() => first!.focus());
        fireEvent.click(first!);
        act(() => void vi.advanceTimersByTime(60_000));
        expect(first).not.toBeInTheDocument();
        expect(resumes()[0]).toHaveAccessibleName(next);
        expect(resumes()[0]).toHaveFocus();
      } finally {
        vi.useRealTimers();
      }
    });

    it('gives a partition how many nodes it has and how many are out, over its bar', () => {
      renderSlurm();
      const card = cardOf('gpu');
      expect(card).toHaveTextContent(/^gpu\s*64 nodes, 1 drained$/);
      expect(within(card).getByRole('img')).toHaveAccessibleName(/Drained 1/);
    });
  });

  it('the Job cell of the Jobs table is a job id, in mono', () => {
    renderSlurm();
    const table = screen.getByRole('table', { name: 'Running jobs' });
    const id = within(table).getAllByRole('row')[1]!.querySelector('td')!.firstElementChild!;
    expect(id).toHaveClass('font-mono');
    expect(id.textContent).toMatch(/^\d+$/);
  });
});

describe('out of production, by reason', () => {
  const HOUR = 3_600_000;
  const view = (name: string) => screen.getByRole('radio', { name });
  const panel = () => screen.getByRole('region', { name: 'Out of production' });
  const table = () => within(screen.getByRole('table', { name: 'Out of production by reason' }));
  /** The cells of each row, but for the button that opens it. */
  const cells = () =>
    table()
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .slice(1)
          .map((c) => c.textContent)
      );
  /** The nodes that Slurm keeps out, and no other. */
  type Out = Record<string, Partial<Snapshot['hosts'][number]>>;
  const outOnly = (out: () => Out) => (s: Snapshot) => ({
    ...s,
    hosts: s.hosts.map((h) => ({
      ...h,
      ...(h.slurm !== null && { slurm: 'idle' as const, slurmReason: '', slurmReasonAt: null }),
      notResponding: false,
      ...out()[h.name],
    })),
  });
  const down = (at: number): Out[string] => ({
    slurm: 'down',
    slurmReason: 'Not responding',
    slurmReasonAt: at,
  });
  const drained = (slurmReason: string, at: number): Out[string] => ({
    slurm: 'drain',
    slurmReason,
    slurmReasonAt: at,
  });
  // Half a minute more, as the simulated clock can be a little behind.
  const ago = (hours: number) => Date.now() - hours * HOUR - 30_000;
  const three = (): Out => ({
    c001: down(ago(1)),
    c002: drained('[jdoe] DIMM swap', ago(2)),
    c003: drained('[alice] DIMM swap', ago(5)),
    c100: drained('', ago(1)),
  });
  const byReason = (out: () => Out = three, can: Can = CAN_ALL) =>
    renderSlurm({ outOfProduction: 'reason' }, undefined, outOnly(out), 'jdoe', can);
  const pick = (key: string) =>
    table().getByRole('button', { name: new RegExp(`^Pick.* ${key}$`) });

  it('starts by node at 488 hosts, and keeps the view chosen', () => {
    const { unmount, ui } = renderSlurm();
    expect(view('By node')).toBeChecked();
    expect(
      within(panel()).getByText(
        'Drained and down nodes, with the reason Slurm keeps and when it set it.'
      )
    ).toBeInTheDocument();
    fireEvent.click(view('By reason'));
    expect(table().getAllByRole('row').length).toBeGreaterThan(1);
    unmount();
    render(ui);
    expect(view('By reason')).toBeChecked();
    fireEvent.click(view('By node'));
    expect(localStorage.getItem('bbui.slurm.outOfProduction')).toBeNull();
  });

  it('starts by reason above 1,000 hosts, a rack that is down in a row of its own', () => {
    renderSlurm(
      {},
      undefined,
      undefined,
      'jdoe',
      CAN_ALL,
      createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'large'))
    );
    const [first, second] = table()
      .getAllByRole('row')
      .slice(1, 3)
      .map((row) => row.textContent);
    const title = screen.getByText(/^\d+ nodes, by reason\. Open a line for its nodes, or pick/);
    expect(title).toBeInTheDocument();
    expect(first).toMatch(/^Down\d+Not responding\d+ nodes in \d+ racksSlurm/);
    expect(second).toContain('Not responding, the whole rack r202c[0033-0064] (32, r202)Slurm');
  }, 30_000);

  it('has a row per state and reason, down first, and says where, by whom and since when', () => {
    byReason();
    expect(
      table()
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
        .slice(1)
    ).toEqual(['State', 'Nodes', 'Reason', 'Where', 'By', 'Newest', 'Oldest', 'Pick']);
    expect(cells()).toEqual([
      ['Down', '1', 'Not responding', 'c001', 'Slurm', '1 h', '1 h', 'Pick'],
      ['Drained', '2', 'DIMM swap', 'c[002-003] (2)', 'alice, jdoe', '2 h', '5 h', 'Pick'],
      ['Drained', '1', '—none', 'c100', 'Slurm', '1 h', '1 h', 'Pick'],
    ]);
    expect(
      within(panel()).getByText(
        '4 nodes, by reason. Open a line for its nodes, or pick them for the form.'
      )
    ).toBeInTheDocument();
  });

  it('counts the nodes of a set too long for its place', () => {
    byReason(() =>
      Object.fromEntries(
        ['c001', 'c011', 'c021', 'c031', 'c041'].map((name) => [name, down(Date.now())])
      )
    );
    expect(cells()[0]![3]).toMatch(/^5 nodes in \d racks?$/);
  });

  it('counts the racks of a set of more than three', () => {
    byReason(() =>
      Object.fromEntries(
        Array.from({ length: 128 }, (_, i) => [
          `c${String(i + 1).padStart(3, '0')}`,
          drained('CDU', ago(1)),
        ])
      )
    );
    expect(cells()[0]![3]).toBe('c[001-128] (128, 4 racks)');
  });

  it('opens a row on its nodes, each a link', () => {
    byReason();
    fireEvent.click(table().getByRole('button', { name: /details for Drained, DIMM swap$/ }));
    const links = within(
      screen.getByRole('list', { name: 'Nodes: Drained, DIMM swap' })
    ).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['c002', '/hosts/c002'],
      ['c003', '/hosts/c003'],
    ]);
  });

  it('puts the nodes of a row in the form, in place of the ones before, and empties it', () => {
    byReason();
    type(nodes(), 'c200');
    fireEvent.click(pick('Down, Not responding'));
    expect(nodes()).toHaveValue('c001');
    expect(pick('Down, Not responding')).toHaveTextContent('Picked');
    expect(pick('Down, Not responding')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pick('Drained, DIMM swap'));
    expect(nodes()).toHaveValue('c[002-003]');
    expect(pick('Drained, DIMM swap')).toHaveAttribute('aria-pressed', 'true');
    expect(pick('Down, Not responding')).toHaveAttribute('aria-pressed', 'false');
    expect(pick('Down, Not responding')).toHaveTextContent(/^Pick$/);
    // One node more in the form: it is no longer what the row holds.
    type(nodes(), 'c[002-004]');
    expect(pick('Drained, DIMM swap')).toHaveAttribute('aria-pressed', 'false');
    type(nodes(), 'c[002-003]');
    fireEvent.click(pick('Drained, DIMM swap'));
    expect(nodes()).toHaveValue('');
  });

  it('has no Pick for who cannot act, who reads the rest', () => {
    byReason(three, CAN_NOTHING);
    expect(screen.queryByRole('button', { name: /^Pick/ })).toBeNull();
    expect(cells()[1]).toEqual([
      'Drained',
      '2',
      'DIMM swap',
      'c[002-003] (2)',
      'alice, jdoe',
      '2 h',
      '5 h',
    ]);
    expect(
      within(panel()).getByText('4 nodes, by reason. Open a line for its nodes.')
    ).toBeInTheDocument();
  });

  it.each([
    ['its Pick', () => pick('Down, Not responding')],
    [
      'a node of it, open',
      () => {
        fireEvent.click(table().getByRole('button', { name: /details for Down, Not responding$/ }));
        return screen.getByRole('list', { name: /^Nodes: / }).querySelector('a')!;
      },
    ],
  ])('moves the focus to the heading when the row that has it on %s goes', (_, target) => {
    vi.useFakeTimers();
    try {
      let out = three();
      byReason(() => out);
      const has = target();
      act(() => has.focus());
      const { c002, c003, c100 } = out;
      out = { c002: c002!, c003: c003!, c100: c100! };
      act(() => void vi.advanceTimersByTime(60_000));
      expect(cells()).toHaveLength(2);
      expect(screen.getByRole('heading', { name: 'Out of production' })).toHaveFocus();
      act(() => nodes().focus());
      // The reader has the focus elsewhere when another row goes: it stays there.
      out = { c100: c100! };
      act(() => void vi.advanceTimersByTime(60_000));
      expect(cells()).toHaveLength(1);
      expect(nodes()).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says no state from old data', () => {
    renderSlurm({ outOfProduction: 'reason' }, undefined, (s) => {
      const old = outOnly(three)(s);
      return { ...old, sources: { ...s.sources, slurm: { ...s.sources.slurm, asOf: 1 } } };
    });
    expect(cells().map(([state]) => state)).toEqual(['Unknown', 'Unknown', 'Unknown']);
  });

  it('says that every node is in production when none is out', () => {
    byReason(() => ({}));
    expect(within(panel()).getByText('Every node is in production')).toBeInTheDocument();
    expect(within(panel()).getByText('Drained and down nodes, by reason.')).toBeInTheDocument();
  });

  it('has no switch while Slurm has not answered', () => {
    renderSlurm({}, undefined, (s) => ({
      ...s,
      reads: { ...s.reads, slurmSummary: { asOf: null, failure: null } },
    }));
    expect(screen.queryByRole('radiogroup', { name: 'Out of production view' })).toBeNull();
  });

  it('leaves out the oldest where the window is narrow', () => {
    setWindowWidth(1280);
    byReason();
    expect(table().queryByRole('columnheader', { name: /^Oldest/ })).toBeNull();
    expect(table().getByRole('columnheader', { name: /^Newest/ })).toBeInTheDocument();
  });

  it('is a card a reason on a phone, with its Pick', () => {
    setWindowWidth(390);
    byReason();
    const card = screen
      .getAllByRole('listitem')
      .find((li) => li.hasAttribute('data-row-key') && li.textContent.includes('DIMM swap'))!;
    expect(card).toHaveTextContent(/DIMM swap\s*Pick\s*Drained · 2 nodes in rack r01 · 2 h/);
    fireEvent.click(within(card).getByRole('button', { name: 'Pick Drained, DIMM swap' }));
    expect(nodes()).toHaveValue('c[002-003]');
  });
});

describe('the Jobs table', () => {
  const base = {
    account: 'ml',
    cpus: 96,
    start: null,
    submit: null,
    reason: '',
    nodes: '',
    partition: 'cpu',
  };
  const jobs = (s: Snapshot): Snapshot => ({
    ...s,
    jobs: {
      running: [
        {
          ...base,
          id: 71,
          name: 'train_llm',
          user: 'cnguyen',
          partition: 'gpu',
          nodes: 'g042',
          start: s.now - (4 * 60 + 59) * 60_000,
        },
        { ...base, id: 72, name: 'wrf_run', user: 'jgarnier', nodes: 'c[001-010]', start: s.now },
        { ...base, id: 73, name: 'namd_sim', user: 'jgarnier', nodes: 'c[011-012]', start: s.now },
      ],
      pending: [{ ...base, id: 81, name: 'later', user: 'cnguyen', submit: s.now }],
    },
  });
  const table = (name = 'Running jobs') => within(screen.getByRole('table', { name }));
  const names = (name?: string) =>
    table(name)
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).queryAllByRole('cell')[1]?.textContent);
  const panel = () => within(screen.getByRole('region', { name: 'Jobs' }));
  const search = (value: string) => type(panel().getByRole('searchbox'), value);
  const filter = (column: string, value: string) => {
    fireEvent.click(table().getByRole('button', { name: new RegExp(`Filter.*${column}`, 'i') }));
    fireEvent.click(screen.getByRole('checkbox', { name: value }));
  };
  const sort = (column: string) =>
    fireEvent.click(
      within(table().getByRole('columnheader', { name: new RegExp(`^${column}`) })).getAllByRole(
        'button'
      )[0]!
    );

  it('says when a job started and how long it has run, never how long ago', () => {
    renderSlurm({}, undefined, jobs);
    const row = table().getByRole('row', { name: /train_llm/ });
    expect(within(row).getByText('4 h 59')).toBeInTheDocument();
    expect(within(row).getByText(/^(\d+ [A-Z][a-z]{2} )?\d\d:\d\d$/).tagName).toBe('TIME');
    expect(screen.queryByText(/\bago$/)).not.toBeInTheDocument();
  });

  it.each([
    ['the id', '72', ['wrf_run']],
    ['the name', 'llm', ['train_llm']],
    ['the user', 'jgarn', ['wrf_run', 'namd_sim']],
    ['the set', 'c[011', ['namd_sim']],
    ['a node of a set', 'c005', ['wrf_run']],
    ['a partition, which is left to its filter', 'gpu', [undefined]],
  ])('searches %s', (_, text, expected) => {
    renderSlurm({}, undefined, jobs);
    search(text);
    expect(names()).toEqual(expected);
  });

  it.each([
    ['User', 'jgarnier', ['wrf_run', 'namd_sim']],
    ['Partition', 'gpu', ['train_llm']],
  ])('filters on %s', (column, value, expected) => {
    renderSlurm({}, undefined, jobs);
    filter(column, value);
    expect(names()).toEqual(expected);
  });

  it('says that no job matches, and not that none runs', () => {
    renderSlurm({}, undefined, jobs);
    search('zzz');
    expect(panel().getByText('No job matches')).toBeInTheDocument();
    expect(panel().queryByText('No running job')).not.toBeInTheDocument();
  });

  it('starts the other list with no search, no sort and no filter', () => {
    renderSlurm({}, undefined, jobs);
    search('train');
    sort('Name');
    filter('User', 'cnguyen');
    expect(names()).toEqual(['train_llm']);
    expect(panel().getByPlaceholderText('Search a job, a user or a node')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Pending' }));
    expect(names('Pending jobs')).toEqual(['later']);
    // No node to find: a pending job has none yet.
    expect(panel().getByPlaceholderText('Search a job or a user')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Running' }));
    expect(names()).toEqual(['train_llm', 'wrf_run', 'namd_sim']);
    expect(panel().getByRole('searchbox')).toHaveValue('');
    expect(table().getByRole('columnheader', { name: /^Name/ })).not.toHaveAttribute(
      'aria-sort',
      'ascending'
    );
  });
});

describe('the partitions panel', () => {
  const layoutSwitch = () => screen.getByRole('radiogroup', { name: 'Partitions layout' });

  it('says how many partitions the pack reports', () => {
    renderSlurm();
    expect(screen.getByText('6 partitions, read every 30 s by the Slurm pack')).toBeInTheDocument();
  });

  it('is a table by default, with zero shown as a dash', () => {
    renderSlurm();
    const table = within(screen.getByRole('table', { name: 'Partitions by node state' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Partition',
      'States',
      'Nodes',
      'Allocated',
      'Mixed',
      'Idle',
      'Drained',
      'Down',
      'Unknown',
    ]);
    expect(table.getAllByRole('row')).toHaveLength(7);
    expect(table.getAllByRole('cell', { name: 'none' }).length).toBeGreaterThan(0);
    expect(table.queryByText('0')).not.toBeInTheDocument();
  });

  it('draws every partition with no pager under the table', () => {
    renderSlurm();
    expect(
      within(screen.getByRole('table', { name: 'Partitions by node state' })).getAllByRole('row')
    ).toHaveLength(7);
    expect(
      screen.queryByRole('navigation', { name: 'Partitions pagination' })
    ).not.toBeInTheDocument();
  });

  const firstColumn = () =>
    within(screen.getByRole('table', { name: 'Partitions by node state' }))
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('cell')[0].textContent);
  const sortBy = (name: string) => {
    const header = within(
      screen.getByRole('table', { name: 'Partitions by node state' })
    ).getByRole('columnheader', { name: new RegExp(`^${name}`) });
    fireEvent.click(within(header).getByRole('button'));
  };

  it('sorts by the nodes, and a dash sorts as zero', () => {
    renderSlurm();
    sortBy('Nodes');
    const ascending = firstColumn();
    expect(ascending[0]).toBe('debug');
    sortBy('Nodes');
    expect(firstColumn()[0]).toBe('preempt');
    // Idle: ascending, then descending; a dash sorts as zero.
    const idle = () =>
      within(screen.getByRole('table', { name: 'Partitions by node state' }))
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[5].textContent)
        .map((t) => (t === '\u2014none' ? 0 : Number(t)));
    sortBy('Idle');
    expect(new Set(idle()).size).toBeGreaterThan(1);
    expect(idle()).toEqual([...idle()].sort((a, b) => a - b));
    sortBy('Idle');
    expect(idle()).toEqual([...idle()].sort((a, b) => b - a));
  });

  it.each([
    [
      'Partitions',
      'No partition in the Slurm data',
      'The Slurm pack lists no partition for this cluster.',
    ],
    ['Running jobs', 'No running job', 'Slurm runs no job right now.'],
    ['Pending jobs', 'No pending job', 'Every job submitted has started.'],
    ['Out of production', 'Every node is in production', 'No node is drained or down in Slurm.'],
  ])('says why %s is empty', (place, title, sentence) => {
    renderSlurm(
      {},
      (p) => (place === 'Partitions' ? [] : p),
      (s) => ({
        ...s,
        jobs: { running: [], pending: [] },
        hosts: s.hosts.map((h) =>
          h.slurm === 'drain' || h.slurm === 'down' ? { ...h, slurm: 'idle' as const } : h
        ),
      })
    );
    if (place === 'Pending jobs') fireEvent.click(screen.getByRole('radio', { name: 'Pending' }));
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('says one partition in the singular', () => {
    renderSlurm({}, (p) => p.filter((n) => n === 'cpu'));
    expect(screen.getByText('1 partition, read every 30 s by the Slurm pack')).toBeInTheDocument();
  });

  it('shows an empty state, not an empty table, when there is no partition', () => {
    renderSlurm({}, () => []);
    expect(screen.getByText('0 partitions, read every 30 s by the Slurm pack')).toBeInTheDocument();
    expect(screen.getByText('No partition in the Slurm data')).toBeInTheDocument();
    expect(
      screen.queryByRole('table', { name: 'Partitions by node state' })
    ).not.toBeInTheDocument();
  });

  it('draws each state as the node map draws it, in the bar and in the legend', () => {
    // The partitions take each look from nodeGridStateClass: this checks they pass it the map's
    // Slurm states, and that NodeGrid's own legend agrees.
    renderSlurm({ partitionsLayout: 'cards' });
    // The paint of a mark: its colors, light and dark, its border (hollow, half, dashed), the half
    // gradient and the stripes of a hatched one. Not its size or shape.
    const paint = (el: Element | null | undefined) =>
      [...(el?.classList ?? [])]
        .filter((c) => /^(dark:)?(bg|border)-|^\[mask-image:|^(dark:)?\[--node-grid-color:/.test(c))
        .sort();
    const map = within(screen.getByRole('group', { name: 'Cluster map, Slurm layer' }));
    const mapLegend = within(map.getByRole('list', { name: 'Legend' }));
    const mapSwatch = (label: string) =>
      mapLegend.getByText(label).closest('li')?.querySelector('span');
    const card = within(screen.getByRole('region', { name: 'Partition preempt' }));
    const items = card.getAllByRole('listitem');
    // NodeStateBar wraps the paint of a segment in a span of its own, which holds its share.
    const segments = [...card.getByRole('img').children].map((s) => s.firstElementChild);
    expect(items.map((i) => i.textContent?.replace(/ \d+$/, ''))).toEqual([
      'Idle',
      'Mixed',
      'Allocated',
      'Drained',
      'Down',
    ]);
    items.forEach((item, i) => {
      const label = item.textContent?.replace(/ \d+$/, '') ?? '';
      // StateMark: a box, and the mark inside it.
      const mark = item.querySelector('span > span');
      const swatch = paint(mark);
      expect(swatch.length, label).toBeGreaterThan(0);
      expect(swatch, label).toEqual(paint(mapSwatch(label)));
      expect(paint(segments[i]), label).toEqual(swatch);
      // The color is the data: forced colors leave it alone, as they leave NodeGrid's marks.
      for (const el of [mark, segments[i]]) {
        expect(el?.classList.contains('forced-color-adjust-none'), label).toBe(true);
      }
    });
  });

  describe('under a personal style', () => {
    // Shapes only, and Mixed edited to a teal half circle.
    const personal: NodeMapStyle = {
      preset: 'shapes',
      states: { slurm: { mix: { intent: 'teal', fill: 'half', shape: 'circle' } } },
    };
    const tokens = (look: MarkStyle) => nodeGridStateClass(look).trim().split(/\s+/);
    const renderStyled = (style: NodeMapStyle | null, layout: 'cards' | 'table') => {
      const config = {
        ...DEFAULT_CONFIG,
        slurm: { ...DEFAULT_CONFIG.slurm, partitionsLayout: layout },
      };
      const prefs = {
        preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle: style },
        appearance: DEFAULT_APPEARANCE,
      } as PreferencesContextValue;
      render(
        <ConfigContext value={{ config, warning: null }}>
          <PreferencesContext value={prefs}>
            <DataSourceProvider source={createSimulatorSource()}>
              <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
                <MemoryRouter>
                  <Slurm />
                </MemoryRouter>
              </RoleContext>
            </DataSourceProvider>
          </PreferencesContext>
        </ConfigContext>
      );
    };
    const idOf = (label: string) =>
      legendStates('slurm').find((e) => e.label === label)?.key ?? label;
    const has = (el: Element | null | undefined, look: MarkStyle) => {
      for (const c of tokens(look)) expect(el?.classList.contains(c), c).toBe(true);
    };

    it('draws each bar segment with exactly the look of its state', () => {
      renderStyled(personal, 'cards');
      const card = within(screen.getByRole('region', { name: 'Partition preempt' }));
      const labels = card.getAllByRole('listitem').map((i) => i.textContent?.replace(/ \d+$/, ''));
      const segments = [...card.getByRole('img').children].map((s) => s.firstElementChild);
      expect(segments).toHaveLength(labels.length);
      segments.forEach((seg, i) => {
        const look = lookOf(personal, 'slurm', idOf(labels[i] ?? ''));
        has(seg, look);
        expect(seg?.classList.contains('forced-color-adjust-none')).toBe(true);
      });
    });

    it('draws each card swatch with the look and the shape of its state', () => {
      renderStyled(personal, 'cards');
      const card = within(screen.getByRole('region', { name: 'Partition preempt' }));
      for (const item of card.getAllByRole('listitem')) {
        const label = item.textContent?.replace(/ \d+$/, '') ?? '';
        const look = lookOf(personal, 'slurm', idOf(label));
        const mark = item.querySelector('span > span');
        has(mark, look);
        expect(mark?.classList.contains('rounded-full'), label).toBe(label === 'Mixed');
      }
    });

    it('draws the table bar with the look of its state', () => {
      renderStyled(personal, 'table');
      const bar = screen.getAllByRole('img')[0];
      const names = (bar.getAttribute('aria-label') ?? '')
        .split(', ')
        .map((x) => x.replace(/ \d+$/, ''));
      [...bar.children].forEach((seg, i) =>
        has(seg.firstElementChild, lookOf(personal, 'slurm', idOf(names[i])))
      );
    });

    it('falls back to the site style when there is no personal one', () => {
      renderStyled(null, 'cards');
      const card = within(screen.getByRole('region', { name: 'Partition preempt' }));
      const mixed = card.getByText('Mixed').closest('li')?.querySelector('span > span');
      has(mixed, lookOf(DEFAULT_NODE_MAP_STYLE, 'slurm', 'mix'));
      expect(mixed?.classList.contains('rounded-full')).toBe(false);
    });
  });

  it('keeps a single Down node among 384 visible, at least 4 px', () => {
    // min-w-1 is 0.25rem, 4 px: a share of 1 in 384 would be under a pixel without it.
    renderSlurm({ partitionsLayout: 'cards' });
    const bar = screen
      .getAllByRole('img')
      .find((b) => /Down 1(,|$)/.test(b.getAttribute('aria-label') ?? ''));
    const down = bar?.querySelector('[data-state="down"]');
    expect(down?.classList.contains('min-w-1')).toBe(true);
  });

  it('names only the non-zero states of a bar', () => {
    renderSlurm({ partitionsLayout: 'cards' });
    for (const bar of screen.getAllByRole('img')) {
      expect(bar.getAttribute('aria-label')).not.toMatch(/ 0(,|$)/);
    }
  });

  it('shows cards from the switch and keeps the choice for a new render', () => {
    const { unmount, ui } = renderSlurm();
    fireEvent.click(within(layoutSwitch()).getByRole('radio', { name: 'Cards' }));
    expect(
      screen.queryByRole('table', { name: 'Partitions by node state' })
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('region', { name: /^Partition / })).toHaveLength(6);
    unmount();
    render(ui);
    expect(screen.getAllByRole('region', { name: /^Partition / })).toHaveLength(6);
    expect(
      screen.queryByRole('table', { name: 'Partitions by node state' })
    ).not.toBeInTheDocument();
  });

  it('starts as cards when the site says so, and the switch goes back to the table', () => {
    renderSlurm({ partitionsLayout: 'cards' });
    expect(screen.getAllByRole('region', { name: /^Partition / })).toHaveLength(6);
    fireEvent.click(within(layoutSwitch()).getByRole('radio', { name: 'Table' }));
    expect(screen.getByRole('table', { name: 'Partitions by node state' })).toBeInTheDocument();
  });
});

describe('the partitions, when there are many', () => {
  /** Each Slurm node in one of `count` partitions, p01 and on. */
  const split = (count: number) => (s: Snapshot) => ({
    ...s,
    hosts: s.hosts.map((h, i) => ({
      ...h,
      partitions: h.slurm === null ? [] : [`p${String((i % count) + 1).padStart(2, '0')}`],
    })),
  });
  const search = () => screen.queryByPlaceholderText('Search a partition');

  it('has a search on the name above 20 of them, and draws them all', () => {
    const { unmount } = renderSlurm({}, undefined, split(20));
    expect(search()).toBeNull();
    unmount();
    renderSlurm({}, undefined, split(21));
    const names = () =>
      within(screen.getByRole('table', { name: 'Partitions by node state' }))
        .getAllByRole('row')
        .slice(1)
        .map((r) => within(r).getAllByRole('cell')[0]!.textContent);
    expect(names()).toHaveLength(21);
    fireEvent.change(search()!, { target: { value: 'p07' } });
    expect(names()).toEqual(['p07']);
    fireEvent.change(search()!, { target: { value: 'nope' } });
    expect(screen.getByText('No partition matches')).toBeInTheDocument();
  });
});

describe('the page of a large cluster', () => {
  const LARGE_TIMEOUT = 30_000;
  // A copy of the page at 10,000 hosts, cheap to draw: the size is the site's number.
  const renderLarge = (
    shape: (s: Snapshot) => Snapshot = (s) => s,
    tools?: { slurmrestd: boolean }
  ) => renderSlurm({}, undefined, shape, 'jdoe', CAN_ALL, undefined, { marksMax: 100 }, tools);
  const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  const table = () => within(screen.getByRole('table', { name: 'Partitions by node state' }));
  const headers = () =>
    table()
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
  const waiting = () => screen.getByRole('region', { name: 'Why jobs wait' });
  const job = (id: number, over: Partial<Snapshot['jobs']['pending'][number]>) => ({
    id,
    name: 'train',
    user: 'jdoe',
    account: 'ml',
    partition: 'cpu',
    nodes: '',
    cpus: 1,
    start: null,
    submit: null,
    reason: 'Priority',
    ...over,
  });
  const pending = (jobs: Partial<Snapshot['jobs']['pending'][number]>[]) => (s: Snapshot) => ({
    ...s,
    jobs: { running: [], pending: jobs.map((over, i) => job(i + 1, over)) },
  });

  it('puts the map first and the partitions after the nodes out, and says why jobs wait', () => {
    const { unmount } = renderSlurm();
    expect(titles()).toEqual([
      'Partitions',
      'Node map',
      'Drain or resume',
      'Out of production',
      'Jobs',
      'Last Slurm actions',
    ]);
    unmount();
    renderLarge();
    expect(titles()).toEqual([
      'Node map',
      'Drain or resume',
      'Out of production',
      'Partitions',
      'Why jobs wait',
      'Jobs',
      'Last Slurm actions',
    ]);
  });

  it('is a table of the partitions alone, those with the most nodes out first', () => {
    localStorage.setItem(
      'bbui.slurm.partitionsLayout',
      JSON.stringify({ layout: 'cards', site: 'auto/4' })
    );
    renderLarge((s) => {
      const nodes = s.hosts.filter((h) => h.slurm !== null).slice(0, 12);
      const partitionOf = (i: number) => ['b', 'a', 'z'][Math.floor(i / 4)]!;
      const out = new Map([
        [8, 'drain'],
        [9, 'down'],
      ] as const);
      return {
        ...s,
        hosts: nodes.map((h, i) => ({
          ...h,
          slurm: out.get(i as 8 | 9) ?? ('idle' as const),
          partitions: [partitionOf(i)],
        })),
        jobs: { running: [], pending: [job(1, { partition: 'a,z' }), job(2, { partition: 'z' })] },
      };
    });
    expect(screen.queryByRole('radiogroup', { name: 'Partitions layout' })).toBeNull();
    expect(headers()).toEqual([
      'Partition',
      'States',
      'Nodes',
      'Idle',
      'Drained',
      'Down',
      'Out',
      'Jobs waiting',
    ]);
    expect(
      screen.getByText(
        '3 partitions, those with the most nodes out first. A node can be in several.'
      )
    ).toBeInTheDocument();
    const rows = table().getAllByRole('row').slice(1);
    expect(
      rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent)
          .filter((_, i) => i !== 1)
      )
    ).toEqual([
      ['z', '4', '2', '1', '1', '50.0 %', '2'],
      ['a', '4', '4', '—none', '—none', '—none', '1'],
      ['b', '4', '4', '—none', '—none', '—none', '—none'],
    ]);
  });

  it('counts why jobs wait, by reason, by partition and by user', () => {
    const reason = 'x'.repeat(200);
    renderLarge(
      pending([
        ...Array.from({ length: 1200 }, () => ({})),
        ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((user) => ({ user, reason: '' })),
        { reason, partition: 'cpu,gpu' },
      ])
    );
    expect(within(waiting()).getByText(/^1\s208 pending$/)).toBeInTheDocument();
    const said = (name: string) =>
      within(within(waiting()).getByRole('list', { name }))
        .getAllByRole('listitem')
        .map((li) => li.textContent);
    expect(said('By reason')).toEqual([`Priority 1\u00a0200`, 'None 7', `${reason} 1`]);
    expect(within(waiting()).getByTitle(reason)).toBeInTheDocument();
    expect(said('By partition')).toEqual([`cpu 1\u00a0208`, 'gpu 1']);
    expect(said('By user')).toEqual([
      `jdoe 1\u00a0201`,
      'a 1',
      'b 1',
      'c 1',
      'd 1',
      'e 1',
      'and 2 more',
    ]);
  });

  it('has a column for the nodes of unknown state when old data leaves some', () => {
    renderLarge((s) => ({
      ...s,
      hosts: s.hosts.map((h) => ({ ...h, packs: { ...h.packs, slurm: 'unknown' as const } })),
    }));
    expect(headers()).toContain('Unknown');
  });

  it('keeps what the form holds when the cluster crosses the size', () => {
    vi.useFakeTimers();
    try {
      let few = true;
      renderLarge((s) => (few ? { ...s, inventory: s.inventory.slice(0, 90) } : s));
      type(nodes(), 'c[001-002]');
      type(reason(), 'disk swap');
      for (const [now, first] of [
        [false, 'Node map'],
        [true, 'Partitions'],
      ] as const) {
        few = now;
        act(() => void vi.advanceTimersByTime(60_000));
        expect(titles()[0]).toBe(first);
        expect(nodes()).toHaveValue('c[001-002]');
        expect(reason()).toHaveValue('disk swap');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('says that no job waits', () => {
    renderLarge(pending([]));
    expect(within(waiting()).getByText('No pending job')).toBeInTheDocument();
  });

  it('says why there is no job to count while slurmrestd is silent, and has no column for them', () => {
    renderLarge((s) => ({
      ...s,
      reads: { ...s.reads, jobs: { asOf: null, failure: null } },
    }));
    expect(within(waiting()).getByText('No data yet')).toBeInTheDocument();
    expect(headers()).not.toContain('Jobs waiting');
  });

  it('has neither the card nor the column on a site without slurmrestd', () => {
    renderLarge(undefined, { slurmrestd: false });
    expect(titles()).not.toContain('Why jobs wait');
    expect(headers()).not.toContain('Jobs waiting');
  });

  it(
    'writes the numbers of 10,000 nodes with their thousands apart',
    () => {
      renderSlurm(
        {},
        undefined,
        undefined,
        'jdoe',
        CAN_ALL,
        createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'large'))
      );
      expect(screen.getByText(/^\d\s\d{3} \/ 9\s856$/)).toBeInTheDocument();
      expect(screen.getByText(/^of the CPUs of 9\s856 Slurm nodes$/)).toBeInTheDocument();
      expect(table().getAllByRole('row').length).toBeGreaterThan(1);
    },
    LARGE_TIMEOUT
  );
});

describe('the KPI row', () => {
  /** `gpu` and `cpu` false: Prometheus answers that series with no point. */
  async function renderKpis({
    gpu = true,
    cpu = true,
    kpis = {},
    director = true,
  }: { gpu?: boolean; cpu?: boolean; kpis?: Partial<Config['kpis']>; director?: boolean } = {}) {
    const sim = createSimulatorSource();
    const answered = { cpuAllocRatio: cpu, gpuAllocRatio: gpu, clusterPowerW: true };
    const source: DataSource = {
      ...sim,
      queryRange: async (q) => {
        const series = await sim.queryRange(q);
        return q.host === undefined && !answered[q.metric as keyof typeof answered]
          ? { ...series, points: [] }
          : series;
      },
    };
    const config = { ...DEFAULT_CONFIG, kpis: { ...DEFAULT_CONFIG.kpis, ...kpis } };
    const page = (
      <ConfigContext value={{ config, warning: null }}>
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
            <MemoryRouter>
              <Slurm />
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      </ConfigContext>
    );
    render(director ? <DirectorProvider director={sim.director}>{page}</DirectorProvider> : page);
    await act(async () => {});
  }
  const labels = () => [
    ...new Set(
      screen
        .getAllByText(/^(In production|Out of production|CPUs allocated|GPUs allocated|Jobs)$/)
        .map((el) => el.textContent)
    ),
  ];

  it('counts the running and the pending jobs, and no requeue: Slurm gives no such reason', () => {
    renderSlurm({}, undefined, (s) => ({
      ...s,
      jobs: { running: s.jobs.running.slice(0, 5), pending: s.jobs.pending.slice(0, 3) },
    }));
    expect(screen.getByText('5 running')).toBeInTheDocument();
    expect(screen.getByText('3 pending')).toBeInTheDocument();
  });

  it('puts GPUs allocated after CPUs allocated', async () => {
    await renderKpis();
    expect(labels()).toEqual([
      'In production',
      'Out of production',
      'CPUs allocated',
      'GPUs allocated',
      'Jobs',
    ]);
    expect(screen.getByText('of the Slurm GPUs')).toBeInTheDocument();
  });

  it('hides GPUs allocated when the series is empty, and keeps four tiles', async () => {
    await renderKpis({ gpu: false });
    expect(screen.queryByText('GPUs allocated')).toBeNull();
    expect(labels()).toEqual(['In production', 'Out of production', 'CPUs allocated', 'Jobs']);
  });

  it('shows a dash, not 0.0 %, when the CPU series is empty', async () => {
    await renderKpis({ cpu: false });
    const label = screen.getByText('CPUs allocated');
    const card = label.closest('[class*="rounded"]') as HTMLElement;
    expect(within(card).getByText('—')).toBeInTheDocument();
    expect(card).toHaveTextContent('No sample now');
    expect(screen.queryByText('0.0 %')).toBeNull();
  });

  it('badges both tiles whose expression is not the default', async () => {
    await renderKpis({ kpis: { cpuAllocated: 'sum(a)', gpuAllocated: 'sum(b)' } });
    expect(screen.getAllByText('Simulated')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /would run: sum\(b\)/ })).toBeInTheDocument();
  });

  it('says nothing of a chart in the tooltips: these tiles draw none', async () => {
    await renderKpis();
    for (const label of ['CPUs allocated', 'GPUs allocated']) {
      const trailing = screen.getByText(label).parentElement!.nextElementSibling as HTMLElement;
      expect(within(trailing).getByRole('button')).toHaveAccessibleName(
        /^Prometheus expression: sum\(slurm_\w+\) \/ sum\(slurm_\w+\)$/
      );
    }
  });

  it('shows the default expressions in the tooltips, with no badge', async () => {
    await renderKpis();
    expect(screen.queryByText('Simulated')).toBeNull();
    expect(
      screen.getByRole('button', { name: /sum\(slurm_cpus_alloc\) \/ sum\(slurm_cpus_total\)/ })
    ).toBeInTheDocument();
  });

  it("a tile's help and Simulated badge sit right after its label", async () => {
    await renderKpis({ kpis: { cpuAllocated: 'sum(a)', gpuAllocated: 'sum(b)' } });
    for (const label of ['CPUs allocated', 'GPUs allocated']) {
      const trailing = screen.getByText(label).parentElement!.nextElementSibling as HTMLElement;
      expect(within(trailing).getByText('Simulated')).toBeVisible();
      expect(within(trailing).getByRole('button', { name: /would run/ })).toBeInTheDocument();
    }
  });

  it('shows no badge without a Director', async () => {
    await renderKpis({ director: false, kpis: { cpuAllocated: 'sum(a)' } });
    expect(screen.queryByText('Simulated')).toBeNull();
  });
});
