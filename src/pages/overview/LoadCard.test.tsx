import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DirectorProvider } from '../../app/directorContext';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { ConfigContext, DEFAULT_CONFIG, type KpiKey } from '../../config';
import type { Series } from '../../data/model';
import type { RangeMetric } from '../../data/range';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import type { Director } from '../../sim/director';
import { clusterSeries } from '../../sim/metrics';
import { createWorld } from '../../sim/world';
import { LoadCard } from './LoadCard';

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return { ...actual, LineAreaChart: vi.fn(actual.LineAreaChart) };
});

type Query = Parameters<DataSource['queryRange']>[0];
type ClusterMetric = Extract<RangeMetric, 'cpuAllocRatio' | 'gpuAllocRatio' | 'clusterPowerW'>;

const VALUES: Record<ClusterMetric, number> = {
  cpuAllocRatio: 0.807,
  gpuAllocRatio: 0.684,
  clusterPowerW: 535_800,
};
/** The query of a number: the last 30 s. The other one is the curve's. */
const isNumber = (q: Query) => q.end - q.start === 30_000;

/** The demo's source, whose cluster series have one value each. `on` answers in its place. */
function fixed(on: (q: Query) => Promise<{ points: Series['points'] }> | null = () => null) {
  const source = createSimulatorSource();
  const queryRange = vi.fn(async (q: Query) => {
    const own = await on(q);
    const v = VALUES[q.metric as ClusterMetric];
    const points = own?.points ?? [
      { t: q.end - 20_000, v },
      { t: q.end - 10_000, v },
    ];
    return { name: q.metric, points };
  });
  return { source: { ...source, queryRange } as DataSource, queryRange };
}
const fails = (when: (q: Query) => boolean, message: string) => (q: Query) =>
  when(q) ? Promise.reject(new Error(message)) : null;

function mount(
  source: DataSource,
  {
    url = '/',
    director = null,
    kpis = {},
    times = 'local',
  }: {
    url?: string;
    director?: Pick<Director, 'measuredSince' | 'runStart' | 'subscribe'> | null;
    kpis?: Partial<Record<KpiKey, string>>;
    times?: 'local' | 'utc';
  } = {}
) {
  const card = (
    <ConfigContext
      value={{
        config: { ...DEFAULT_CONFIG, kpis: { ...DEFAULT_CONFIG.kpis, ...kpis } },
        warning: null,
      }}
    >
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <DataSourceProvider source={source}>
          <MemoryRouter initialEntries={[url]}>
            <LoadCard />
          </MemoryRouter>
        </DataSourceProvider>
      </PreferencesContext>
    </ConfigContext>
  );
  return render(
    director === null ? (
      card
    ) : (
      <DirectorProvider director={director as Director}>{card}</DirectorProvider>
    )
  );
}

const SLURM = 'Allocated by Slurm, last 30 minutes, in percent';
const POWER = 'Power, last 30 minutes, in kilowatts';
// Without a point, a chart is a group that says so.
const chart = (name: string) => screen.queryByRole('application', { name });
const findChart = (name: string) => screen.findByRole('application', { name });
/** What the chart of this name was last drawn with. */
const drawn = (name: string) =>
  vi
    .mocked(LineAreaChart)
    .mock.calls.map(([props]) => props)
    .filter((props) => props.ariaLabel === name)
    .at(-1)!;
/** The chart with its title and what is beside it. */
const part = (title: string) =>
  screen.getByRole('heading', { name: title, level: 3 }).closest<HTMLElement>('[data-chart]')!;
const slurm = () => part('Allocated by Slurm');
const power = () => part('Power');
const director = (since: number) => ({
  measuredSince: () => since,
  runStart: () => 0,
  subscribe: () => () => {},
});

beforeEach(() => {
  vi.mocked(LineAreaChart).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Load and power', () => {
  it('is a region with the range and Pause in its header', () => {
    mount(fixed().source);
    const card = within(screen.getByRole('region', { name: 'Load and power' }));
    expect(card.getByRole('heading', { name: 'Load and power', level: 2 })).toBeInTheDocument();
    expect(card.getByText('From Prometheus')).toBeInTheDocument();
    expect(card.getByLabelText('Time range')).toHaveValue('30m');
    expect(card.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('draws the CPUs and the GPUs in percent, the power in kilowatts, each with its value', async () => {
    mount(fixed().source);
    await findChart(SLURM);
    await findChart(POWER);
    expect(await within(slurm()).findByText('CPU 80.7 %')).toBeInTheDocument();
    expect(await within(slurm()).findByText('GPU 68.4 %')).toBeInTheDocument();
    expect(await within(power()).findByText('535.8 kW')).toBeInTheDocument();
    // From 0, where the chart starts by itself.
    expect(drawn(SLURM)).toMatchObject({ max: 100 });
    expect(drawn(SLURM).min).toBeUndefined();
    expect(drawn(SLURM).series.map(({ data }) => data[0]!.toFixed(1))).toEqual(['80.7', '68.4']);
    expect(drawn(POWER).series.map(({ data }) => data[0]!.toFixed(1))).toEqual(['535.8']);
  });

  it('labels round times, and titles the axis in UTC only', async () => {
    const { source } = fixed(async (q) => ({
      points: Array.from({ length: 360 }, (_, i) => ({ t: q.start + (i + 1) * 5000, v: 0.5 })),
    }));
    const utc = mount(source, { times: 'utc' });
    await findChart(SLURM);
    await findChart(POWER);
    for (const name of [SLURM, POWER]) {
      const { xTicks, formatXTick, xTitle } = drawn(name);
      const labels = xTicks!.map((t) => formatXTick!(t));
      expect(labels.length).toBeGreaterThanOrEqual(6);
      for (const label of labels) expect(label).toMatch(/^\d\d:\d[05]$/);
      expect(xTitle).toBe('Time (UTC)');
    }
    utc.unmount();
    vi.mocked(LineAreaChart).mockClear();
    mount(source);
    await findChart(SLURM);
    await findChart(POWER);
    for (const name of [SLURM, POWER]) expect(drawn(name).xTitle).toBeUndefined();
  });

  it('leaves in each line its own hole', async () => {
    const { source } = fixed(async (q) => {
      if (isNumber(q) || q.metric === 'clusterPowerW') return { points: [] };
      const t = (i: number) => q.end - 60_000 + i * 5000;
      return {
        points: [
          { t: t(1), v: 0.5 },
          { t: t(q.metric === 'cpuAllocRatio' ? 3 : 2), v: 0.6 },
        ],
      };
    });
    mount(source);
    await findChart(SLURM);
    await vi.waitFor(() => expect(drawn(SLURM).series).toHaveLength(2));
    const [cpu, gpu] = drawn(SLURM).series;
    expect(drawn(SLURM).categories).toHaveLength(3);
    expect([0 in cpu!.data, 1 in cpu!.data, 2 in cpu!.data]).toEqual([true, false, true]);
    expect([0 in gpu!.data, 1 in gpu!.data, 2 in gpu!.data]).toEqual([true, true, false]);
  });

  it('follows the range, with the two charts together', async () => {
    const { source, queryRange } = fixed();
    mount(source);
    await findChart(SLURM);
    queryRange.mockClear();
    fireEvent.change(screen.getByLabelText('Time range'), { target: { value: '6h' } });
    await findChart('Allocated by Slurm, last 6 hours, in percent');
    await findChart('Power, last 6 hours, in kilowatts');
    const curves = queryRange.mock.calls.map(([q]) => q).filter((q) => !isNumber(q));
    expect(new Set(curves.map((q) => q.metric))).toEqual(
      new Set(['cpuAllocRatio', 'gpuAllocRatio', 'clusterPowerW'])
    );
    for (const q of curves) expect(q.end - q.start).toBe(6 * 3_600_000);
  });

  it('freezes both charts and their values at one instant, whatever each last asked', async () => {
    vi.useFakeTimers();
    const { source, queryRange } = fixed();
    // The power is asked less often, as on a live site.
    const refreshMs: DataSource['refreshMs'] = (m) => (m === 'clusterPowerW' ? 60_000 : 15_000);
    mount({ ...source, refreshMs });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });
    queryRange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    const asked = queryRange.mock.calls.map(([q]) => q);
    expect(new Set(asked.map((q) => q.metric)).size).toBe(3);
    expect(new Set(asked.map((q) => q.end)).size).toBe(1);

    // Live again, both follow the clock.
    queryRange.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    const live = queryRange.mock.calls.map(([q]) => q.end);
    expect(Math.min(...live)).toBeGreaterThan(asked[0]!.end);
  });

  it('keeps the line of the CPUs when the GPUs fail, and says which failed', async () => {
    mount(fixed(fails((q) => q.metric === 'gpuAllocRatio', 'Prometheus is down')).source);
    await findChart(SLURM);
    expect(
      await screen.findByText('Could not read the GPUs allocated: Prometheus is down')
    ).toBeInTheDocument();
    expect(drawn(SLURM).series.map((s) => s.name)).toEqual(['CPU (%)']);
    expect(screen.getAllByText(/Prometheus is down/)).toHaveLength(1);
    // A dash has no unit.
    expect(within(slurm()).getByText('GPU —')).toBeInTheDocument();
    expect(await within(slurm()).findByText('CPU 80.7 %')).toBeInTheDocument();
  });

  it('gives each line its colour, drawn alone or not', async () => {
    const all = mount(fixed().source);
    await findChart(SLURM);
    await vi.waitFor(() => expect(drawn(SLURM).series).toHaveLength(2));
    const [, gpu] = drawn(SLURM).colors!;
    all.unmount();
    vi.mocked(LineAreaChart).mockClear();
    mount(fixed(fails((q) => q.metric === 'cpuAllocRatio', 'down')).source);
    await findChart(SLURM);
    expect(drawn(SLURM).colors).toEqual([gpu]);
  });

  it('has two sentences and no chart when both fail', async () => {
    const message = (q: Query) => `${q.metric} refused`;
    const { source } = fixed((q) =>
      q.metric === 'clusterPowerW' ? null : Promise.reject(new Error(message(q)))
    );
    mount(source);
    expect(await screen.findByText('cpuAllocRatio refused')).toBeInTheDocument();
    expect(await screen.findByText('gpuAllocRatio refused')).toBeInTheDocument();
    expect(screen.getByText('Could not read the CPUs allocated')).toBeInTheDocument();
    expect(screen.getByText('Could not read the GPUs allocated')).toBeInTheDocument();
    expect(screen.queryByLabelText(SLURM)).toBeNull();
    expect(await findChart(POWER)).toBeInTheDocument();
  });

  it('says why the power could not be read, and keeps the other chart', async () => {
    mount(fixed(fails((q) => q.metric === 'clusterPowerW', 'Prometheus is down')).source);
    expect(await screen.findByText('Prometheus is down')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not read the power');
    expect(screen.queryByLabelText(POWER)).toBeNull();
    expect(await findChart(SLURM)).toBeInTheDocument();
  });

  it.each([
    ['clusterPowerW', POWER, 'the power now'],
    ['cpuAllocRatio', SLURM, 'the CPUs allocated now'],
    ['gpuAllocRatio', SLURM, 'the GPUs allocated now'],
  ])('keeps the curve when only the number of %s fails', async (metric, name, what) => {
    mount(fixed(fails((q) => q.metric === metric && isNumber(q), 'No number')).source);
    await findChart(name);
    expect(await screen.findByText(`Could not read ${what}: No number`)).toBeInTheDocument();
    expect(chart(name)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['cpuAllocRatio', 'curve', SLURM, 'the CPUs allocated'],
    ['gpuAllocRatio', 'number', SLURM, 'the GPUs allocated'],
    ['clusterPowerW', 'curve', POWER, 'the power'],
    ['clusterPowerW', 'number', POWER, 'the power'],
  ])('keeps what it has when a refresh fails: %s, the %s', async (metric, query, name, what) => {
    vi.useFakeTimers();
    let broken = false;
    const refused = fails(
      (q) => broken && q.metric === metric && isNumber(q) === (query === 'number'),
      'Prometheus does not answer.'
    );
    mount(fixed(refused).source);
    await act(async () => {});
    expect(screen.queryByText(/Could not/)).toBeNull();
    broken = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const said = `Could not refresh ${what}: Prometheus does not answer.`;
    expect(screen.getByText(said)).toBeVisible();
    expect(chart(name)).toBeInTheDocument();
    expect(screen.queryByText(/—/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    broken = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.queryByText(/Could not/)).toBeNull();
  });

  it('has the power alone on a site without Slurm, and asks nothing about its nodes', async () => {
    const { source, queryRange } = fixed();
    const { sources, ...rest } = source.getSnapshot();
    const absent = {
      ...sources.slurm,
      asOf: 0,
      failure: {
        kind: 'absent',
        message: 'Slurm is not installed.',
        since: 1,
        count: 1,
        refusedLogin: false,
      } as const,
    };
    const held = { ...rest, sources: { ...sources, slurm: absent } };
    mount({ ...source, getSnapshot: () => held });
    await findChart(POWER);
    expect(await within(power()).findByText('535.8 kW')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Allocated by Slurm' })).toBeNull();
    expect(new Set(queryRange.mock.calls.map(([q]) => q.metric))).toEqual(
      new Set(['clusterPowerW'])
    );
  });

  it('has one line and no word of GPUs on a site without any', async () => {
    mount(
      fixed((q) => (q.metric === 'gpuAllocRatio' ? Promise.resolve({ points: [] }) : null)).source
    );
    await findChart(SLURM);
    await vi.waitFor(() => expect(within(slurm()).queryByText(/GPU/)).toBeNull());
    expect(drawn(SLURM).series.map((s) => s.name)).toEqual(['CPU (%)']);
    expect(within(slurm()).getAllByRole('button')).toHaveLength(1);
  });

  it('badges the query whose expression changed, beside its own name', async () => {
    const { now } = createSimulatorSource().getSnapshot();
    mount(fixed().source, { director: director(now), kpis: { gpuAllocated: 'sum(my_gpus)' } });
    await findChart(SLURM);
    expect(screen.getAllByText('Simulated')).toHaveLength(1);
    const gpu = screen.getByText(/^GPU /).parentElement!;
    expect(within(gpu).getByText('Simulated')).toBeInTheDocument();
    expect(
      within(gpu).getByRole('button', { name: /would run: sum\(my_gpus\)/ })
    ).toBeInTheDocument();
  });

  it('has no badge on a real site, whatever its expressions', async () => {
    mount(fixed().source, { kpis: { gpuAllocated: 'sum(my_gpus)' } });
    await findChart(SLURM);
    expect(screen.queryByText('Simulated')).toBeNull();
  });

  it('says where the generated history ends, only when the range reaches before it', async () => {
    const { source } = fixed();
    const { now } = source.getSnapshot();
    const note = /Before \d\d:\d\d: generated history \(demo\)$/;
    const helps = () => screen.queryAllByRole('button', { name: note });

    const short = mount(source, { url: '/?range=5m', director: director(now - 10 * 60_000) });
    await findChart('Power, last 5 minutes, in kilowatts');
    expect(helps()).toHaveLength(0);
    short.unmount();

    // The window starts at the start of the measured history, not before it.
    const edge = mount(source, { url: '/?range=15m', director: director(now - 15 * 60_000) });
    await findChart('Power, last 15 minutes, in kilowatts');
    expect(helps()).toHaveLength(0);
    edge.unmount();

    const since = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now - 20 * 60_000);
    const long = mount(source, { director: director(now - 20 * 60_000) });
    await findChart(SLURM);
    await findChart(POWER);
    // One for each query.
    await vi.waitFor(() => expect(helps()).toHaveLength(3));
    for (const help of helps()) expect(help).toHaveAccessibleName(new RegExp(`Before ${since}:`));
    long.unmount();

    mount(source);
    await findChart(POWER);
    expect(helps()).toHaveLength(0);
  });

  it('shows the newest sample beside the title at every range', async () => {
    // On the 5 s grid, off the 7-day grid: a 7-day step ends well before the newest sample.
    const world = createWorld(Date.UTC(2026, 11, 14, 9) + 600_000);
    const newest = clusterSeries(world, 'clusterPowerW').at(-1)![1] / 1000;
    mount(createSimulatorSource(world), { url: '/?range=7d' });
    expect(await screen.findByText(`${newest.toFixed(1)} kW`)).toBeInTheDocument();
  });
});
