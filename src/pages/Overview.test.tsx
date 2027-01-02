import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import { RoleContext, roleValue, type Role } from '../app/role';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../app/keptChoice';
import { TimeRangeContext } from '../app/timeRangeContext';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { newsCounter } from '../components/news/fixtures/news';
import { ConfigContext, DEFAULT_CONFIG, type Config, type KpiKey } from '../config';
import type { ReadFailure, Series, Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { fromPromRange } from '../data/normalize';
import type { PromQueryRangeResponse } from '../data/wire';
import { createSimulatorSource } from '../sim';
import { advance, createWorld, DEFAULT_SEED, freezeOperation } from '../sim/world';
import type { ClusterSize } from '../sim/site';
import { setWindowWidth } from '../test-window';
import { Overview } from './Overview';
import { serviceRow, servicesWord } from './overview/fixtures/services';
import { said, tile, tiles } from './overview/fixtures/tiles';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

// Stands in for every page the Overview leads to: shows where the router landed.
function Landed() {
  const { pathname, search } = useLocation();
  return <p>{`Landed on ${pathname}${search}`}</p>;
}

function renderOverview(role: Role = 'operator', source: DataSource = createSimulatorSource()) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/hosts/:name" element={<p>Host page</p>} />
            <Route path="*" element={<Landed />} />
          </Routes>
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

type Simulator = ReturnType<typeof createSimulatorSource>;

// The Overview on the simulator, with a URL, a Director or not, and expressions of the tiles.
function renderTiles({
  url = '/',
  source = createSimulatorSource(),
  director = true,
  kpis = {},
  links = DEFAULT_CONFIG.links,
  logs = DEFAULT_CONFIG.logs,
  overview = {},
}: {
  url?: string;
  source?: Simulator;
  director?: boolean;
  kpis?: Partial<Record<KpiKey, string>>;
  links?: Config['links'];
  logs?: Config['logs'];
  overview?: Partial<Config['overview']>;
} = {}) {
  const config = {
    ...{ ...DEFAULT_CONFIG, links, logs },
    kpis: { ...DEFAULT_CONFIG.kpis, ...kpis },
    overview: { ...DEFAULT_CONFIG.overview, ...overview },
  };
  const page = (
    <ConfigContext value={{ config, warning: null }}>
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <MemoryRouter initialEntries={[url]}>
            <Overview />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    </ConfigContext>
  );
  return render(
    director ? <DirectorProvider director={source.director}>{page}</DirectorProvider> : page
  );
}

// The simulator, with `answer` for the questions of one metric: the rest is asked of the world.
// The Director stays the one of that world.
function withRangeAnswer(
  metric: string,
  answer: (q: Parameters<DataSource['queryRange']>[0]) => Promise<Series>
): Simulator {
  const source = createSimulatorSource();
  return {
    ...source,
    queryRange: (q) => (q.metric === metric ? answer(q) : source.queryRange(q)),
  };
}

const empty = (): Promise<Series> => Promise.resolve({ name: '', points: [] });

const ALLOCATED = 'CPU and GPU allocated';
const GIVEN = 'given to jobs by Slurm';
const BOTH_SAID = new RegExp(`^${ALLOCATED}\\d+ %CPU\\d+ %GPU${GIVEN}$`);

// The tile of the CPUs and the GPUs once Prometheus has answered both.
const findAllocated = () => waitFor(() => expect(said(ALLOCATED)).toMatch(BOTH_SAID));

// The chart of the power once its curve is there.
const findPower = (phrase = 'last 30 minutes') =>
  // Without a point, the chart is a group that says so.
  screen.findByRole('application', { name: `Power, ${phrase}, in kilowatts` });
const loadCard = () => screen.getByRole('region', { name: 'Load and power' });

const TILES = [
  'Issues, nobody on it',
  'Firing alerts',
  'Infrastructure OK',
  'Compute in production',
  'Jobs running',
  ALLOCATED,
];

const needs = () => screen.getByRole('table', { name: 'What needs someone' });

// Renders once and returns the function that changes the role without remounting.
function renderSwitchable(initial: Role) {
  let switchRole: (role: Role) => void = () => {};
  function Harness() {
    const [role, set] = useState<Role>(initial);
    useEffect(() => {
      switchRole = set;
    }, [set]);
    return (
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </RoleContext>
    );
  }
  render(
    <DataSourceProvider source={createSimulatorSource()}>
      <Harness />
    </DataSourceProvider>
  );
  return (role: Role) => switchRole(role);
}

// The simulator, whose Operation has read nothing for 10 minutes: its states are old.
function withStaleOperation(): DataSource {
  const now = Date.now();
  const world = createWorld(now - 10 * 60_000);
  freezeOperation(world, true);
  advance(world, now);
  return createSimulatorSource(world);
}

// A snapshot stub must give the same object while the world has not moved.
function reshaped(source: DataSource, shape: (s: Snapshot) => Snapshot): DataSource {
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) last = { from, to: shape(from) };
      return last.to;
    },
  };
}

// The simulator, whose Operation has never answered: it has no state of any host.
function withoutOperation(): DataSource {
  return reshaped(createSimulatorSource(), (s) => ({
    ...s,
    hosts: s.hosts.map(({ packs: { operation: _, ...packs }, ...h }) => ({
      ...h,
      packs,
      power: 'unknown' as const,
    })),
    sources: { ...s.sources, operation: { ...s.sources.operation, asOf: 0, text: '' } },
    reads: { ...s.reads, operationSummary: { asOf: null, failure: null } },
  }));
}

// The simulator, with the events and the jobs taken away.
function withoutEvents(): DataSource {
  return reshaped(createSimulatorSource(), (s) => ({ ...s, events: [], actions: [] }));
}
const displayButton = () => screen.getByRole('button', { name: 'Display' });
/** "Add" alone on a phone. */
const addButton = () => screen.getByRole('button', { name: /^Add( widget)?$/ });
function pickRange(label: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Time range: / }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: label }));
}
const happenedTitle = () => screen.queryByRole('heading', { name: 'What happened' });

describe('Overview', () => {
  it('says that nothing happened', () => {
    renderOverview('operator', withoutEvents());
    expect(screen.getByText('Nothing happened in 24 hours')).toBeInTheDocument();
  });

  it('says in one word that the six services answer, and in a banner which has old data', () => {
    renderOverview();
    expect(servicesWord()).toHaveTextContent('6 services OK');
    expect(screen.queryByText('Operation gives old data')).toBeNull();
    cleanup();
    renderOverview('operator', withStaleOperation());
    expect(servicesWord()).toHaveTextContent('5 of 6 services OK');
    expect(screen.getByRole('alert')).toHaveTextContent('Operation gives old data');
  });

  it('counts no host OK on the word of a stale Operation, and says how many it does not know', () => {
    renderOverview();
    expect(tile('Infrastructure OK')).toHaveTextContent('39 / 40');
    expect(screen.getByRole('link', { name: /^3 nodes in an unknown state/ })).toBeInTheDocument();
    cleanup();
    renderOverview('operator', withStaleOperation());
    expect(tile('Infrastructure OK')).toHaveTextContent('0 / 40');
    expect(tile('Infrastructure OK')).toHaveTextContent(
      'io07 in error (fn_storage). 39 in an unknown state'
    );
    expect(
      screen.getByRole('link', { name: /^4\d\d nodes in an unknown state$/ })
    ).toBeInTheDocument();
    // Slurm has fresh data of its nodes.
    expect(tile('Compute in production')).toHaveTextContent(/4\d\d \/ 448/);
  });

  it('says no data, not stale, when Operation never answered', () => {
    renderOverview('operator', withoutOperation());
    expect(serviceRow('Operation')).toHaveTextContent('no data yet');
    // Neutral: the amber is for a source that answered and went quiet.
    expect(serviceRow('Operation').querySelector('[class*="amber"]')).toBeNull();
    expect(document.body).not.toHaveTextContent(/stale/i);
    // The packs that answered still say which hosts are OK.
    expect(tile('Infrastructure OK')).toHaveTextContent('39 / 40');
    expect(tile('Infrastructure OK').querySelector('[class*="amber"]')).toBeNull();
  });

  it('shows a viewer nothing of what happened, and no padlock', () => {
    renderOverview('operator');
    expect(happenedTitle()).toBeInTheDocument();
    cleanup();
    renderOverview('viewer');
    expect(happenedTitle()).toBeNull();
    expect(screen.queryByText(/need the operator level/)).toBeNull();
    expect(servicesWord()).toHaveTextContent('5 services OK');
  });

  it('shows an operator what happened on a source with no action', () => {
    renderOverview('operator', { ...createSimulatorSource(), can: CAN_NOTHING });
    expect(happenedTitle()).toBeInTheDocument();
  });

  it('has the news, the services, the tiles, the list and the map first, then the charts and what happened', () => {
    renderOverview();
    const parts = [
      screen.getByRole('heading', { level: 1 }),
      newsCounter(),
      servicesWord(),
      addButton(),
      displayButton(),
      ...TILES.map((label) => screen.getByText(label)),
      needs(),
      screen.getByRole('region', { name: 'Cluster map' }),
      screen.getByRole('region', { name: 'Load and power' }),
      happenedTitle()!,
    ];
    const inPage = [...parts].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );
    expect(inPage).toEqual(parts);
  });

  const regions = () =>
    [...document.querySelectorAll('section')].map(
      (el) => document.getElementById(el.getAttribute('aria-labelledby')!)!.textContent
    );

  it.each([
    [{}, ['What needs someone', 'Cluster map', 'Load and power', 'What happened']],
    [{ map: false }, ['What needs someone', 'Load and power', 'What happened']],
    [
      { widgets: [['happened'], ['load']] as const },
      ['What needs someone', 'Cluster map', 'What happened', 'Load and power'],
    ],
    [{ widgets: [['load']] as const }, ['What needs someone', 'Cluster map', 'Load and power']],
    [{ map: false, widgets: [] }, ['What needs someone']],
  ])('has the map and the lines that the site gives: %j', (overview, names) => {
    renderTiles({ overview });
    expect(regions()).toEqual(names);
  });

  it.each([2560, 1920, 1440])('gives the list the whole width without the map, at %i px', (px) => {
    setWindowWidth(px);
    renderTiles({ overview: { map: false } });
    expect(needs().closest('.grid')).toHaveClass('grid-cols-1');
    expect(within(needs()).getByRole('columnheader', { name: 'Last update' })).toBeVisible();
  });

  it('does as much for a reader who hides the map', () => {
    setWindowWidth(1920);
    keepChoice(OVERVIEW_CHOICE_KEYS.map, 'false', 'true');
    renderTiles();
    expect(regions()).not.toContain('Cluster map');
    expect(needs().closest('.grid')).toHaveClass('grid-cols-1');
    expect(within(needs()).getByRole('columnheader', { name: 'Last update' })).toBeVisible();
  });

  it('gives the focus back to the button, another one once the window is that of a phone', async () => {
    renderOverview();
    for (const button of [displayButton, addButton]) {
      act(() => setWindowWidth(2560));
      const before = button();
      before.focus();
      fireEvent.click(before);
      act(() => setWindowWidth(390));
      expect(button()).not.toBe(before);
      fireEvent.click(screen.getByRole('button', { name: 'Close drawer' }));
      await waitFor(() => expect(button()).toHaveFocus());
    }
  });

  it('has the two buttons beside the services on a phone, and the whole line for the title', () => {
    setWindowWidth(390);
    renderOverview();
    const title = screen.getByRole('heading', { level: 1 });
    const line = servicesWord().parentElement!;
    expect(line.firstElementChild).toBe(servicesWord());
    expect(line.lastElementChild).toContainElement(addButton());
    expect(line.lastElementChild).toContainElement(displayButton());
    // The count of the news comes and goes beside the title: the page does not move.
    expect(line.previousElementSibling).toContainElement(title);
    expect(line.previousElementSibling).toContainElement(newsCounter());
  });

  it('changes at once with what the button says, and is the same the next time', () => {
    const { unmount } = renderOverview();
    fireEvent.click(displayButton());
    const panel = () => screen.getByRole('dialog', { name: 'Display' });
    fireEvent.click(within(panel()).getByRole('switch', { name: 'CPU and GPU tile' }));
    fireEvent.click(within(panel()).getByRole('radio', { name: '5' }));
    const isChanged = () => {
      expect(tiles()).toHaveLength(5);
      expect(within(needs()).getAllByRole('row')).toHaveLength(1 + 5);
      expect(screen.getByRole('link', { name: /^5 more in Operations$/ })).toBeInTheDocument();
      // The card has both numbers still.
      expect(within(loadCard()).getByText('Allocated by Slurm')).toBeInTheDocument();
    };
    isChanged();
    unmount();
    renderOverview();
    isChanged();
  });

  it('gives a viewer the news, the six tiles and the way to Operations too', () => {
    renderOverview('viewer');
    expect(newsCounter()).toBeInTheDocument();
    for (const label of TILES) expect(tile(label)).toBeInTheDocument();
    expect(within(tile('Issues, nobody on it')).getByRole('link')).toHaveAttribute(
      'href',
      '/operations?stage=detected'
    );
    expect(screen.getByRole('link', { name: /^All \d+ in Operations$/ })).toHaveAttribute(
      'href',
      '/operations'
    );
    // Without its reason, which someone typed.
    expect(screen.getByRole('link', { name: /^Next plan: [^,]+, 32 nodes$/ })).toHaveAttribute(
      'href',
      '/operations?tab=planned'
    );
  });

  it('brings what happened back at once when the role goes back to operator', () => {
    const switchRole = renderSwitchable('viewer');
    expect(happenedTitle()).toBeNull();
    act(() => switchRole('operator'));
    expect(happenedTitle()).toBeInTheDocument();
  });

  it('takes what happened away at once when the role goes to viewer', () => {
    const switchRole = renderSwitchable('operator');
    expect(happenedTitle()).toBeInTheDocument();
    act(() => switchRole('viewer'));
    expect(happenedTitle()).toBeNull();
    expect(screen.queryByText(/need the operator level/)).toBeNull();
  });

  it('draws the power over the range, and says it in words; the tiles have no curve', async () => {
    renderTiles({ url: '/?range=6h' });
    expect(await findPower('last 6 hours')).toBeInTheDocument();
    await findAllocated();
    expect(within(tile(ALLOCATED)).queryByRole('img')).toBeNull();
  });

  it.each([
    ['load', '?range=6h'],
    ['power', '?range=6h'],
    // No card has the range: nothing of it in the address.
    ['queue', ''],
  ] as const)(
    'with the card %s, has the range picked on another page in its URL: "%s"',
    (id, search) => {
      const config = {
        ...DEFAULT_CONFIG,
        overview: { ...DEFAULT_CONFIG.overview, widgets: [[id]] },
      };
      const Search = () => <output data-testid="search">{useLocation().search}</output>;
      render(
        <ConfigContext value={{ config, warning: null }}>
          <DataSourceProvider source={createSimulatorSource()}>
            <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
              <TimeRangeContext value={{ pick: '6h', setPick: () => {} }}>
                <MemoryRouter>
                  <Overview />
                  <Search />
                </MemoryRouter>
              </TimeRangeContext>
            </RoleContext>
          </DataSourceProvider>
        </ConfigContext>
      );
      expect(screen.getByTestId('search').textContent).toBe(search);
    }
  );

  it('has the range and Pause on the card they change, and none at the top of the page', () => {
    renderOverview();
    const card = within(loadCard());
    const range = { name: 'Time range: Last 30 minutes' };
    expect(screen.getAllByRole('button', range)).toEqual([card.getByRole('button', range)]);
    expect(screen.getAllByRole('button', { name: 'Pause' })).toEqual([
      card.getByRole('button', { name: 'Pause' }),
    ]);
  });

  it('leaves the tiles live while the charts are paused', async () => {
    vi.useFakeTimers();
    try {
      const real = createSimulatorSource();
      const asked = vi.fn(real.queryRange);
      renderTiles({ source: { ...real, queryRange: asked } });
      await act(async () => {});
      const endsOf = (metric: string) =>
        asked.mock.calls.filter(([q]) => q.metric === metric).map(([q]) => q.end);
      const [end] = endsOf('clusterPowerW');
      asked.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      await act(async () => {});
      const frozen = loadCard().textContent;
      expect(frozen).toMatch(/\d+\.\d kW/);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(new Set(endsOf('clusterPowerW'))).toEqual(new Set([end]));
      expect(loadCard()).toHaveTextContent(frozen);
      expect(Math.max(...endsOf('cpuAllocRatio'))).toBeGreaterThan(end!);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks Prometheus for the cluster power twice per refresh: the curve and its number', async () => {
    const real = createSimulatorSource();
    const asked = vi.fn(real.queryRange);
    renderTiles({ source: { ...real, queryRange: asked } });
    await findPower();
    await waitFor(() => expect(loadCard()).toHaveTextContent(/\d+\.\d kW/));
    const power = asked.mock.calls.filter(([q]) => q.metric === 'clusterPowerW');
    expect(power.map(([q]) => q.end - q.start)).toEqual([30 * 60_000, 30_000]);
  });

  it('hides the GPU tile when the exporter answers NaN, as it does with slurm_gpus_total 0', async () => {
    // 0 / 0: Prometheus answers samples of "NaN", which normalize drops.
    const nan: PromQueryRangeResponse = {
      status: 'success',
      data: {
        resultType: 'matrix',
        result: [
          {
            metric: {},
            values: [
              [1_800_000_000, 'NaN'],
              [1_800_000_005, 'NaN'],
            ],
          },
        ],
      },
    };
    const source = withRangeAnswer('gpuAllocRatio', () =>
      Promise.resolve(fromPromRange(nan)[0] ?? { name: '', points: [] })
    );
    renderTiles({ source });
    expect(tile(ALLOCATED)).toBeInTheDocument();
    await waitFor(() =>
      expect(said('CPU allocated')).toMatch(new RegExp(`^CPU allocated\\d+ %${GIVEN}$`))
    );
  });

  it('shows a tile as loading while its first answer is pending', () => {
    renderTiles({ source: withRangeAnswer('gpuAllocRatio', () => new Promise<Series>(() => {})) });
    expect(screen.getByText(ALLOCATED).closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('keeps the number of the GPUs while the answer to a new range loads', async () => {
    // The range queries wait for the gate; the headline, over 30 s, answers at once.
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const real = createSimulatorSource();
    const source = withRangeAnswer('gpuAllocRatio', async (q) => {
      if (q.end - q.start !== 30_000) await gate;
      return real.queryRange(q);
    });
    renderTiles({ source });
    await findAllocated();
    const value = said(ALLOCATED);
    pickRange('Last 6 hours');
    await findPower('last 6 hours');
    expect(said(ALLOCATED)).toBe(value);
    await act(async () => open());
    expect(said(ALLOCATED)).toBe(value);
  });

  it('does not bring the GPUs back while a new range loads on a cluster with no GPU', async () => {
    let asked = 0;
    const source = withRangeAnswer('gpuAllocRatio', (q) => {
      if (q.end - q.start !== 6 * 3_600_000) return empty();
      asked += 1;
      return new Promise<Series>(() => {});
    });
    renderTiles({ source });
    await waitFor(() => expect(tile('CPU allocated')).toBeInTheDocument());
    pickRange('Last 6 hours');
    await findPower('last 6 hours');
    // Once for the tile and the line of the chart.
    expect(asked).toBe(1);
    expect(tile('CPU allocated')).toBeInTheDocument();
    expect(loadCard()).not.toHaveTextContent('GPU');
  });

  it('asks for the value of the GPUs once for the tile and the chart', async () => {
    const real = createSimulatorSource();
    const asked = vi.fn(real.queryRange);
    renderTiles({ source: { ...real, queryRange: asked } });
    await findAllocated();
    const headlines = asked.mock.calls.filter(
      ([q]) => q.metric === 'gpuAllocRatio' && q.end - q.start === 30_000
    );
    expect(headlines).toHaveLength(1);
  });

  it.each([
    [
      'headline',
      true,
      /No dataCPU\d+ %GPUgiven to jobs by SlurmThe query failedPrometheus said no$/,
    ],
    // The tile draws no curve: the range says nothing that it shows.
    ['range', false, BOTH_SAID],
  ])('says what is left of a tile whose %s query fails', async (_, headline, text) => {
    const real = createSimulatorSource();
    const failed = vi.fn(() => Promise.reject(new Error('Prometheus said no')));
    const source = withRangeAnswer('cpuAllocRatio', (q) =>
      (q.end - q.start === 30_000) === headline ? failed() : real.queryRange(q)
    );
    renderTiles({ source });
    await waitFor(() => expect(said(ALLOCATED)).toMatch(text));
    expect(failed).toHaveBeenCalled();
  });

  it('keeps the value of a tile whose refresh fails, and says why it is old', async () => {
    vi.useFakeTimers();
    try {
      const real = createSimulatorSource();
      let broken = false;
      const source = withRangeAnswer('cpuAllocRatio', (q) =>
        broken
          ? Promise.reject(new Error('Prometheus does not answer.'))
          : real.queryRange({ ...q, metric: 'cpuAllocRatio' })
      );
      renderTiles({ source });
      await act(async () => {});
      expect(said(ALLOCATED)).toMatch(BOTH_SAID);
      const [cpu] = /\d+ %CPU/.exec(said(ALLOCATED))!;
      broken = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      // The GPUs are still answered, so their number may move.
      expect(said(ALLOCATED)).toMatch(
        new RegExp(
          `^${ALLOCATED}${cpu}\\d+ %GPU${GIVEN}Could not refresh: Prometheus does not answer\\.$`
        )
      );
      // The jobs are not Prometheus': what is said of them stays.
      expect(said('Jobs running')).toMatch(/^Jobs running\d+ pending$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('badges the key of a line whose expression is not the default, with the expression in its tooltip', async () => {
    const expr = 'sum(gpu_alloc) / sum(gpu_total)';
    renderTiles({ kpis: { gpuAllocated: expr } });
    const gpu = within(await screen.findByText(/^GPU \d/).then((text) => text.parentElement!));
    expect(gpu.getByText('Simulated')).toBeInTheDocument();
    expect(
      gpu.getByRole('button', { name: new RegExp(`would run: ${expr.replace(/[()/]/g, '\\$&')}`) })
    ).toBeInTheDocument();
    // The others are on their defaults, and the tile has no help.
    expect(screen.getAllByText('Simulated')).toHaveLength(1);
  });

  it('shows the default expression in the help tooltip, with no badge', async () => {
    renderTiles();
    const gpu = within(await screen.findByText(/^GPU \d/).then((text) => text.parentElement!));
    expect(screen.queryByText('Simulated')).toBeNull();
    expect(
      gpu.getByRole('button', { name: /sum\(slurm_gpus_alloc\) \/ sum\(slurm_gpus_total\)/ })
    ).toBeInTheDocument();
  });

  it('shows no badge without a Director: the data would be real', async () => {
    renderTiles({ director: false, kpis: { gpuAllocated: 'x' } });
    await screen.findByText(/^GPU \d/);
    expect(screen.queryByText('Simulated')).toBeNull();
  });

  it('has the help of the expressions on the charts alone, with the generated history', async () => {
    renderTiles({ url: '/?range=6h' });
    await findPower('last 6 hours');
    for (const cell of tiles()) expect(within(cell).queryByRole('button')).toBeNull();
    // The CPUs, the GPUs and the power.
    expect(
      within(loadCard()).getAllByRole('button', {
        name: /^Prometheus expression: sum\(.*\)\. Before \d\d:\d\d: generated history \(demo\)$/,
      })
    ).toHaveLength(3);
  });

  it('draws the map with a layer switch', () => {
    renderOverview();
    expect(screen.getByRole('group', { name: /Cluster map, Federated layer/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Slurm' }));
    expect(screen.getByRole('group', { name: /Cluster map, Slurm layer/ })).toBeInTheDocument();
  });

  it('lists to a viewer what it lists to an operator', () => {
    const real = createSimulatorSource();
    const held = real.getSnapshot();
    const nodes = (role: Role) => {
      renderOverview(role, { ...real, getSnapshot: () => held });
      const rows = within(needs()).getAllByRole('row').slice(1);
      const cells = rows.map((row) => within(row).getAllByRole('cell')[1]!.textContent);
      cleanup();
      return cells;
    };
    const listed = nodes('operator');
    expect(listed.length).toBeGreaterThan(4);
    expect(nodes('viewer')).toEqual(listed);
  });

  it('names each link of the list by its nodes, so the rows tell apart', () => {
    renderOverview();
    const links = within(needs()).getAllByRole('link');
    expect(links.length).toBeGreaterThan(4);
    expect(new Set(links.map((link) => link.textContent)).size).toBe(links.length);
    // The visible text is the accessible name (WCAG 2.5.3).
    for (const link of links) expect(link).toHaveAccessibleName(link.textContent);
  });

  it('opens the issue of a row in Operations for a viewer too', () => {
    renderOverview('viewer');
    fireEvent.click(within(needs()).getAllByRole('row')[1]!);
    expect(screen.getByText(/^Landed on \/operations\?issue=[a-z0-9]+$/)).toBeInTheDocument();
  });

  it('links the hosts of what happened to their pages, for an operator', () => {
    renderOverview();
    const feed = screen.getByRole('list', { name: 'What happened' });
    const links = within(feed)
      .getAllByRole('link')
      .map((l) => l.getAttribute('href'));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toMatch(/^\/hosts(\/[a-z0-9]+|\?nodes=.+)$/);
  });

  it('puts what happened in a scroll region', () => {
    renderOverview();
    const panel = screen.getByRole('region', { name: 'What happened, scrollable' });
    expect(panel).toContainElement(screen.getByRole('list', { name: 'What happened' }));
  });

  it('lists what happened, grouped, at most 30 rows', () => {
    renderOverview();
    const list = screen.getByRole('list', { name: 'What happened' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(30);
  });

  it('draws the charts', () => {
    renderOverview();
    expect(loadCard()).toBeInTheDocument();
  });

  it('opens a host page when an operator clicks the map', () => {
    renderOverview('operator');
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
    expect(screen.getByText('Host page')).toBeInTheDocument();
  });

  it('only warns a viewer who clicks the map', () => {
    renderOverview('viewer');
    fireEvent.click(screen.getByRole('button', { name: /^c017,/ }));
    expect(toast.warning).toHaveBeenCalledWith('Operator level needed', expect.anything());
    expect(screen.queryByText('Host page')).not.toBeInTheDocument();
  });
});

describe('the cluster map, by the size of the cluster', () => {
  const LARGE_TIMEOUT = 30_000;
  beforeEach(() => localStorage.clear());

  const sized = (size: ClusterSize) =>
    createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, size));
  // Without the racks that the inventory would give.
  const withoutRacks = (source: DataSource) =>
    reshaped(source, (s) => ({
      ...s,
      inventory: s.inventory.map((h) => ({ ...h, rack: null })),
      hosts: s.hosts.map((h) => ({ ...h, rack: null })),
    }));
  // By its title: a search by role goes through the whole page, too long at 10,000 hosts.
  const map = (title = 'Cluster map') =>
    within(screen.getByText(title, { selector: 'h2' }).closest('section')!);
  const views = (title?: string) =>
    within(map(title).getByRole('radiogroup', { name: 'Map view' }))
      .getAllByRole('radio')
      .map((radio) => radio.textContent);
  const show = (view: string) => fireEvent.click(map().getByRole('radio', { name: view }));

  it('warns of a pack left out in the place of that line, and still says what a click opens', () => {
    const failure: ReadFailure = {
      kind: 'down',
      message: 'Slurm does not answer.',
      since: Date.now(),
      count: 2,
      refusedLogin: false,
    };
    renderOverview(
      'operator',
      reshaped(createSimulatorSource(), (s) => ({
        ...s,
        reads: { ...s.reads, slurmSummary: { ...s.reads.slurmSummary, failure } },
      }))
    );
    const line = () =>
      map()
        .getByText(/^Not on the map: /)
        .closest('p')!;
    const WARNING = 'Not on the map: Slurm (unavailable).';
    expect(line().textContent?.trim()).toBe(WARNING);
    expect(line().querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    for (const [view, click] of [
      ['Racks', 'A click on a tile opens its nodes'],
      ['Bars', 'A click on a whole rack opens its nodes'],
    ] as const) {
      show(view);
      expect(line()).toHaveTextContent(`${WARNING} ${click}`);
    }
  });

  it('keeps its marks and its line at 488 hosts, and says what each other view shows', () => {
    renderOverview();
    expect(views()).toEqual(['Marks', 'Racks', 'Bars']);
    expect(
      map().getByText('One mark per host, the most important state given by the packs')
    ).toBeInTheDocument();
    show('Racks');
    expect(map().getByText('One tile per rack. A click opens its nodes')).toBeInTheDocument();
    show('Bars');
    expect(
      map().getByText('One bar per group. A click on a whole rack opens its nodes')
    ).toBeInTheDocument();
  });

  it(
    'starts with slices of names on a large cluster with no rack',
    () => {
      renderOverview('operator', withoutRacks(sized('large')));
      expect(map().getByText('One tile per 32 names. A click opens its nodes')).toBeInTheDocument();
      show('Bars');
      expect(
        map().getByText(/A click on a whole slice of 32 names opens its nodes$/)
      ).toBeInTheDocument();
    },
    LARGE_TIMEOUT
  );

  it('is named after its hosts at 20, a tile each', () => {
    renderOverview('operator', sized('small'));
    expect(views('Hosts')).toEqual(['Hosts', 'Marks']);
    expect(
      map('Hosts').getByText('One tile per host, with why it is out or what it runs')
    ).toBeInTheDocument();
    expect(screen.queryByText('Cluster map')).toBeNull();
  });

  it('promises a viewer no reason and no job on the tiles of the hosts', () => {
    renderOverview('viewer', sized('small'));
    expect(map('Hosts').getByText('One tile per host')).toBeInTheDocument();
  });

  it('has no button for its view before the inventory has answered', () => {
    renderOverview(
      'operator',
      reshaped(createSimulatorSource(), (s) => ({
        ...s,
        inventory: [],
        hosts: [],
        reads: { ...s.reads, inventory: { asOf: null, failure: null } },
      }))
    );
    expect(map().queryByRole('radiogroup', { name: 'Map view' })).toBeNull();
  });

  it(
    'opens a rack of a large cluster, and gives the focus back to its tile',
    async () => {
      renderOverview('operator', sized('large'));
      expect(map().getByText('One tile per rack. A click opens its nodes')).toBeInTheDocument();
      // This one has islands.
      fireEvent.click(map().getByRole('radio', { name: 'Bars' }));
      expect(
        map().getByText('One bar per island. A click on a whole rack opens its nodes')
      ).toBeInTheDocument();
      fireEvent.click(map().getByRole('radio', { name: 'Racks' }));
      const tile = document.querySelector<HTMLElement>('[data-unit="r202"]')!;
      act(() => tile.focus());
      fireEvent.click(tile);
      const title = screen.getByText('Rack r202');
      fireEvent.keyDown(title, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByText('Rack r202')).toBeNull());
      await waitFor(() => expect(tile).toHaveFocus());
    },
    LARGE_TIMEOUT
  );
});
