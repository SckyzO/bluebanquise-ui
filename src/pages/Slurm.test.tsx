import { nodeGridStateClass, toast, type MarkStyle } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../app/preferencesContext';
import { RoleContext, roleValue } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { legendStates } from '../components/mapLayers';
import { DEFAULT_NODE_MAP_STYLE, lookOf, type NodeMapStyle } from '../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../config';
import type { Snapshot } from '../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import type { ClusterSize } from '../sim/site';
import { createWorld, DEFAULT_SEED } from '../sim/world';
import { setWindowWidth } from '../test-window';
import { Slurm } from './Slurm';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

beforeEach(() => localStorage.clear());
afterEach(() => vi.clearAllMocks());

function renderSlurm(
  slurm: Partial<Config['slurm']> = {},
  partitionsOf: (partitions: string[]) => string[] = (p) => p,
  shape: (snapshot: Snapshot) => Snapshot = (s) => s,
  user = 'jdoe',
  can: Can = CAN_ALL,
  sim = createSimulatorSource()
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
  const config = { ...DEFAULT_CONFIG, slurm: { ...DEFAULT_CONFIG.slurm, ...slurm } };
  const ui = (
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
