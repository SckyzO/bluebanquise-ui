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
import { KPI_METRIC } from '../data/kpiMetric';
import { DataSourceProvider, type DataSource } from '../data/source';
import { formatAxis } from '../app/time';
import { fromPromRange } from '../data/normalize';
import type { PromQueryRangeResponse } from '../data/wire';
import { createSimulatorSource } from '../sim';
import { Overview } from './Overview';
import { firingAlerts } from './overview/stats';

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

// The simulator, with the answers of the GPU tile later than the others, as on a loaded machine:
// its label is on screen, its sparkline and its history are not yet (#221).
function withLateGpuAnswers(): Simulator {
  const source = createSimulatorSource();
  return {
    ...source,
    queryRange: (q) =>
      q.metric === KPI_METRIC.gpuAllocated
        ? new Promise((resolve) => setTimeout(resolve, 300)).then(() => source.queryRange(q))
        : source.queryRange(q),
  };
}

// The tile of a sparkline card: the closest ancestor of its label that holds its sparkline.
function tile(label: string, spark = label): HTMLElement {
  for (const text of screen.getAllByText(label)) {
    for (let node = text.parentElement; node; node = node.parentElement) {
      if (within(node).queryAllByRole('img', { name: new RegExp(`^${spark}, `) }).length === 1)
        return node;
    }
  }
  throw new Error(`No tile labelled "${label}"`);
}

// The tile once its sparkline is drawn: its label is on screen before its first answer (#221).
const findTile = (label: string, spark = label) => waitFor(() => tile(label, spark));

const SPARK: Record<string, string> = { 'Power state': 'Cluster power' };
const KPI_LABELS = /^(Hosts OK|Firing alerts|CPU allocated|GPU allocated|Power state)$/;
const kpiOrder = () => [
  ...new Set(screen.getAllByText(KPI_LABELS).map((el) => el.textContent ?? '')),
];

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

// The simulator, with the Operation data older than three refresh periods.
function withStaleOperation(asOf?: (now: number) => number): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        const operation = {
          ...from.sources.operation,
          asOf: asOf ? asOf(from.now) : from.now - 10 * 60_000,
        };
        last = { from, to: { ...from, sources: { ...from.sources, operation } } };
      }
      return last.to;
    },
  };
}

// The KPI card of a label: the closest ancestor of the label that holds exactly one bar.
function kpiCard(label: string): HTMLElement {
  for (const text of screen.getAllByText(label)) {
    for (let node = text.parentElement; node; node = node.parentElement) {
      const bars = within(node).queryAllByRole('progressbar');
      if (bars.length === 1) return node;
      if (bars.length > 1) break;
    }
  }
  throw new Error(`No KPI card labelled "${label}"`);
}

// The simulator, with no alert firing.
function withoutFiringAlerts(): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        const alerts = from.alerts.filter((a) => a.state !== 'firing');
        last = { from, to: { ...from, alerts } };
      }
      return last.to;
    },
  };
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

// The simulator, with the events taken away.
function withoutEvents(): DataSource {
  return reshaped(createSimulatorSource(), (s) => ({ ...s, events: [] }));
}

describe('Overview', () => {
  it.each([
    [
      'the firing alerts',
      withoutFiringAlerts,
      'No alert is firing',
      'Alertmanager has no firing alert for this cluster.',
    ],
    [
      'the activity',
      withoutEvents,
      'No event yet',
      'The packs and the audit trail write their events here.',
    ],
  ])('says why %s is empty', (_place, source, title, sentence) => {
    renderOverview('operator', source());
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it('shows the four KPIs', () => {
    renderOverview();
    for (const label of ['Hosts OK', 'Firing alerts', 'CPU allocated', 'Power state']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole('progressbar', { name: 'Hosts by state' })).toBeInTheDocument();
    expect(screen.getAllByText(/\d+ \/ 488/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\d+ running, \d+ pending jobs/).length).toBeGreaterThan(0);
  });

  it('gives every KPI card a sub line', () => {
    renderOverview();
    expect(within(kpiCard('Hosts OK')).getByText(/^\d+ need a look$/)).toBeInTheDocument();
    expect(
      within(kpiCard('Firing alerts')).getByText(/^\d+ pending, \d+ silenced$/)
    ).toBeInTheDocument();
  });

  it('shows the firing alerts by severity as a bar with its legend', () => {
    renderOverview();
    const card = within(kpiCard('Firing alerts'));
    expect(
      card.getByRole('progressbar', { name: 'Firing alerts by severity' })
    ).toBeInTheDocument();
    for (const label of ['Critical', 'Warning', 'Info']) {
      expect(card.getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByText(/\d+ critical/)).not.toBeInTheDocument();
  });

  it('keeps the severity legend when nothing is firing', () => {
    renderOverview('operator', withoutFiringAlerts());
    const card = within(kpiCard('Firing alerts'));
    // The card's value and the three legend counts.
    expect(card.getAllByText('0')).toHaveLength(4);
    expect(
      card.getByRole('progressbar', { name: 'Firing alerts by severity' })
    ).toBeInTheDocument();
    for (const label of ['Critical', 'Warning', 'Info']) {
      expect(card.getByText(label)).toBeInTheDocument();
    }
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

  it('does not show the power counts as current when Operation is stale', () => {
    renderOverview();
    expect(screen.getByText(/\d+ on$/)).toBeInTheDocument();
    cleanup();
    renderOverview('operator', withStaleOperation());
    expect(screen.queryByText(/\d+ on$/)).toBeNull();
    expect(screen.getByText('Operation data is stale')).toBeInTheDocument();
  });

  it('says no data, not stale, when Operation never answered', () => {
    renderOverview(
      'operator',
      withStaleOperation(() => 0)
    );
    expect(screen.getAllByText('No data').length).toBeGreaterThan(0);
    expect(screen.queryByText(/\d+ on$/)).toBeNull();
    // Neutral: the amber is for a source that answered and went quiet.
    expect(
      screen.getByText('No answer yet from Operation.').closest('[class*="amber"]')
    ).toBeNull();
    expect(screen.getByText('No answer yet from Operation.')).toBeInTheDocument();
    expect(screen.queryByText('Operation data is stale')).toBeNull();
    expect(screen.queryByText('Stale')).toBeNull();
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

  it('shows an operator Activity and Recent actions on a source that only reads', () => {
    renderOverview('operator', { ...createSimulatorSource(), can: CAN_NOTHING });
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Recent actions' })).toBeInTheDocument();
  });

  it('puts the handover line and the Operations tiles under the KPI row, before the source tiles', () => {
    renderOverview();
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const kpis = screen.getAllByText('Power state')[0]!;
    const line = screen.getByRole('region', { name: 'Since your visit' });
    const issues = screen.getByText('Issues, nobody on it');
    const planned = screen.getByText('Planned, next 7 days');
    const sources = screen.getByRole('list', { name: 'Data sources' });
    expect([follows(kpis, line), follows(line, issues), follows(planned, sources)]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('gives a viewer the handover line and the four Operations tiles too', () => {
    renderOverview('viewer');
    expect(screen.getByRole('region', { name: 'Since your visit' })).toBeInTheDocument();
    for (const label of [
      'Issues, nobody on it',
      'In maintenance',
      'Back in production today',
      'Planned, next 7 days',
    ]) {
      expect(screen.getByText(label).closest('a')).toHaveAttribute(
        'href',
        expect.stringMatching(/^\/operations\?/)
      );
    }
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

  it('puts a time axis under the three KPI sparklines: how far back they go, to now', async () => {
    renderTiles();
    await waitFor(() => expect(screen.getAllByText('30 min ago')).toHaveLength(3));
  });

  it('shows five KPIs, with GPU allocated after CPU allocated', async () => {
    renderTiles();
    await screen.findByText('GPU allocated');
    expect(kpiOrder()).toEqual([
      'Hosts OK',
      'Firing alerts',
      'CPU allocated',
      'GPU allocated',
      'Power state',
    ]);
  });

  it('draws the CPU, GPU and power tiles over the range, and says it in words', async () => {
    renderTiles({ url: '/?range=6h' });
    await screen.findByText('GPU allocated');
    for (const label of ['CPU allocated', 'GPU allocated', 'Power state']) {
      await waitFor(() =>
        expect(within(tile(label, SPARK[label])).getByText('6 h ago')).toBeInTheDocument()
      );
    }
    for (const name of ['CPU allocated', 'GPU allocated', 'Cluster power']) {
      expect(screen.getByRole('img', { name: `${name}, last 6 hours` })).toBeInTheDocument();
    }
  });

  it('freezes the axis of a tile at the instant the Cluster power chart freezes at', async () => {
    const real = createSimulatorSource();
    const asked = vi.fn(real.queryRange);
    renderTiles({ source: { ...real, queryRange: asked } });
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('now')).toBeInTheDocument());
    const before = asked.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    for (const label of ['CPU allocated', 'GPU allocated', 'Power state']) {
      await waitFor(() => expect(within(tile(label, SPARK[label])).queryByText('now')).toBeNull());
    }
    // Every question asked since the pause, the chart's and the tiles', ends at one instant.
    const ends = new Set(asked.mock.calls.slice(before).map(([q]) => q.end));
    expect(ends.size).toBe(1);
    const [end] = ends;
    const frozen = formatAxis(end, 86_400_000, undefined);
    for (const label of ['CPU allocated', 'GPU allocated', 'Power state']) {
      expect(within(tile(label, SPARK[label])).getByText(frozen)).toBeInTheDocument();
    }
  });

  it('asks Prometheus for the cluster power twice per refresh, for the tile and the chart together', async () => {
    const real = createSimulatorSource();
    const asked = vi.fn(real.queryRange);
    renderTiles({ source: { ...real, queryRange: asked } });
    await waitFor(() =>
      expect(within(tile('Power state', 'Cluster power')).getByText('now')).toBeInTheDocument()
    );
    await screen.findByLabelText(/Cluster power over the/);
    const power = asked.mock.calls.filter(([q]) => q.metric === 'clusterPowerW');
    expect(power).toHaveLength(2);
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
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('now')).toBeInTheDocument());
    expect(screen.queryByText('GPU allocated')).toBeNull();
  });

  it('shows a tile as loading while its first answer is pending', () => {
    renderTiles({ source: withRangeAnswer('gpuAllocRatio', () => new Promise<Series>(() => {})) });
    expect(screen.getByText('GPU allocated').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('shows four KPIs and no GPU tile when the cluster has no GPU', async () => {
    renderTiles({ source: withRangeAnswer('gpuAllocRatio', empty) });
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('now')).toBeInTheDocument());
    expect(screen.queryByText('GPU allocated')).toBeNull();
    expect(kpiOrder()).toEqual(['Hosts OK', 'Firing alerts', 'CPU allocated', 'Power state']);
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
    // The CPU and the GPU tiles have read their headline.
    await waitFor(() => expect(screen.getAllByText(/^\d+\.\d %$/)).toHaveLength(2));
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    expect(screen.getByText('GPU allocated')).toBeInTheDocument();
    open();
    await waitFor(() => expect(within(tile('GPU allocated')).getByText('6 h ago')).toBeVisible());
    expect(screen.getByText('GPU allocated')).toBeInTheDocument();
  });

  it('does not bring a GPU tile back while a new range loads on a cluster with no GPU', async () => {
    let asked = 0;
    const source = withRangeAnswer('gpuAllocRatio', (q) => {
      if (q.end - q.start !== 6 * 3_600_000) return empty();
      asked += 1;
      return new Promise<Series>(() => {});
    });
    renderTiles({ source });
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('now')).toBeInTheDocument());
    expect(screen.queryByText('GPU allocated')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('6 h ago')).toBeVisible());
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
    await waitFor(() => expect(within(tile('GPU allocated')).getByText('now')).toBeVisible());
    const headlines = asked.mock.calls.filter(
      ([q]) => q.metric === 'gpuAllocRatio' && q.end - q.start === 30_000
    );
    expect(headlines).toHaveLength(1);
  });

  it('says so when the range query of a tile fails', async () => {
    const source = withRangeAnswer('cpuAllocRatio', (q) =>
      q.end - q.start === 30_000
        ? createSimulatorSource().queryRange(q)
        : Promise.reject(new Error('Prometheus said no'))
    );
    renderTiles({ source });
    await waitFor(() => {
      expect(screen.getByText('No data')).toBeInTheDocument();
      expect(screen.getByText('The query failed')).toBeInTheDocument();
    });
  });

  it('keeps the value and the sparkline of a tile whose refresh fails, and says when it ends', async () => {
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
      expect(cpu().getByText('now')).toBeInTheDocument();
      broken = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(cpu().getByText('Could not refresh: Prometheus does not answer.')).toBeInTheDocument();
      expect(cpu().getByText(value)).toBeInTheDocument();
      // The jobs are not Prometheus': what is said of them stays.
      expect(tile('CPU allocated')).toHaveTextContent(/\d+ running, \d+ pending jobs/);
      expect(cpu().getByText(/^\d\d:\d\d$/)).toBeInTheDocument();
      expect(cpu().queryByText('now')).toBeNull();
      expect(within(tile('GPU allocated')).queryByText(/Could not refresh/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('badges a tile whose expression is not the default, with the expression in its tooltip', async () => {
    const expr = 'sum(gpu_alloc) / sum(gpu_total)';
    renderTiles({ source: withLateGpuAnswers(), kpis: { gpuAllocated: expr } });
    const gpu = within(await findTile('GPU allocated'));
    expect(gpu.getByText('Simulated')).toBeInTheDocument();
    expect(
      gpu.getByRole('button', { name: new RegExp(`would run: ${expr.replace(/[()/]/g, '\\$&')}`) })
    ).toBeInTheDocument();
    // The others are on their defaults.
    expect(within(await findTile('CPU allocated')).queryByText('Simulated')).toBeNull();
    expect(screen.getAllByText('Simulated')).toHaveLength(1);
  });

  it('shows the default expression in the help tooltip, with no badge', async () => {
    renderTiles({ source: withLateGpuAnswers() });
    const gpu = within(await findTile('GPU allocated'));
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

  it('badges the Cluster power chart when the power expression changed', () => {
    renderTiles({ kpis: { clusterPower: 'sum(my_power)' } });
    // The heading and the badge sit side by side in the title of the chart.
    const title = screen.getByRole('heading', { name: 'Cluster power', level: 2 }).parentElement!;
    expect(within(title).getByText('Simulated')).toBeInTheDocument();
  });

  it('badges the Power state tile too, after its label and not in its count', async () => {
    renderTiles({ kpis: { clusterPower: 'sum(my_power)' } });
    await waitFor(() =>
      expect(within(tile('Power state', 'Cluster power')).getByText('now')).toBeVisible()
    );
    const power = within(tile('Power state', 'Cluster power'));
    expect(power.getByText('Simulated')).toBeInTheDocument();
    expect(power.getByRole('button', { name: /would run: sum\(my_power\)/ })).toBeInTheDocument();
    expect(power.getByText(/\d+ on$/).textContent).not.toContain('Simulated');
  });

  it('gives each tile one help, with the expression and the generated history', async () => {
    renderTiles({ source: withLateGpuAnswers(), url: '/?range=6h' });
    await waitFor(() => expect(within(tile('CPU allocated')).getByText('6 h ago')).toBeVisible());
    for (const [label, spark] of [
      ['CPU allocated', undefined],
      ['GPU allocated', undefined],
      ['Power state', 'Cluster power'],
    ] as const) {
      const help = within(await findTile(label, spark)).getAllByRole('button');
      expect(help).toHaveLength(1);
      expect(help[0]).toHaveAccessibleName(
        /^Prometheus expression: sum\(.*\)( \/ sum\(.*\))?\. Before \d\d:\d\d: generated history \(demo\)$/
      );
    }
  });

  it("a tile's help and Simulated badge sit right after its label", async () => {
    renderTiles({
      source: withLateGpuAnswers(),
      kpis: { gpuAllocated: 'sum(gpu_alloc)', clusterPower: 'sum(my_power)' },
    });
    for (const [label, spark] of [
      ['CPU allocated', undefined],
      ['GPU allocated', undefined],
      ['Power state', 'Cluster power'],
    ] as const) {
      const title = within(await findTile(label, spark)).getByText(label);
      const trailing = title.parentElement!.nextElementSibling as HTMLElement;
      expect(
        within(trailing).getByRole('button', { name: /Prometheus expression|would run/ })
      ).toBeInTheDocument();
      if (label !== 'CPU allocated') expect(within(trailing).getByText('Simulated')).toBeVisible();
    }
  });

  it('draws the map with a layer switch', () => {
    renderOverview();
    expect(screen.getByRole('group', { name: /Cluster map, Federated layer/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Slurm' }));
    expect(screen.getByRole('group', { name: /Cluster map, Slurm layer/ })).toBeInTheDocument();
  });

  it('lists the first 4 firing alerts for an operator', () => {
    const source = createSimulatorSource();
    const firing = firingAlerts(source.getSnapshot().alerts).length;
    expect(firing).toBeGreaterThan(4);
    renderOverview('operator', source);
    const rows = within(screen.getByRole('list', { name: 'Firing alerts' })).getAllByRole(
      'listitem'
    );
    expect(rows).toHaveLength(Math.min(4, firing));
    expect(screen.getByRole('link', { name: `View all ${firing}` })).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText(/critical|warning|info/)).toBeInTheDocument();
  });

  it('lists every firing alert for a viewer, in a scroll region', () => {
    const source = createSimulatorSource();
    const firing = firingAlerts(source.getSnapshot().alerts).length;
    expect(firing).toBeGreaterThan(4);
    renderOverview('viewer', source);
    const list = screen.getByRole('list', { name: 'Firing alerts' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(firing);
    // Whether the keyboard can scroll it depends on the layout: ScrollRegion's tests and the
    // layout tests cover that.
    const panel = screen.getByRole('region', { name: 'Firing alerts, scrollable' });
    expect(panel).toContainElement(list);
  });

  it('links each firing alert to its detail on the Alerts page', () => {
    const source = createSimulatorSource();
    renderOverview('operator', source);
    const [first] = firingAlerts(source.getSnapshot().alerts);
    const rows = within(screen.getByRole('list', { name: 'Firing alerts' })).getAllByRole(
      'listitem'
    );
    const link = within(rows[0] as HTMLElement).getByRole('link', {
      name: new RegExp(`^${first!.name}`),
    });
    expect(link).toHaveAttribute('href', `/alerts?alert=${first!.fp}`);
  });

  it('names each firing alert link by its alert and its host, so the rows tell apart', () => {
    const source = createSimulatorSource();
    renderOverview('operator', source);
    const rows = within(screen.getByRole('list', { name: 'Firing alerts' })).getAllByRole(
      'listitem'
    );
    const names = rows.map((row) => within(row).getByRole('link').getAttribute('aria-label'));
    expect(new Set(names).size).toBe(rows.length);
    for (const [i, row] of rows.entries()) {
      // The visible text is in the accessible name (WCAG 2.5.3).
      const visible = within(row).getByRole('link').textContent ?? '';
      expect(names[i] ?? visible).toContain(visible);
    }
  });

  it('links each firing alert for a viewer too', () => {
    renderOverview('viewer');
    const list = screen.getByRole('list', { name: 'Firing alerts' });
    for (const row of within(list).getAllByRole('listitem')) {
      expect(within(row).getByRole('link').getAttribute('href')).toMatch(/^\/alerts\?alert=./);
    }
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
