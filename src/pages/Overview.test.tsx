import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { ConfigContext, DEFAULT_CONFIG, LIVE_DEFAULTS, type Config, type KpiKey } from '../config';
import type { Series, Snapshot } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { fromPromRange } from '../data/normalize';
import type { PromQueryRangeResponse } from '../data/wire';
import { createSimulatorSource } from '../sim';
import { advance, createWorld, freezeOperation } from '../sim/world';
import { Overview } from './Overview';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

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
}: {
  url?: string;
  source?: Simulator;
  director?: boolean;
  kpis?: Partial<Record<KpiKey, string>>;
  links?: Config['links'];
  logs?: Config['logs'];
} = {}) {
  const config = { ...DEFAULT_CONFIG, links, logs, kpis: { ...DEFAULT_CONFIG.kpis, ...kpis } };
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

// The tile of a label: a cell of their grid.
const tile = (label: string) =>
  screen.getByText(label).closest<HTMLElement>('[style*="--kpi-grid-cols-"] > *')!;

// A tile once Prometheus has answered its headline.
const findAnswered = (label: string) =>
  waitFor(() => {
    expect(tile(label)).toHaveTextContent(/\d+\.\d %/);
    return tile(label);
  });

// The Cluster power chart once its curve is there.
const findPower = (phrase = 'last 30 minutes') =>
  // Without a point, the chart is a group that says so.
  screen.findByRole('application', { name: `Cluster power over the ${phrase}, in kilowatts` });
const powerCard = () =>
  screen.getByRole('heading', { name: 'Cluster power' }).closest<HTMLElement>('.h-full')!;

const TILES = [
  'Issues, nobody on it',
  'Compute nodes in production',
  'Infrastructure nodes OK',
  'Jobs',
  'CPU allocated',
  'GPU allocated',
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

// The simulator, with the events taken away.
function withoutEvents(): DataSource {
  return reshaped(createSimulatorSource(), (s) => ({ ...s, events: [] }));
}

describe('Overview', () => {
  it('says why the activity is empty', () => {
    renderOverview('operator', withoutEvents());
    expect(screen.getByText('No event yet')).toBeInTheDocument();
    expect(
      screen.getByText('The packs and the audit trail write their events here.')
    ).toBeInTheDocument();
  });

  it('draws the six source tiles', () => {
    renderOverview();
    const tiles = within(screen.getByRole('list', { name: 'Data sources' })).getAllByRole(
      'listitem'
    );
    expect(tiles).toHaveLength(6);
    expect(screen.queryByText('Stale')).not.toBeInTheDocument();
  });

  it('marks a source whose data stopped coming in', () => {
    renderOverview('operator', withStaleOperation());
    const operation = within(screen.getByRole('list', { name: 'Data sources' }))
      .getByText('Operation')
      .closest('li');
    expect(within(operation as HTMLElement).getByText(/^Stale/)).toBeInTheDocument();
  });

  it('counts no host OK on the word of a stale Operation, and says how many it does not know', () => {
    renderOverview();
    expect(tile('Infrastructure nodes OK')).toHaveTextContent('39 / 40');
    expect(screen.getByRole('link', { name: /^3 nodes with no fresh data/ })).toBeInTheDocument();
    cleanup();
    renderOverview('operator', withStaleOperation());
    expect(tile('Infrastructure nodes OK')).toHaveTextContent('0 / 40');
    expect(tile('Infrastructure nodes OK')).toHaveTextContent(
      'io07 in error (fn_storage). 39 with no fresh data'
    );
    expect(
      screen.getByRole('link', { name: /^4\d\d nodes with no fresh data$/ })
    ).toBeInTheDocument();
    // Slurm has fresh data of its nodes.
    expect(tile('Compute nodes in production')).toHaveTextContent(/4\d\d \/ 448/);
  });

  it('says no data, not stale, when Operation never answered', () => {
    renderOverview('operator', withoutOperation());
    const operation = within(screen.getByRole('list', { name: 'Data sources' }))
      .getByText('Operation')
      .closest('li')!;
    const said = within(operation).getByText('No data yet');
    // Neutral: the amber is for a source that answered and went quiet.
    expect(said.closest('[class*="amber"]')).toBeNull();
    expect(document.body).not.toHaveTextContent(/stale/i);
    // The packs that answered still say which hosts are OK.
    expect(tile('Infrastructure nodes OK')).toHaveTextContent('39 / 40');
    expect(tile('Infrastructure nodes OK').querySelector('[class*="amber"]')).toBeNull();
  });

  it('shows a viewer no Activity and no Recent actions, and no padlock', () => {
    renderOverview('operator');
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Recent actions' })).toBeInTheDocument();
    cleanup();
    renderOverview('viewer');
    expect(screen.queryByRole('heading', { name: 'Activity' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Recent actions' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Recent actions' })).toBeNull();
    expect(screen.queryByText(/need the operator level/)).toBeNull();
    expect(screen.getByRole('list', { name: 'Data sources' })).toBeInTheDocument();
  });

  it('shows an operator Activity and Recent actions on a source with no action', () => {
    renderOverview('operator', { ...createSimulatorSource(), can: CAN_NOTHING });
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Recent actions' })).toBeInTheDocument();
  });

  it('has the visit, the tiles, the list and the map first, then the power, Activity and the sources', () => {
    renderOverview();
    const parts = [
      screen.getByRole('region', { name: 'Since your visit' }),
      ...TILES.map((label) => screen.getByText(label)),
      needs(),
      screen.getByRole('region', { name: 'Cluster map' }),
      screen.getByRole('heading', { name: 'Cluster power' }),
      screen.getByRole('heading', { name: 'Activity' }),
      screen.getByRole('list', { name: 'Data sources' }),
      screen.getByRole('table', { name: 'Recent actions' }),
    ];
    const inPage = [...parts].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );
    expect(inPage).toEqual(parts);
  });

  it('gives a viewer the visit, the six tiles and the way to Operations too', () => {
    renderOverview('viewer');
    expect(screen.getByRole('region', { name: 'Since your visit' })).toBeInTheDocument();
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

  it('brings Activity back at once when the role goes back to operator', () => {
    const switchRole = renderSwitchable('viewer');
    expect(screen.queryByRole('heading', { name: 'Activity' })).toBeNull();
    act(() => switchRole('operator'));
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recent actions' })).toBeInTheDocument();
  });

  it('takes Activity and Recent actions away at once when the role goes to viewer', () => {
    const switchRole = renderSwitchable('operator');
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recent actions' })).toBeInTheDocument();
    act(() => switchRole('viewer'));
    expect(screen.queryByRole('heading', { name: 'Activity' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Recent actions' })).toBeNull();
    expect(screen.queryByText(/need the operator level/)).toBeNull();
  });

  it('links the tiles of the tools to them, and only those', () => {
    renderTiles();
    const tile = (name: string) =>
      within(screen.getByRole('list', { name: 'Data sources' }))
        .getAllByRole('listitem')
        .find((li) => li.textContent?.startsWith(name))!;
    fireEvent.click(within(tile('Alertmanager')).getByRole('button', { name: 'Alertmanager' }));
    expect(toast).toHaveBeenLastCalledWith('Alertmanager', {
      description: 'Would open http://mg1:9093/#/alerts',
    });
    fireEvent.click(within(tile('Prometheus')).getByRole('button', { name: 'Prometheus' }));
    expect(toast).toHaveBeenLastCalledWith('Prometheus', {
      description: 'Would open http://mg1:9090',
    });
    fireEvent.click(within(tile('Loki')).getByRole('button', { name: 'Open in Loki' }));
    const { description } = vi.mocked(toast).mock.lastCall![1]!;
    expect(description).toContain('http://mg1:3000/explore?');
    const panes = new URL(String(description).replace('Would open ', '')).searchParams.get('panes');
    // What the tile counts.
    expect(panes).toContain('bluebanquise-.*-api');
    expect(panes).toContain('"from":"now-24h"');
  });

  it('leaves out of the tiles a tool whose link is not set', () => {
    renderTiles({ links: { ...LIVE_DEFAULTS.links, prometheus: 'https://p.example' } });
    const tiles = within(screen.getByRole('list', { name: 'Data sources' }));
    expect(tiles.getAllByRole('listitem')).toHaveLength(6);
    expect(tiles.getByRole('button', { name: 'Prometheus' })).toBeInTheDocument();
    expect(tiles.queryByRole('button', { name: 'Alertmanager' })).toBeNull();
    expect(tiles.queryByRole('button', { name: 'Open in Loki' })).toBeNull();
  });

  it('leaves Loki out of the links on a site that does not name it in Grafana', () => {
    renderTiles({ logs: LIVE_DEFAULTS.logs });
    const tiles = within(screen.getByRole('list', { name: 'Data sources' }));
    expect(tiles.queryByRole('button', { name: 'Open in Loki' })).toBeNull();
    expect(tiles.getByRole('button', { name: 'Prometheus' })).toBeInTheDocument();
  });

  it('gives a viewer no link to Loki: the logs are operator-level, the other tools stay', () => {
    renderOverview('viewer');
    const tiles = screen.getByRole('list', { name: 'Data sources' });
    expect(within(tiles).queryByRole('button', { name: 'Open in Loki' })).toBeNull();
    expect(within(tiles).getByRole('button', { name: 'Alertmanager' })).toBeInTheDocument();
    expect(within(tiles).getByRole('button', { name: 'Prometheus' })).toBeInTheDocument();
  });

  it('ends every pack tile on a page of the UI', () => {
    renderOverview();
    const tile = (name: string) =>
      within(screen.getByRole('list', { name: 'Data sources' }))
        .getAllByRole('listitem')
        .find((li) => li.textContent?.startsWith(name))!;
    const leads = (name: string, button: string, to: string) => {
      fireEvent.click(within(tile(name)).getByRole('button', { name: button }));
      expect(screen.getByText(`Landed on ${to}`)).toBeInTheDocument();
      cleanup();
      renderOverview();
    };
    leads('Supervision', 'Hosts', '/hosts?state=error,unknown,maintenance');
    leads('Operation', 'Hosts', '/hosts');
    leads('Slurm', 'Slurm', '/slurm');
  });

  it('gives a viewer no Slurm button in the Slurm tile', () => {
    renderOverview('viewer');
    const slurm = within(screen.getByRole('list', { name: 'Data sources' }))
      .getAllByRole('listitem')
      .find((li) => li.textContent?.startsWith('Slurm'))!;
    expect(within(slurm).queryByRole('button', { name: 'Slurm' })).toBeNull();
  });

  it('keeps the whole source text as the title of its two lines', () => {
    renderOverview();
    const tiles = within(screen.getByRole('list', { name: 'Data sources' })).getAllByRole(
      'listitem'
    );
    for (const li of tiles) {
      const text = li.querySelector('p[title]');
      expect(text).not.toBeNull();
      expect(text?.getAttribute('title')).toBe(text?.textContent);
    }
  });

  it('draws the power over the range, and says it in words; the tiles have no curve', async () => {
    renderTiles({ url: '/?range=6h' });
    expect(await findPower('last 6 hours')).toBeInTheDocument();
    for (const label of ['CPU allocated', 'GPU allocated']) {
      expect(within(await findAnswered(label)).queryByRole('img')).toBeNull();
    }
  });

  it('freezes the number of the Cluster power where its curve ends, and leaves the tiles live', async () => {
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
      const frozen = powerCard().textContent;
      expect(frozen).toMatch(/\d+\.\d kW/);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(new Set(endsOf('clusterPowerW'))).toEqual(new Set([end]));
      expect(powerCard()).toHaveTextContent(frozen);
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
    await waitFor(() => expect(powerCard()).toHaveTextContent(/\d+\.\d kW/));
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
    expect(screen.getByText('GPU allocated')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('GPU allocated')).toBeNull());
    expect(await findAnswered('CPU allocated')).toBeInTheDocument();
  });

  it('shows a tile as loading while its first answer is pending', () => {
    renderTiles({ source: withRangeAnswer('gpuAllocRatio', () => new Promise<Series>(() => {})) });
    expect(screen.getByText('GPU allocated').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('keeps the GPU tile while the answer to a new range loads', async () => {
    // The range queries wait for the gate; the headline, over 30 s, answers at once.
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const real = createSimulatorSource();
    const source = withRangeAnswer('gpuAllocRatio', async (q) => {
      if (q.end - q.start !== 30_000) await gate;
      return real.queryRange(q);
    });
    renderTiles({ source });
    const value = (await findAnswered('GPU allocated')).textContent;
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    await findPower('last 6 hours');
    expect(tile('GPU allocated')).toHaveTextContent(value);
    await act(async () => open());
    expect(tile('GPU allocated')).toHaveTextContent(value);
  });

  it('does not bring a GPU tile back while a new range loads on a cluster with no GPU', async () => {
    let asked = 0;
    const source = withRangeAnswer('gpuAllocRatio', (q) => {
      if (q.end - q.start !== 6 * 3_600_000) return empty();
      asked += 1;
      return new Promise<Series>(() => {});
    });
    renderTiles({ source });
    await waitFor(() => expect(screen.queryByText('GPU allocated')).toBeNull());
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    await findPower('last 6 hours');
    expect(asked).toBe(1);
    expect(screen.queryByText('GPU allocated')).toBeNull();
  });

  it('shows the GPU tile while its first answer is pending', () => {
    renderTiles({ source: withRangeAnswer('gpuAllocRatio', () => new Promise<Series>(() => {})) });
    expect(screen.getByText('GPU allocated')).toBeInTheDocument();
  });

  it('keeps the GPU tile when its query fails, and says so', async () => {
    renderTiles({
      source: withRangeAnswer('gpuAllocRatio', () =>
        Promise.reject(new Error('Prometheus said no'))
      ),
    });
    await waitFor(() => expect(screen.getByText('The query failed')).toBeInTheDocument());
    expect(screen.getByText('GPU allocated')).toBeInTheDocument();
    expect(screen.getByText('No data')).toBeInTheDocument();
  });

  it('asks for the headline of the GPU tile once', async () => {
    const real = createSimulatorSource();
    const asked = vi.fn(real.queryRange);
    renderTiles({ source: { ...real, queryRange: asked } });
    await findAnswered('GPU allocated');
    const headlines = asked.mock.calls.filter(
      ([q]) => q.metric === 'gpuAllocRatio' && q.end - q.start === 30_000
    );
    expect(headlines).toHaveLength(1);
  });

  it.each([
    ['headline', true, /^CPU allocated.*No dataThe query failedPrometheus said no$/],
    // The tile draws no curve: the range says nothing that it shows.
    ['range', false, /^CPU allocated.*\d+\.\d %of the Slurm CPUs$/],
  ])('says what is left of a tile whose %s query fails', async (_, headline, text) => {
    const real = createSimulatorSource();
    const failed = vi.fn(() => Promise.reject(new Error('Prometheus said no')));
    const source = withRangeAnswer('cpuAllocRatio', (q) =>
      (q.end - q.start === 30_000) === headline ? failed() : real.queryRange(q)
    );
    renderTiles({ source });
    await waitFor(() => expect(tile('CPU allocated')).toHaveTextContent(text));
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
      const cpu = () => within(tile('CPU allocated'));
      const value = cpu().getByText(/^[\d.]+ %$/).textContent!;
      broken = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(cpu().getByText('Could not refresh: Prometheus does not answer.')).toBeInTheDocument();
      expect(cpu().getByText(value)).toBeInTheDocument();
      // The jobs are not Prometheus': what is said of them stays.
      expect(tile('Jobs')).toHaveTextContent(/^Jobs\d+ running\d+ pending$/);
      expect(within(tile('GPU allocated')).queryByText(/Could not refresh/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('badges a tile whose expression is not the default, with the expression in its tooltip', async () => {
    const expr = 'sum(gpu_alloc) / sum(gpu_total)';
    renderTiles({ kpis: { gpuAllocated: expr } });
    const gpu = within(await findAnswered('GPU allocated'));
    expect(gpu.getByText('Simulated')).toBeInTheDocument();
    expect(
      gpu.getByRole('button', { name: new RegExp(`would run: ${expr.replace(/[()/]/g, '\\$&')}`) })
    ).toBeInTheDocument();
    // The others are on their defaults.
    expect(within(await findAnswered('CPU allocated')).queryByText('Simulated')).toBeNull();
    expect(screen.getAllByText('Simulated')).toHaveLength(1);
  });

  it('shows the default expression in the help tooltip, with no badge', async () => {
    renderTiles();
    const gpu = within(await findAnswered('GPU allocated'));
    expect(screen.queryByText('Simulated')).toBeNull();
    expect(
      gpu.getByRole('button', { name: /sum\(slurm_gpus_alloc\) \/ sum\(slurm_gpus_total\)/ })
    ).toBeInTheDocument();
  });

  it('shows no badge without a Director: the data would be real', async () => {
    renderTiles({ director: false, kpis: { gpuAllocated: 'x' } });
    await screen.findByText('GPU allocated');
    expect(screen.queryByText('Simulated')).toBeNull();
  });

  it('badges the Cluster power chart when the power expression changed, not its number', async () => {
    renderTiles({ kpis: { clusterPower: 'sum(my_power)' } });
    // The heading and the badge sit side by side in the title of the chart.
    const title = screen.getByRole('heading', { name: 'Cluster power', level: 2 }).parentElement!;
    expect(within(title).getByText('Simulated')).toBeInTheDocument();
    expect(
      within(title).getByRole('button', { name: /would run: sum\(my_power\)/ })
    ).toBeInTheDocument();
    const number = await within(powerCard()).findByText(/^\d+\.\d/);
    expect(number.textContent).toMatch(/^\d+\.\d kW$/);
  });

  it('gives each tile one help, its expression, and the chart the generated history too', async () => {
    renderTiles({ url: '/?range=6h' });
    await findPower('last 6 hours');
    for (const label of ['CPU allocated', 'GPU allocated']) {
      const help = within(await findAnswered(label)).getAllByRole('button');
      expect(help).toHaveLength(1);
      // Its number is of now: no history to speak of.
      expect(help[0]).toHaveAccessibleName(/^Prometheus expression: sum\([^.]*\) \/ sum\([^.]*\)$/);
    }
    const help = within(powerCard()).getAllByRole('button');
    expect(help).toHaveLength(1);
    expect(help[0]).toHaveAccessibleName(
      /^Prometheus expression: sum\(.*\)\. Before \d\d:\d\d: generated history \(demo\)$/
    );
  });

  it("a tile's help and Simulated badge sit right after its label", async () => {
    renderTiles({ kpis: { gpuAllocated: 'sum(gpu_alloc)' } });
    for (const label of ['CPU allocated', 'GPU allocated']) {
      const title = within(await findAnswered(label)).getByText(label);
      const trailing = title.parentElement!.nextElementSibling as HTMLElement;
      expect(
        within(trailing).getByRole('button', { name: /Prometheus expression|would run/ })
      ).toBeInTheDocument();
      if (label === 'GPU allocated') expect(within(trailing).getByText('Simulated')).toBeVisible();
    }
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

  it('links the host of an Activity row to its page, for an operator', () => {
    renderOverview();
    const feed = screen.getByRole('list', { name: 'Activity' });
    const links = within(feed)
      .getAllByRole('link')
      .map((l) => l.getAttribute('href'));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect(href).toMatch(/^\/hosts\/[a-z0-9]+$/);
  });

  it('puts Activity in a scroll region', () => {
    renderOverview();
    const panel = screen.getByRole('region', { name: 'Activity, scrollable' });
    expect(panel).toContainElement(screen.getByRole('list', { name: 'Activity' }));
  });

  it('lists the activity, grouped, at most 30 rows', () => {
    renderOverview();
    const rows = within(screen.getByRole('list', { name: 'Activity' })).getAllByRole('listitem');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(30);
  });

  it('draws the cluster power chart and the recent actions', () => {
    renderOverview();
    expect(screen.getByRole('heading', { name: 'Cluster power' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recent actions' })).toBeInTheDocument();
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
