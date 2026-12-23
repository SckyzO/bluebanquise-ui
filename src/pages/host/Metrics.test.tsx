import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { Series } from '../../data/model';
import type { RangeQuery } from '../../data/range';
import type { DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostSeries } from '../../sim/metrics';
import { createWorld } from '../../sim/world';
import { Metrics } from './Metrics';
import { axisFloor, METRICS, rangeStats, warnBand } from './metrics';

/** The props each chart got, by its series' name (the metric's title). */
const charts = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    LineAreaChart: (props: ComponentProps<typeof actual.LineAreaChart>) => {
      charts.set(props.series[0]!.name, props);
      return <actual.LineAreaChart {...props} />;
    },
  };
});

/** The zone the charts are drawn in: the preference's by default, a test may pick one. */
const zone = vi.hoisted(() => ({ forced: null as string | null }));

vi.mock('../../app/time', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/time')>();
  return {
    ...actual,
    useTimeZone: () => {
      const preferred = actual.useTimeZone();
      return zone.forced ?? preferred;
    },
  };
});

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => {
  zone.forced = null;
  charts.clear();
  vi.clearAllMocks();
});

type ChartProps = {
  series: { name: string; data: number[] }[];
  min?: number;
  max?: number;
  referenceLines?: unknown;
  referenceBands?: unknown;
};
const chartOf = (title: string) => charts.get(title) as ChartProps;
const metricOf = (title: string) => METRICS.find((m) => m.title === title)!;
const TITLES = METRICS.map((m) => m.title);

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

// With a Director, the page is the demo's.
function mount(source: DataSource, host: string, url: string, paused = false, director?: Director) {
  const page = (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <Metrics host={host} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  return render(director ? <DirectorProvider director={director}>{page}</DirectorProvider> : page);
}

const card = (title: string) =>
  screen.getByRole('heading', { level: 3, name: title }).closest<HTMLElement>('[data-metric]')!;

/** Mounts c001's metrics and waits until each of the four series has drawn its chart. */
async function drawn(host = 'c001', world = createWorld(NOW + 1234)) {
  mount(createSimulatorSource(world), host, '/?range=30m');
  await waitFor(() => expect(charts.size).toBe(4));
}

describe('the host metrics', () => {
  it('draws a dashed warning line and its band on Memory and Temperature, none on Load and Power', async () => {
    await drawn();
    for (const [title, label] of [
      ['Memory used', 'warn above 85 %'],
      ['Temperature', 'warn above 80 °C'],
    ] as const) {
      const chart = chartOf(title);
      const metric = metricOf(title);
      expect(chart.referenceLines, title).toEqual([
        { value: metric.warnAbove, label, intent: 'warning', dashed: true },
      ]);
      expect(chart.referenceBands, title).toEqual([
        { ...warnBand(metric, chart.series[0]!.data)!, intent: 'warning' },
      ]);
    }
    for (const title of ['Load (1 min)', 'Power (BMC)']) {
      expect(chartOf(title).referenceLines, title).toBeUndefined();
      expect(chartOf(title).referenceBands, title).toBeUndefined();
    }
  });

  it('sets each axis: Memory from 0 to 100, the others from their floor up to the data', async () => {
    await drawn();
    for (const title of TITLES) {
      const chart = chartOf(title);
      const metric = metricOf(title);
      expect(chart.min, title).toBe(axisFloor(metric, chart.series[0]!.data));
      expect(chart.max, title).toBe(metric.max);
    }
    expect(chartOf('Memory used')).toMatchObject({ min: 0, max: 100 });
  });

  it('labels the time axis every round 5 minutes over 30 minutes; the tooltip keeps the full time', async () => {
    await drawn();
    for (const title of TITLES) {
      const chart = charts.get(title) as unknown as {
        categories: string[];
        xTicks: string[];
        formatXTick: (category: string) => string;
      };
      // Half an hour holds five or six round 5 minutes.
      expect(chart.xTicks.length, title).toBeGreaterThanOrEqual(5);
      for (const tick of chart.xTicks) {
        expect(chart.categories, title).toContain(tick);
        expect(chart.formatXTick(tick), title).toMatch(/^\d\d:\d[05]$/);
      }
      // The categories are what the tooltip writes: they keep their seconds.
      for (const category of chart.categories) expect(category).toMatch(/^\d\d:\d\d:\d\d$/);
    }
  });

  it('gives each point its own category across the change to winter time, ticks included', async () => {
    zone.forced = 'Europe/Paris';
    // 6 hours to 04:00 in Paris on 2026-10-25: 02:00 to 02:59 come in summer time, then in winter time.
    mount(
      createSimulatorSource(createWorld(Date.parse('2026-10-25T03:00:00Z'))),
      'c001',
      '/?range=6h'
    );
    await waitFor(() => expect(charts.size).toBe(4));
    const chart = charts.get('Load (1 min)') as unknown as {
      categories: string[];
      xTicks: string[];
      formatXTick: (category: string) => string;
    };
    expect(new Set(chart.categories).size).toBe(chart.categories.length);
    expect(chart.categories).toContain('02:30 GMT+2');
    expect(chart.categories).toContain('02:30 GMT+1');
    for (const tick of chart.xTicks) expect(chart.categories).toContain(tick);
    const labels = chart.xTicks.map(chart.formatXTick);
    expect(labels).toContain('03:00');
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("writes the min, the average and the max of the chart's points under each title", async () => {
    await drawn();
    for (const title of TITLES) {
      const metric = metricOf(title);
      const stats = rangeStats(chartOf(title).series[0]!.data)!;
      expect(card(title)).toHaveTextContent(
        `min ${metric.format(stats.min)} · avg ${metric.format(stats.avg)} · max ${metric.format(stats.max)}`
      );
    }
  });

  it('says the value in the warning colour above the threshold, and in none below or without one', async () => {
    // No host of the simulator uses more than 85 % of its memory at rest: c001's answers 92 %.
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const full = {
      ...source,
      queryRange: async (q: RangeQuery): Promise<Series> => {
        const series = await source.queryRange(q);
        if (q.metric !== 'memory') return series;
        return { ...series, points: series.points.map((p) => ({ ...p, v: 92 })) };
      },
    };
    mount(full as DataSource, 'c001', '/?range=30m');
    await waitFor(() => expect(charts.size).toBe(4));
    const value = (title: string) => card(title).querySelector('b')!;
    await waitFor(() => expect(value('Memory used')).toHaveAttribute('data-intent', 'warning'));
    expect(value('Load (1 min)')).not.toHaveAttribute('data-intent');
    // The colour alone says nothing to a screen reader: the value says it in words too.
    expect(value('Memory used')).toHaveTextContent('92 %, above the warning threshold');
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
  });

  it('writes no statistics line for a series it could not read', async () => {
    const source = createSimulatorSource(createWorld(NOW));
    const failing = {
      ...source,
      queryRange: () => Promise.reject(new Error('Prometheus is down')),
    };
    mount(failing as DataSource, 'c001', '/?range=30m');
    expect((await screen.findAllByText('Prometheus is down')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/^min /)).toBeNull();
  });

  it('shows the newest measured sample as the value at every range', async () => {
    // On the 5 s grid, so that the newest sample is a step of its own.
    const world = createWorld(NOW + 600_000);
    const host = world.hosts.find((h) => h.group.id === 'fn_login')!.inv.name;
    const newest = hostSeries(world, host, 'cpu').at(-1)![1];
    mount(createSimulatorSource(world), host, '/?range=7d');
    const value = card('Load (1 min)').querySelector('b')!;
    await screen.findByText(newest.toFixed(1), { selector: 'b' });
    expect(value).toHaveTextContent(newest.toFixed(1));
  });

  it('says "No sample" for a BMC that does not answer, whatever the range', async () => {
    mount(createSimulatorSource(createWorld(NOW + 1234)), 'c330', '/?range=30m');
    expect(await screen.findByText('No sample: the BMC does not answer')).toBeInTheDocument();
    expect(within(card('Power (BMC)')).getByText('—')).toBeInTheDocument();
  });

  it('keeps the curves of a host that has just died, and dates the last point they draw', async () => {
    zone.forced = 'UTC';
    const source = createSimulatorSource(createWorld(NOW));
    const died = NOW - 10 * 60_000;
    // Its series are stale: the last 30 s have no point, and the range stops where the host did.
    const queryRange: DataSource['queryRange'] = async (q) => {
      const series = await source.queryRange(q);
      return { ...series, points: series.points.filter((p) => p.t <= died) };
    };
    mount({ ...source, queryRange }, 'c001', '/?range=30m');
    await waitFor(() => expect(charts.size).toBe(4));
    for (const title of TITLES) {
      const own = within(card(title));
      expect(own.getByText('—', { selector: 'b' })).toBeInTheDocument();
      expect(own.getByText('last point 08:50:00 UTC')).toBeInTheDocument();
      expect(own.getByText(metricOf(title).empty)).toBeInTheDocument();
      expect(own.getByText(/^min .* avg .* max /)).toBeInTheDocument();
      expect(chartOf(title).series[0]!.data.length, title).toBeGreaterThan(100);
    }
    expect(screen.queryByText('now')).toBeNull();
  });

  it('says why it has no value when that question alone fails, beside the curve', async () => {
    const source = createSimulatorSource(createWorld(NOW));
    const queryRange: DataSource['queryRange'] = (q) =>
      q.end - q.start === 30_000
        ? Promise.reject(new Error('Prometheus does not answer.'))
        : source.queryRange(q);
    mount({ ...source, queryRange }, 'c001', '/?range=30m');
    await waitFor(() => expect(charts.size).toBe(4));
    for (const title of TITLES) {
      const own = within(card(title));
      expect(own.getByText('—', { selector: 'b' })).toBeInTheDocument();
      expect(own.getByText('Could not refresh: Prometheus does not answer.')).toBeInTheDocument();
      expect(own.getByText(/^min .* avg .* max /)).toBeInTheDocument();
    }
    expect(screen.queryByText('now')).toBeNull();
  });

  it('says once why neither the value nor the curve could be read', async () => {
    const source = createSimulatorSource(createWorld(NOW));
    const queryRange = () => Promise.reject(new Error('Prometheus is down'));
    mount({ ...source, queryRange }, 'c001', '/?range=30m');
    expect(await screen.findAllByText('Prometheus is down')).toHaveLength(4);
    expect(screen.queryByText(/Could not refresh/)).toBeNull();
    expect(screen.queryByText('now')).toBeNull();
  });

  it('names the end of a paused chart rather than "now"', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const live = mount(source, 'c001', '/?range=30m');
    await screen.findAllByText('now');
    live.unmount();
    mount(source, 'c001', '/?range=30m', true);
    await screen.findAllByText(/^\d\d:\d\d$/);
    expect(screen.queryByText('now')).toBeNull();
  });

  it('names no time on a paused card whose first answer has not come, rather than "now"', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const silent = { ...source, queryRange: () => new Promise<Series>(() => {}) };
    mount(silent as DataSource, 'c001', '/?range=30m', true);
    for (const title of TITLES) {
      // The card is there, with no value yet, and no time beside it.
      expect(within(card(title)).getByText('—', { selector: 'b' })).toBeInTheDocument();
      expect(within(card(title)).queryByText('now'), title).toBeNull();
    }
  });

  it('says why a series could not be read', async () => {
    const source = createSimulatorSource(createWorld(NOW));
    const failing = {
      ...source,
      queryRange: () => Promise.reject(new Error('Prometheus is down')),
    };
    mount(failing as DataSource, 'c001', '/?range=30m');
    expect((await screen.findAllByText('Prometheus is down')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  });

  it.each([
    ['chart', (rangeMs: number) => rangeMs > 30_000],
    ['value', (rangeMs: number) => rangeMs === 30_000],
  ])(
    'keeps the curve, its numbers and the value when a refresh of the %s fails',
    async (_, fails) => {
      vi.useFakeTimers({ now: NOW });
      try {
        const source = createSimulatorSource(createWorld(NOW));
        let broken = false;
        const queryRange: DataSource['queryRange'] = (q) =>
          broken && fails(q.end - q.start)
            ? Promise.reject(new Error('Prometheus does not answer.'))
            : source.queryRange(q);
        mount({ ...source, queryRange }, 'c001', '/?range=30m');
        await act(async () => {});
        const shown = () => TITLES.map((title) => chartOf(title).series[0]!.data);
        const values = () => TITLES.map((title) => card(title).querySelector('b')!.textContent);
        const before = { shown: shown(), values: values() };
        broken = true;
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        for (const title of TITLES) {
          const own = within(card(title));
          expect(own.getByText('Could not refresh: Prometheus does not answer.')).toBeVisible();
          expect(own.getByText(/^min .* avg .* max /)).toBeInTheDocument();
          expect(own.queryByText('Could not read this series')).toBeNull();
        }
        if (fails(30_000)) expect(values()).toEqual(before.values);
        else expect(shown()).toEqual(before.shown);
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('gives the time of a value that could not be refreshed rather than "now"', async () => {
    vi.useFakeTimers({ now: NOW });
    zone.forced = 'UTC';
    try {
      const source = createSimulatorSource(createWorld(NOW));
      let broken = false;
      const queryRange: DataSource['queryRange'] = (q) =>
        broken ? Promise.reject(new Error('down')) : source.queryRange(q);
      mount({ ...source, queryRange }, 'c001', '/?range=30m');
      await act(async () => {});
      expect(screen.getAllByText('now')).toHaveLength(4);
      broken = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
      expect(screen.queryByText('now')).toBeNull();
      expect(screen.getAllByText('09:00 UTC')).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the generated-history note sits right after the Metrics title, as an info mark', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const { now } = source.getSnapshot();
    const director = {
      measuredSince: () => now - 10 * 60_000,
      runStart: () => 0,
      subscribe: () => () => {},
    } as unknown as Director;
    render(
      <DirectorProvider director={director}>
        <DataSourceProvider source={source}>
          <MemoryRouter initialEntries={['/?range=30m']}>
            <Metrics host="c001" paused={false} />
          </MemoryRouter>
        </DataSourceProvider>
      </DirectorProvider>
    );
    const note = await screen.findByRole('button', { name: /generated history/ });
    const title = screen.getByRole('heading', { name: 'Metrics', level: 2 });
    expect(title.nextElementSibling).toContainElement(note);
    expect(within(note).queryByText('?')).toBeNull();
    expect(note).toHaveAccessibleName(/^Before \d\d:\d\d: generated history \(demo\)$/);
  });

  it('asks each series over the chosen range, and its value over the last 30 s', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const queryRange = vi.fn(source.queryRange);
    mount({ ...source, queryRange } as DataSource, 'c017', '/?range=6h');
    expect(
      screen.getByText('Prometheus, last 6 hours · min, average and max over the range')
    ).toBeInTheDocument();
    // Each chart is named with its range, and its time axis is the 6 hours'.
    expect(await screen.findByLabelText('Load (1 min), last 6 hours')).toBeInTheDocument();
    const asked = queryRange.mock.calls.map(([q]) => q);
    const charted = asked.filter((q) => q.end - q.start === 6 * 3_600_000);
    expect(charted.map((q) => q.metric).sort()).toEqual(['cpu', 'memory', 'powerW', 'temperature']);
    for (const q of charted) expect(q).toMatchObject({ host: 'c017', stepMs: 60_000 });
    const values = asked.filter((q) => q.end - q.start === 30_000);
    expect(values.map((q) => q.metric).sort()).toEqual(['cpu', 'memory', 'powerW', 'temperature']);
    for (const q of values) expect(q).toMatchObject({ host: 'c017', stepMs: 5000 });
  });

  it('shows the target of Open in Grafana in a toast', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    mount(source, 'c001', '/?range=30m', false, source.director);
    fireEvent.click(await screen.findByRole('button', { name: 'Open in Grafana' }));
    expect(toast).toHaveBeenCalledWith('Open in Grafana', {
      description: 'Would open http://mg1:3000/d/bb-node/node?var-host=c001',
    });
  });
});
