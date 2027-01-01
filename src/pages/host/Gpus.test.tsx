import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { DirectorProvider } from '../../app/directorContext';
import type { GpuSeries, HostGpu, InventoryHost, Series, Snapshot } from '../../data/model';
import type { GpuRangeQuery, RangeQuery } from '../../data/range';
import { DataSourceProvider, useSnapshot, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import type { Director } from '../../sim/director';
import { createWorld, host } from '../../sim/world';
import { Gpus } from './Gpus';
import { GPU_CHARTS, gpuColor } from './gpus';

/** The props each chart got, by its accessible name ("GPU temperature, last 30 minutes"). */
const charts = vi.hoisted(() => new Map<string, Record<string, unknown>>());
/** How many times each chart has rendered, by its accessible name. */
const draws = vi.hoisted(() => new Map<string, number>());

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    LineAreaChart: (props: ComponentProps<typeof actual.LineAreaChart>) => {
      charts.set(props.ariaLabel!, props);
      draws.set(props.ariaLabel!, (draws.get(props.ariaLabel!) ?? 0) + 1);
      return <actual.LineAreaChart {...props} />;
    },
  };
});

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => {
  charts.clear();
  draws.clear();
  ticks.length = 0;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type ChartProps = {
  series: { name: string; data: number[] }[];
  colors?: string[];
  variant?: string;
  height?: number;
  heightOf?: string;
  showLegend?: boolean;
  min?: number;
  max?: number;
  referenceLines?: unknown;
  referenceLinesInTooltip?: boolean;
  formatValue?: (v: number) => string;
  referenceBands?: unknown;
  legendValue?: (series: { name: string; data: number[] }, index: number) => unknown;
};
const chartOf = (title: string) => charts.get(`${title}, last 30 minutes`) as ChartProps;

const NOW = Date.UTC(2026, 11, 21, 15, 19, 40);
const MIN = 60_000;

// The first test draws the whole section, and pays the file's warm-up: 1.6 to 2.5 s with the CPU
// capped as on a GitHub runner (docker run --cpus=0.45), close to the default 5 s.
const FIRST_DRAW_TIMEOUT = 7_000;

/**
 * g042's section, live; `pause` presses Pause, as the page's header does. With a Director, it is the
 * demo's.
 */
function mount(
  source: DataSource,
  over: Partial<InventoryHost> = {},
  url = '/?range=30m',
  config = wholeDetail(source.hostDetail('g042')).supervision.config,
  director?: Director
) {
  const inventory = { ...wholeDetail(source.hostDetail('g042')).inventory, ...over };
  const section = (paused: boolean) => {
    const page = (
      <DataSourceProvider source={source}>
        <MemoryRouter initialEntries={[url]}>
          <Gpus host="g042" inventory={inventory} config={config} paused={paused} />
        </MemoryRouter>
      </DataSourceProvider>
    );
    return director ? <DirectorProvider director={director}>{page}</DirectorProvider> : page;
  };
  const view = render(section(false));
  return { pause: () => view.rerender(section(true)) };
}

const selectNow = (s: Snapshot) => s.now;

/** The clock's `now` at each render of `Ticking`, the latest last. */
const ticks: number[] = [];

/** The section under a parent that renders again at each tick of the clock, as the host page does. */
function Ticking(props: ComponentProps<typeof Gpus>) {
  ticks.push(useSnapshot(selectNow));
  return <Gpus {...props} />;
}

/** The simulator on a fixed world, with its GPU answers bent by `bend`. */
function bent(
  bend: {
    now?: (gpus: HostGpu[]) => HostGpu[];
    range?: (gpus: GpuSeries[], q: GpuRangeQuery) => GpuSeries[];
    bmc?: (series: Series) => Series;
  } = {},
  world = createWorld(NOW)
) {
  const source = createSimulatorSource(world);
  return {
    ...source,
    queryGpus: async (q: { host: string; start: number; end: number }) =>
      (bend.now ?? ((g) => g))(await source.queryGpus(q)),
    queryGpuRange: async (q: GpuRangeQuery) =>
      (bend.range ?? ((g) => g))(await source.queryGpuRange(q), q),
    queryRange: async (q: RangeQuery) => {
      const series = await source.queryRange(q);
      return q.metric === 'powerW' && bend.bmc !== undefined ? bend.bmc(series) : series;
    },
  } as DataSource;
}

/**
 * Charts that answer no line, for a test of the table alone: it is spared drawing six charts at
 * each answer, and the charts' queries still say where their window ends.
 */
const NO_LINES = { range: () => [] };

/** g042's GPUs now, as the section asks for them over the last 30 minutes. */
async function gpusNow(source: DataSource): Promise<HostGpu[]> {
  const end = source.getSnapshot().now;
  return source.queryGpus({ host: 'g042', start: end - 30 * MIN, end });
}

const table = () => screen.getByRole('table');
/** The body row of GPU `n`. */
const rowOf = (n: number) =>
  within(table())
    .getAllByRole('row')
    .find((r) => within(r).queryByText(`GPU ${n}`) !== null)!;
const footRow = () => table().querySelector('tfoot tr') as HTMLElement;
const card = (key: string) => document.querySelector<HTMLElement>(`[data-gpu-metric="${key}"]`)!;
/** The square of `GPU n` inside `el`: the element just before the name. */
const squareOf = (el: HTMLElement, n: number) =>
  within(el).getByText(`GPU ${n}`).previousElementSibling as HTMLElement;

/** The entry of `GPU n` in the legend of a chart: a button that hides its curve. */
const entryOf = (key: string, n: number) =>
  within(card(key)).getByRole('button', { name: new RegExp(`^GPU ${n}`) });
const chipOf = (key: string, n: number) =>
  entryOf(key, n).querySelector<HTMLElement>('[aria-hidden]')!;

/** Waits until the table and the six charts have drawn. */
async function drawn() {
  await screen.findByRole('table');
  await waitFor(() => expect(charts.size).toBe(6));
}

describe('the GPUs section', () => {
  it(
    'draws four rows and a total for g042',
    async () => {
      const source = bent();
      const gpus = await gpusNow(source);
      const end = source.getSnapshot().now;
      const bmc = (await source.queryRange({
        metric: 'powerW',
        host: 'g042',
        start: end - 30_000,
        end,
        stepMs: 5000,
      }))!.points.at(-1)!.v;
      mount(source);
      await drawn();
      expect(
        within(table())
          .getAllByRole('columnheader')
          .map((h) => h.textContent)
      ).toEqual([
        'GPU',
        'Temperature',
        'Memory temp.',
        'Utilization',
        'Memory used',
        'Power',
        'SM clock',
        'PCIe replays',
        'Energy',
        'Last Xid',
      ]);
      // The Density preference sets the height of its rows, as in every table.
      expect(table().closest('[data-density]')).toBeNull();
      const body = table().querySelectorAll('tbody tr');
      expect(body).toHaveLength(4);
      expect(gpus.map((g) => g.index)).toEqual([0, 1, 2, 3]);
      for (const g of gpus) {
        const row = within(rowOf(g.index));
        for (const text of [
          g.busId,
          `${g.temperature!.toFixed(0)} °C`,
          `${g.memoryTemperature!.toFixed(0)} °C`,
          `${g.utilization!.toFixed(0)} %`,
          `${(g.memoryUsedBytes! / 1e9).toFixed(0)} / 80 GB`,
          `${g.powerW!.toFixed(0)} W`,
          `${g.smClockMHz!.toFixed(0)} MHz`,
          `${g.energyKWh!.toFixed(2)} kWh`,
          'None',
        ]) {
          expect(row.getByText(text), `GPU ${g.index}: ${text}`).toBeInTheDocument();
        }
        expect(row.getByRole('progressbar', { name: `GPU ${g.index} utilization` })).toBeVisible();
        expect(row.getByRole('progressbar', { name: `GPU ${g.index} memory used` })).toBeVisible();
        expect(rowOf(g.index)).not.toHaveAttribute('data-trouble');
      }
      const foot = within(footRow());
      const sum = (f: (g: HostGpu) => number) => gpus.reduce((s, g) => s + f(g), 0);
      for (const text of [
        '4 GPUs',
        `max ${Math.max(...gpus.map((g) => g.temperature!)).toFixed(0)} °C`,
        `avg ${(sum((g) => g.utilization!) / 4).toFixed(0)} %`,
        `${(sum((g) => g.memoryUsedBytes!) / 1e9).toFixed(0)} / 320 GB`,
        `${sum((g) => g.powerW!).toFixed(0)} W`,
        `of ${bmc.toFixed(0)} W (BMC)`,
        String(sum((g) => g.pcieReplays!)),
        `${sum((g) => g.energyKWh!).toFixed(2)} kWh`,
      ]) {
        expect(foot.getByText(text), text).toBeInTheDocument();
      }
      expect(foot.getByRole('progressbar', { name: 'Average utilization' })).toBeVisible();
      expect(foot.getByRole('progressbar', { name: 'Memory used of all GPUs' })).toBeVisible();
    },
    FIRST_DRAW_TIMEOUT
  );

  it('writes the sub line of four H100s', async () => {
    mount(bent());
    await drawn();
    expect(
      screen.getByText(
        '4 × NVIDIA H100 80GB HBM3 · dcgm-exporter, last 30 minutes · now, then min and max over the range'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^GPU count/)).toBeNull();
  });

  it('writes the models the inventory lists in the sub line until the GPUs answer', async () => {
    mount({ ...bent(NO_LINES), queryGpus: () => new Promise<HostGpu[]>(() => {}) });
    expect(
      await screen.findByText(
        '4 × NVIDIA H100 80GB HBM3 · dcgm-exporter, last 30 minutes · now, then min and max over the range'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('draws six charts, the threshold on the temperature alone', async () => {
    // jsdom lays nothing out: give each chart a size, so that Recharts draws its marks.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 600,
      height: 240,
      top: 0,
      left: 0,
      right: 600,
      bottom: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    mount(bent());
    await drawn();
    const keys = [...document.querySelectorAll<HTMLElement>('[data-gpu-metric]')].map(
      (el) => el.dataset.gpuMetric
    );
    expect(keys).toEqual(GPU_CHARTS.map((c) => c.key));
    for (const chart of GPU_CHARTS) {
      expect(within(card(chart.key)).getByRole('heading', { level: 3 })).toHaveTextContent(
        chart.title
      );
      const props = chartOf(chart.title);
      expect(props, chart.title).toMatchObject({
        variant: 'line',
        height: 168,
        heightOf: 'plot',
        showLegend: true,
      });
      expect(props.series.map((s) => s.name)).toEqual(['GPU 0', 'GPU 1', 'GPU 2', 'GPU 3']);
      expect(props.colors).toEqual([0, 1, 2, 3].map(gpuColor));
    }
    await waitFor(() =>
      expect(card('gpuTemperature').querySelectorAll('.recharts-reference-line')).toHaveLength(1)
    );
    for (const chart of GPU_CHARTS.slice(1)) {
      expect(card(chart.key).querySelectorAll('.recharts-reference-line'), chart.key).toHaveLength(
        0
      );
      expect(chartOf(chart.title).referenceLines, chart.key).toBeUndefined();
      expect(chartOf(chart.title).referenceBands, chart.key).toBeUndefined();
    }
    // Recharts 3 draws a line's label in a layer of its own, beside the line's group.
    expect(card('gpuTemperature').querySelector('.recharts-reference-label')).toHaveTextContent(
      'gpu_nvidia probe fails above 85 °C'
    );
    expect(within(card('gpuTemperature')).getByText('warn above 85 °C')).toBeInTheDocument();
    expect(chartOf('GPU temperature').referenceLines).toEqual([
      {
        value: 85,
        label: 'gpu_nvidia probe fails above 85 °C',
        name: 'Warning',
        intent: 'warning',
        dashed: true,
      },
    ]);
    expect(chartOf('GPU temperature').referenceLinesInTooltip).toBe(true);
    // The axis reaches the threshold, and the band tints a step of the axis above it, as the
    // Metrics temperature's does: g042 runs under 95 °C.
    const temperature = chartOf('GPU temperature');
    expect(temperature.min).toBeLessThanOrEqual(85);
    expect(Math.max(...temperature.series.flatMap((s) => s.data))).toBeLessThan(95);
    expect(temperature.referenceBands).toEqual([{ from: 85, to: 95, intent: 'warning' }]);
    // Utilization from 0 to 100 %, memory from 0 to the capacity.
    expect(chartOf('Utilization')).toMatchObject({ min: 0, max: 100 });
    expect(chartOf('Memory used')).toMatchObject({ min: 0, max: 80 });
  });

  it('writes the min and the max of every line in the head, and each GPU now in the legend', async () => {
    const source = bent();
    const gpus = await gpusNow(source);
    mount(source);
    await drawn();
    const power = chartOf('Power');
    const values = power.series.flatMap((s) => s.data).filter((v) => Number.isFinite(v));
    expect(card('gpuPowerW')).toHaveTextContent(
      `min ${Math.min(...values).toFixed(0)} W · max ${Math.max(...values).toFixed(0)} W`
    );
    for (const g of gpus) {
      expect(entryOf('gpuPowerW', g.index)).toHaveTextContent(
        `GPU ${g.index}${g.powerW!.toFixed(0)} W`
      );
    }
  });

  it('hides the curve of a GPU at a click on the legend, on that chart alone', async () => {
    mount(bent());
    await drawn();
    fireEvent.click(entryOf('gpuPowerW', 2));
    expect(entryOf('gpuPowerW', 2)).toHaveAttribute('aria-pressed', 'false');
    expect(entryOf('gpuPowerW', 1)).toHaveAttribute('aria-pressed', 'true');
    expect(entryOf('gpuTemperature', 2)).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(entryOf('gpuPowerW', 2));
    expect(entryOf('gpuPowerW', 2)).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides no other GPU than the one chosen when one leaves the chart', async () => {
    vi.useFakeTimers();
    const NAMES = ['GPU 0', 'GPU 2', 'GPU 3'];
    let gone = false;
    const without1 = <T,>(gpus: T[], index: (g: T) => number) =>
      gone ? gpus.filter((g) => index(g) !== 1) : gpus;
    const { pause } = mount(
      bent({
        now: (gpus) => without1(gpus, (g) => g.index),
        range: (gpus) => without1(gpus, (g) => g.gpu),
      })
    );
    await act(async () => {});
    fireEvent.click(entryOf('gpuPowerW', 2));
    expect(entryOf('gpuPowerW', 2)).toHaveAttribute('aria-pressed', 'false');
    // The last points of GPU 1 leave the range: Pause has the charts ask once more.
    gone = true;
    pause();
    await act(async () => {});
    expect(chartOf('Power').series.map((s) => s.name)).toEqual(NAMES);
    for (const n of [0, 3]) {
      expect(entryOf('gpuPowerW', n)).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('marks GPU 2 in trouble after the Xid', async () => {
    vi.useFakeTimers();
    const world = createWorld(NOW);
    mount(bent(NO_LINES, world));
    // The first answers.
    await act(async () => {});
    expect(rowOf(2)).not.toHaveAttribute('data-trouble');
    // The scenario's Xid, as the Director's step sets it; the next poll reads it.
    host(world, 'g042').xid[2] = 79;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(rowOf(2)).toHaveAttribute('data-trouble');
    expect(within(rowOf(2)).getByText('Xid 79 · fallen off the bus')).toBeInTheDocument();
    for (const n of [0, 1, 3]) expect(rowOf(n)).not.toHaveAttribute('data-trouble');
  });

  it('marks GPU 2 in trouble 5 s after the Xid on a 7-day range too', async () => {
    vi.useFakeTimers();
    const world = createWorld(NOW);
    mount(bent(NO_LINES, world), {}, '/?range=7d');
    await act(async () => {});
    expect(rowOf(2)).not.toHaveAttribute('data-trouble');
    host(world, 'g042').xid[2] = 79;
    // The charts of a week ask again every 28 minutes; the table, every 5 s as the link does.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(rowOf(2)).toHaveAttribute('data-trouble');
    expect(within(rowOf(2)).getByText('Xid 79 · fallen off the bus')).toBeInTheDocument();
  });

  it('freezes the table at the end the charts show while paused, and reads nothing after it', async () => {
    vi.useFakeTimers();
    const world = createWorld(NOW);
    const base = bent(NO_LINES, world);
    const queryGpus = vi.fn(base.queryGpus);
    const queryGpuRange = vi.fn(base.queryGpuRange);
    // The source's clock, moved by hand rather than by running the cluster: it starts 5 s before
    // the world's, so every question falls in what the world has measured or generated.
    let clock = NOW - 5000;
    const source = {
      ...base,
      queryGpus,
      queryGpuRange,
      getSnapshot: () => ({ ...base.getSnapshot(), now: clock }),
    };
    const { pause } = mount(source, {}, '/?range=7d');
    await act(async () => {});
    // 5 s live: the table asks again, the temperature of a week waits for its next point.
    clock += 5000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const chartEnd = queryGpuRange.mock.calls
      .map(([q]) => q)
      .filter((q) => q.metric === 'gpuTemperature')
      .at(-1)!.end;
    const lastEnd = () => queryGpus.mock.calls.at(-1)![0].end;
    expect(lastEnd()).toBeGreaterThan(chartEnd);
    // Pause: the table is read again at the end the charts show.
    pause();
    await act(async () => {});
    expect(lastEnd()).toBe(chartEnd);
    // An Xid that comes while paused is not read.
    host(world, 'g042').xid[2] = 79;
    const asked = queryGpus.mock.calls.length;
    clock += 5000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(queryGpus).toHaveBeenCalledTimes(asked);
    expect(rowOf(2)).not.toHaveAttribute('data-trouble');
  });

  it('draws a chart again for what it shows only: not at each tick, nor when its legend says the same', async () => {
    vi.useFakeTimers();
    // The simulator's clock runs on the fake one: one tick of the world each second.
    vi.setSystemTime(NOW);
    // Charts with no line: what is counted is a chart's render, not its drawing.
    const base = bent(NO_LINES);
    const queryGpus = vi.fn(base.queryGpus);
    const source = { ...base, queryGpus };
    const { inventory, supervision } = wholeDetail(source.hostDetail('g042'));
    const page = (paused: boolean) => (
      <DataSourceProvider source={source}>
        <MemoryRouter initialEntries={['/?range=7d']}>
          <Ticking host="g042" inventory={inventory} config={supervision.config} paused={paused} />
        </MemoryRouter>
      </DataSourceProvider>
    );
    const view = render(page(false));
    await act(async () => {});
    expect(charts.size).toBe(6);
    const asked = queryGpus.mock.calls.length;
    const first = new Map(draws);
    const before = ticks.length;
    const last = ticks.at(-1)!;
    // 5 s: five ticks, each one a render of the page, and a new answer of the GPUs now. The charts
    // of a week ask again in 28 minutes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect([...new Set(ticks.slice(before))]).toEqual([1, 2, 3, 4, 5].map((s) => last + s * 1000));
    expect(queryGpus.mock.calls.length).toBeGreaterThan(asked);
    expect(draws).toEqual(first);
    // Pause: each chart asks once more, at the end it shows, and draws its new answer.
    view.rerender(page(true));
    await act(async () => {});
    for (const [chart, n] of first) expect(draws.get(chart), chart).toBe(n + 1);
  });

  it('marks a GPU over the threshold amber, and in trouble; replays amber when not 0', async () => {
    mount(
      bent({
        now: (gpus) =>
          gpus.map((g) => (g.index === 2 ? { ...g, temperature: 92, pcieReplays: 37 } : g)),
      })
    );
    await drawn();
    const row = within(rowOf(2));
    expect(rowOf(2)).toHaveAttribute('data-trouble');
    expect(row.getByText('92 °C')).toHaveAttribute('data-intent', 'warning');
    expect(row.getByText('37')).toHaveAttribute('data-intent', 'warning');
    expect(within(rowOf(1)).getByText('0')).not.toHaveAttribute('data-intent');
    // The legend of the temperature says it in words, in the same colour; the others have none.
    const { legendValue, series } = chartOf('GPU temperature');
    expect(legendValue!(series[2]!, 2)).toEqual({ text: '92 °C, above 85 °C', intent: 'warning' });
    expect(legendValue!(series[1]!, 1)).not.toHaveProperty('intent');
    expect(entryOf('gpuTemperature', 2)).toHaveTextContent('92 °C, above 85 °C');
    // The table says it in words too, for a screen reader; the replays have no threshold.
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
    expect(row.getByText('92 °C')).toHaveTextContent('92 °C, above the warning threshold');
    expect(row.getByText('37')).toHaveTextContent(/^37$/);
  });

  it('says the exporter does not answer when now has no GPU, and keeps the charts of the range', async () => {
    mount(bent({ now: () => [] }));
    expect(
      await screen.findByText('No answer from dcgm-exporter on g042: the GPUs have no numbers now.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    await waitFor(() => expect(charts.size).toBe(6));
    for (const { key, title } of GPU_CHARTS) {
      expect(chartOf(title).series.map((s) => s.name)).toEqual([
        'GPU 0',
        'GPU 1',
        'GPU 2',
        'GPU 3',
      ]);
      expect(within(card(key)).getAllByText('no sample')).toHaveLength(4);
      expect(card(key)).toHaveTextContent(/min .* max /);
    }
  });

  it('keeps a chart that could not be read while the exporter does not answer, and says why', async () => {
    const source = bent({ now: () => [] });
    mount({
      ...source,
      queryGpuRange: (q: GpuRangeQuery) =>
        q.metric === 'gpuSmClock'
          ? Promise.reject(new Error('Prometheus is down'))
          : source.queryGpuRange(q),
    });
    await screen.findByText(/^No answer from dcgm-exporter on g042/);
    await waitFor(() => expect(charts.size).toBe(5));
    const clock = within(card('gpuSmClock'));
    expect(clock.getByText('Could not read this series')).toBeInTheDocument();
    expect(clock.getByText('Prometheus is down')).toBeInTheDocument();
  });

  it('draws no chart when neither now nor the range has a GPU', async () => {
    mount(bent({ now: () => [], ...NO_LINES }));
    await screen.findByText(/^No answer from dcgm-exporter on g042/);
    expect(document.querySelectorAll('[data-gpu-metric]')).toHaveLength(0);
    expect(screen.getByRole('region', { name: 'GPUs' })).toBeInTheDocument();
  });

  it("a missing GPU keeps the others' colours and says the count", async () => {
    mount(bent({ now: (gpus) => gpus.filter((g) => g.index !== 1) }));
    await drawn();
    expect(screen.getByText('GPU count 3 of 4')).toBeInTheDocument();
    expect(table().querySelectorAll('tbody tr')).toHaveLength(3);
    expect(within(table()).queryByText('GPU 1')).toBeNull();
    expect(squareOf(rowOf(2), 2).style.backgroundColor).toBe(gpuColor(2));
    expect(within(footRow()).getByText('3 GPUs')).toBeInTheDocument();
    // The models of the GPUs that answer, no longer the inventory's.
    expect(screen.getByText(/^3 × NVIDIA H100 80GB HBM3 · /)).toBeInTheDocument();
    expect(chipOf('gpuTemperature', 2).style.background).toBe(gpuColor(2));
    // GPU 1 keeps its line on the chart: the legend lists it, in its place, with no value now.
    expect(
      within(card('gpuTemperature'))
        .getAllByText(/^GPU \d$/)
        .map((el) => el.textContent)
    ).toEqual(['GPU 0', 'GPU 1', 'GPU 2', 'GPU 3']);
    expect(entryOf('gpuTemperature', 1)).toHaveTextContent('no sample');
    expect(chipOf('gpuTemperature', 1).style.background).toBe(gpuColor(1));
  });

  it('says no sample for a GPU with no point in the range, and draws the others in their colours', async () => {
    mount(
      bent({
        range: (gpus, q) =>
          q.metric === 'gpuUtilization' ? gpus.filter((g) => g.gpu !== 1) : gpus,
      })
    );
    await drawn();
    const utilization = chartOf('Utilization');
    expect(utilization.series.map((s) => s.name)).toEqual(['GPU 0', 'GPU 1', 'GPU 2', 'GPU 3']);
    expect(utilization.series.map((s) => s.data.length > 0)).toEqual([true, false, true, true]);
    expect(utilization.colors).toEqual([0, 1, 2, 3].map(gpuColor));
    expect(entryOf('gpuUtilization', 1)).toHaveTextContent('no sample');
    expect(chipOf('gpuUtilization', 2).style.background).toBe(gpuColor(2));
  });

  it("writes the probe's threshold in the tooltip with its own decimals", async () => {
    const source = bent();
    const config = wholeDetail(source.hostDetail('g042')).supervision.config;
    const probes = config.probes.map((p) =>
      p.id === 'ssh_check_gpu_nvidia' ? { ...p, args: { ...p.args, value: '82.5' } } : p
    );
    mount(source, {}, undefined, { ...config, probes });
    await drawn();
    expect(within(card('gpuTemperature')).getByText('warn above 82.5 °C')).toBeInTheDocument();
    const { formatValue } = chartOf('GPU temperature');
    expect([82.5, 82.4].map(formatValue!)).toEqual(['82.5 °C', '82 °C']);
  });

  it('draws no threshold without a gpu_nvidia probe', async () => {
    const source = bent();
    const config = wholeDetail(source.hostDetail('g042')).supervision.config;
    const probes = config.probes.filter((p) => p.id !== 'ssh_check_gpu_nvidia');
    mount(source, {}, undefined, { ...config, probes });
    await drawn();
    const temperature = chartOf('GPU temperature');
    expect(temperature.referenceLines).toBeUndefined();
    expect(temperature.referenceBands).toBeUndefined();
    expect(within(card('gpuTemperature')).queryByText(/^warn above/)).toBeNull();
  });

  it('writes a dash in the total for a sum over no sample, not 0, and no BMC power beside it', async () => {
    const source = bent({
      ...NO_LINES,
      now: (gpus) =>
        gpus.map((g) => ({
          ...g,
          memoryUsedBytes: null,
          powerW: null,
          pcieReplays: null,
          energyKWh: null,
        })),
    });
    const queryRange = vi.fn(source.queryRange);
    mount({ ...source, queryRange });
    await screen.findByRole('table');
    // The BMC answers a power: there is one to write, and no GPU sum to write it beside.
    await waitFor(() =>
      expect(queryRange).toHaveBeenCalledWith(expect.objectContaining({ metric: 'powerW' }))
    );
    const bmc = queryRange.mock.calls.findIndex(([q]) => q.metric === 'powerW');
    await act(async () => {
      expect((await queryRange.mock.results[bmc].value)!.points.length).toBeGreaterThan(0);
    });
    const cells = [...footRow().querySelectorAll('td')].map((c) => c.textContent);
    // Memory used, the power, the PCIe replays and the energy.
    expect(cells[4]).toBe('—');
    expect(cells[5]).toBe('—');
    expect(cells[7]).toBe('—');
    expect(cells[8]).toBe('—');
    expect(within(footRow()).queryByText(/\/ 320 GB$/)).toBeNull();
  });

  it('omits the BMC power from the total when the BMC does not answer', async () => {
    mount(bent({ bmc: (series) => ({ ...series, points: [] }) }));
    await drawn();
    await waitFor(() => expect(within(footRow()).getByText(/^\d+ W$/)).toBeInTheDocument());
    expect(within(footRow()).queryByText(/\(BMC\)/)).toBeNull();
  });

  it('says why the GPUs could not be read, in place of the table and the charts', async () => {
    const source = bent();
    mount({ ...source, queryGpus: () => Promise.reject(new Error('Prometheus is down')) });
    expect(await screen.findByText('Could not read the GPUs')).toBeInTheDocument();
    expect(screen.getByText('Prometheus is down')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelectorAll('[data-gpu-metric]')).toHaveLength(0);
  });

  it('says why a chart could not be read', async () => {
    const source = bent();
    mount({
      ...source,
      queryGpuRange: (q: GpuRangeQuery) =>
        q.metric === 'gpuSmClock'
          ? Promise.reject(new Error('Prometheus is down'))
          : source.queryGpuRange(q),
    });
    await waitFor(() => expect(charts.size).toBe(5));
    const clock = within(card('gpuSmClock'));
    expect(await clock.findByText('Could not read this series')).toBeInTheDocument();
    expect(clock.getByText('Prometheus is down')).toBeInTheDocument();
  });

  it('keeps the table and the charts when their refresh fails, and says so on each', async () => {
    vi.useFakeTimers({ now: NOW });
    const source = bent();
    let broken = false;
    const down = () => Promise.reject(new Error('Prometheus does not answer.'));
    mount({
      ...source,
      queryGpus: (q) => (broken ? down() : source.queryGpus(q)),
      queryGpuRange: (q) => (broken ? down() : source.queryGpuRange(q)),
    });
    await act(async () => {});
    const lines = GPU_CHARTS.map((c) => chartOf(c.title).series);
    broken = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    const SAID = 'Could not refresh: Prometheus does not answer.';
    // One for the table, one per chart.
    expect(screen.getAllByText(SAID)).toHaveLength(7);
    expect(within(table()).getByText('GPU 3')).toBeInTheDocument();
    for (const { key } of GPU_CHARTS) {
      expect(within(card(key)).getByText(SAID)).toBeInTheDocument();
      expect(card(key)).toHaveTextContent(/min .* max /);
    }
    expect(GPU_CHARTS.map((c) => chartOf(c.title).series)).toEqual(lines);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("keeps the BMC's power in the total when its refresh alone fails, and says so", async () => {
    vi.useFakeTimers({ now: NOW });
    const source = bent(NO_LINES);
    let broken = false;
    mount({
      ...source,
      queryRange: (q) =>
        broken ? Promise.reject(new Error('Prometheus does not answer.')) : source.queryRange(q),
    });
    await act(async () => {});
    expect(footRow()).toHaveTextContent('BMC');
    broken = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(footRow()).toHaveTextContent('BMC');
    expect(screen.getByText('Could not refresh: Prometheus does not answer.')).toBeVisible();
  });

  it('shows the target of Open in Grafana in a toast', async () => {
    mount(bent(), undefined, undefined, undefined, createSimulatorSource().director);
    await drawn();
    fireEvent.click(screen.getByRole('button', { name: 'Open in Grafana' }));
    expect(toast).toHaveBeenCalledWith('Open in Grafana', {
      description: 'Would open http://mg1:3000/d/bb-node/node?var-host=g042',
    });
  });
});
