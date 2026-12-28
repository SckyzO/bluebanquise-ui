import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { Link, MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { LoginRefused } from '../../app/session';
import type { AlertRule, ReadFailure, Series, Snapshot } from '../../data/model';
import type { DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostSeries } from '../../sim/metrics';
import { createWorld } from '../../sim/world';
import { Metrics } from './Metrics';
import { axisFloor, METRICS, rangeStats } from './metrics';

// The page follows the simulator: 2 minutes of its 488 hosts take 1.4 s alone, and passed Vitest's
// 5 s once in a whole run.
const CLUSTER_RUN_TIMEOUT = 30_000;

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
  referenceLinesInTooltip?: boolean;
  formatValue?: (v: number) => string;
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
  it('sets each axis: Memory from 0 to 100, the others from their floor up to the data', async () => {
    await drawn();
    for (const title of TITLES) {
      const chart = chartOf(title);
      const metric = metricOf(title);
      expect(chart.min, title).toBe(
        axisFloor(metric, chart.series[0]!.data, title === 'Temperature' ? [75, 85] : [])
      );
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

  it(
    'gives the time of a value that could not be refreshed rather than "now"',
    async () => {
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
    },
    CLUSTER_RUN_TIMEOUT
  );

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

const MINUTE = 60_000;
const DOWN: ReadFailure = {
  kind: 'down',
  message: 'Prometheus does not answer.',
  since: NOW,
  count: 1,
  refusedLogin: false,
};
const UNKNOWN = 'Thresholds unknown: Prometheus did not give its rules';
const NO_THRESHOLD = 'No alert threshold to draw for this host';
const WITH_LINES = ['Memory used', 'Temperature'];

type RulesPart = ReturnType<DataSource['rules']['get']>;

/**
 * The simulator at rest: a test moves its rules, its snapshot and its series by hand. `level` is the
 * value of every point of the memory.
 */
function driven() {
  const sim = createSimulatorSource(createWorld(NOW));
  const listeners = new Set<() => void>();
  const tell = () => act(async () => listeners.forEach((listener) => listener()));
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const demo = sim.rules.get();
  let part: RulesPart = demo;
  let snapshot = sim.getSnapshot();
  const now = { level: null as number | null };
  const queryCovered = vi.fn(sim.queryCovered);
  const queryRange = vi.fn(async (q: Parameters<DataSource['queryRange']>[0]): Promise<Series> => {
    const series = await sim.queryRange(q);
    if (q.metric !== 'memory' || now.level === null) return series;
    return { ...series, points: series.points.map((p) => ({ ...p, v: now.level! })) };
  });
  const source: DataSource = {
    ...sim,
    subscribe,
    getSnapshot: () => snapshot,
    rules: { subscribe, get: () => part, refresh: () => {} },
    queryCovered,
    queryRange,
  };
  return {
    source,
    demo: demo.data!,
    now,
    queryCovered,
    queryRange,
    /** Before the page opens; `read` tells it. */
    rules: (next: RulesPart) => (part = next),
    read(next: RulesPart) {
      part = next;
      return tell();
    },
    snapshot: () => snapshot,
    publish(over: Partial<Snapshot>) {
      snapshot = { ...snapshot, ...over };
      return tell();
    },
  };
}
const answered = (data: AlertRule[], at = NOW): RulesPart => ({ data, at, failure: null });

/**
 * Lets every answer on its way come. The tests of the thresholds never poll: a busy machine can
 * outlast `waitFor`.
 */
const settled = () => act(async () => {});

/**
 * The page of a host, which a test takes to another one, pauses, or opens over 6 hours. Each step
 * ends once what it asked has answered.
 */
async function open(source: DataSource, host: string, url = '/?range=30m') {
  const page = (host: string, paused: boolean) => (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <Link to="/?range=6h">over 6 hours</Link>
        <Metrics host={host} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  const view = render(page(host, false));
  await settled();
  return {
    show(next: string, paused = false) {
      view.rerender(page(next, paused));
      return settled();
    },
    over6Hours() {
      fireEvent.click(screen.getByRole('link', { name: 'over 6 hours' }));
      return settled();
    },
  };
}

/** What the card says of the rules, at the right of the min, the average and the max. */
const beside = (title: string) => {
  const [stats, note, ...more] = card(title).querySelectorAll('p');
  expect(more).toEqual([]);
  expect(stats?.textContent ?? 'min').toMatch(/^min/);
  return note?.textContent ?? null;
};
const value = (title: string) => card(title).querySelector('b')!;
const linesOf = (title: string) =>
  (chartOf(title).referenceLines as { value: number }[]).map((l) => l.value);

describe('the thresholds of the alert rules', () => {
  it(
    'draws both on mg1, and says the pending alert, then the firing one',
    async () => {
      vi.useFakeTimers({ now: NOW });
      try {
        await open(createSimulatorSource(createWorld(NOW)), 'mg1');
        const memory = within(card('Memory used'));
        expect(memory.getByText('warning 90 %')).toBeVisible();
        expect(memory.getByText('critical 95 %')).toBeVisible();
        // No label on the lines: 90 and 95 are too close for two, and the legend names them.
        expect(chartOf('Memory used').referenceLines).toEqual([
          { value: 90, name: 'Warning', intent: 'warning', dashed: true },
          { value: 95, name: 'Critical', intent: 'danger', dashed: true },
        ]);
        expect(chartOf('Memory used').referenceLinesInTooltip).toBe(true);
        expect(chartOf('Memory used').referenceBands).toEqual([
          { from: 90, to: 95, intent: 'warning' },
          { from: 95, to: 100, intent: 'danger' },
        ]);
        expect(value('Memory used')).toHaveAttribute('data-intent', 'warning');
        expect(value('Memory used')).toHaveClass('text-amber-700');
        // The colour alone says nothing to a screen reader: the value says it in words too.
        expect(value('Memory used')).toHaveTextContent('93 %, above the warning threshold');
        expect(memory.getByText(', above the warning threshold')).toHaveClass('sr-only');
        expect(beside('Memory used')).toBe('Pending HostOutOfMemory, warning, fires in 2 min');
        await act(async () => {
          await vi.advanceTimersByTimeAsync(96_000);
        });
        expect(beside('Memory used')).toMatch(/^Firing HostOutOfMemory, warning, for /);
      } finally {
        vi.useRealTimers();
      }
    },
    CLUSTER_RUN_TIMEOUT
  );

  it('draws none on the Memory of a compute node, and two on its Temperature', async () => {
    const { source, queryCovered } = driven();
    await open(source, 'c001');
    expect(charts.size).toBe(4);
    expect(beside('Memory used')).toBe(NO_THRESHOLD);
    expect(within(card('Memory used')).queryByRole('link')).toBeNull();
    expect(within(card('Memory used')).queryByText(/^(warning|critical) /)).toBeNull();
    expect(linesOf('Memory used')).toEqual([]);
    expect(chartOf('Memory used').referenceBands).toEqual([]);
    expect(within(card('Temperature')).getByText('warning 75 °C')).toBeVisible();
    expect(within(card('Temperature')).getByText('critical 85 °C')).toBeVisible();
    expect(linesOf('Temperature')).toEqual([75, 85]);
    expect(chartOf('Temperature').referenceBands).toEqual([
      { from: 75, to: 85, intent: 'warning' },
      { from: 85, to: 90, intent: 'danger' },
    ]);
    expect(beside('Temperature')).toBe('HostPhysicalComponentTooHot fires after 15 min above');
    // Load and Power have no line, no text, and ask nothing.
    for (const title of ['Load (1 min)', 'Power (BMC)']) {
      expect(linesOf(title), title).toEqual([]);
      expect(beside(title), title).toBeNull();
    }
    expect(queryCovered).toHaveBeenCalledTimes(2);
  });

  it("links the rule's name to its row in the Rules tab", async () => {
    await open(driven().source, 'mg1');
    const link = within(card('Memory used')).getByRole('link', { name: 'HostOutOfMemory' });
    expect(link).toHaveAttribute('href', '/alerts?tab=rules&q=HostOutOfMemory');
  });

  it('colours the value in red above the critical threshold, and says so', async () => {
    const { source, now } = driven();
    now.level = 97;
    await open(source, 'mg1');
    expect(value('Memory used')).toHaveAttribute('data-intent', 'danger');
    expect(value('Memory used')).toHaveClass('text-red-700', 'dark:text-red-400');
    expect(value('Memory used')).toHaveTextContent('97 %, above the critical threshold');
  });

  it('draws one line, one band and one name for one severity', async () => {
    const { source, rules, demo } = driven();
    rules(answered(demo.filter((r) => r.severity === 'critical')));
    await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([95]);
    expect(chartOf('Memory used').referenceBands).toEqual([
      { from: 95, to: 100, intent: 'danger' },
    ]);
    expect(within(card('Memory used')).getByText('critical 95 %')).toBeVisible();
    expect(within(card('Memory used')).queryByText(/^warning /)).toBeNull();
    expect(value('Memory used')).not.toHaveAttribute('data-intent');
  });

  it('says that the thresholds are unknown when the rules never answered, and colours nothing', async () => {
    const { source, rules, now, queryCovered } = driven();
    now.level = 97;
    rules({ data: null, at: null, failure: DOWN });
    await open(source, 'mg1');
    expect(screen.getByText('97 %')).toBeInTheDocument();
    for (const title of WITH_LINES) {
      expect(beside(title), title).toBe(UNKNOWN);
      expect(linesOf(title), title).toEqual([]);
    }
    expect(value('Memory used')).not.toHaveAttribute('data-intent');
    expect(beside('Load (1 min)')).toBeNull();
    expect(queryCovered).not.toHaveBeenCalled();
  });

  it('says nothing before the rules and the coverage have answered', async () => {
    const { source, rules, read, demo, queryCovered } = driven();
    rules({ data: null, at: null, failure: null });
    let resolve = (_: ReadonlySet<string>) => {};
    const answer = new Promise<ReadonlySet<string>>((r) => (resolve = r));
    queryCovered.mockReturnValue(answer);
    await open(source, 'c001');
    expect(charts.size).toBe(4);
    for (const title of WITH_LINES) expect(beside(title), title).toBeNull();
    await read(answered(demo));
    expect(queryCovered).toHaveBeenCalledTimes(2);
    for (const title of WITH_LINES) expect(beside(title), title).toBeNull();
    await act(async () => resolve(new Set()));
    for (const title of WITH_LINES) expect(beside(title), title).toBe(NO_THRESHOLD);
  });

  it('drops an answer for a host the page has left', async () => {
    const { source, queryCovered } = driven();
    const sim = queryCovered.getMockImplementation()!;
    let release = () => {};
    const signals: AbortSignal[] = [];
    queryCovered.mockImplementation((q) => {
      if (q.host !== 'mg1') return sim(q);
      signals.push(q.signal!);
      return new Promise((resolve) => {
        const before = release;
        release = () => {
          before();
          resolve(sim(q));
        };
      });
    });
    const { show } = await open(source, 'mg1');
    expect(signals).toHaveLength(2);
    await show('c001');
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    expect(beside('Memory used')).toBe(NO_THRESHOLD);
    await act(async () => release());
    expect(beside('Memory used')).toBe(NO_THRESHOLD);
    expect(linesOf('Memory used')).toEqual([]);
  });

  it('asks the coverage again for another range', async () => {
    const { source, queryCovered } = driven();
    const { over6Hours } = await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([90, 95]);
    expect(queryCovered.mock.calls.map(([q]) => q.rangeMs)).toEqual([30 * MINUTE, 30 * MINUTE]);
    await over6Hours();
    expect(queryCovered).toHaveBeenCalledTimes(4);
    for (const [q] of queryCovered.mock.calls.slice(2)) {
      expect(q).toMatchObject({ host: 'mg1', rangeMs: 360 * MINUTE, end: NOW });
    }
  });

  it('moves the lines with the numbers of the next read, and asks nothing for the same selectors', async () => {
    const { source, read, demo, queryCovered } = driven();
    await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([90, 95]);
    const lower = demo.map((r) =>
      r.name === 'HostOutOfMemory'
        ? { ...r, condition: { ...r.condition!, value: r.condition!.value + 2.5 } }
        : r
    );
    await read(answered(lower, NOW + MINUTE));
    expect(linesOf('Memory used')).toEqual([87.5, 92.5]);
    // Written with its decimals: "93 %" would be the value.
    expect(within(card('Memory used')).getByText('critical 92.5 %')).toBeVisible();
    // The tooltip writes the lines with the chart's own format.
    expect(chartOf('Memory used').formatValue!(92.5)).toBe('92.5 %');
    expect(chartOf('Memory used').formatValue!(92.4)).toBe('92 %');
    expect(queryCovered).toHaveBeenCalledTimes(2);
  });

  it('keeps the lines when the rules answered, then failed', async () => {
    const { source, read, demo } = driven();
    await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([90, 95]);
    await read({ data: demo, at: NOW, failure: DOWN });
    expect(linesOf('Memory used')).toEqual([90, 95]);
    expect(beside('Memory used')).toMatch(/^Pending HostOutOfMemory/);
  });

  it('says that the thresholds are unknown when the coverage failed, until the next read of the rules', async () => {
    const { source, read, demo, queryCovered, publish } = driven();
    const sim = queryCovered.getMockImplementation()!;
    let broken = true;
    queryCovered.mockImplementation((q) =>
      broken && q.lines[0]!.metric === 'memory' ? Promise.reject(new Error('down')) : sim(q)
    );
    await open(source, 'mg1');
    expect(beside('Memory used')).toBe(UNKNOWN);
    // That chart alone.
    expect(linesOf('Temperature')).toEqual([75, 85]);
    // Not asked at each snapshot, and a second failure waits for the read after it.
    await publish({ now: NOW + 1000 });
    expect(queryCovered).toHaveBeenCalledTimes(2);
    await read(answered(demo, NOW + MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(3);
    expect(beside('Memory used')).toBe(UNKNOWN);
    broken = false;
    await publish({ now: NOW + MINUTE + 1000 });
    expect(queryCovered).toHaveBeenCalledTimes(3);
    await read(answered(demo, NOW + 2 * MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(4);
    expect(linesOf('Memory used')).toEqual([90, 95]);
    expect(beside('Memory used')).toMatch(/^Pending HostOutOfMemory/);
  });

  it('asks again for a rule that covers no host yet, and keeps its text meanwhile', async () => {
    const { source, read, demo, queryCovered, publish } = driven();
    const sim = queryCovered.getMockImplementation()!;
    // The host is back before Prometheus has recorded the series of the rule.
    let memory: typeof sim = async () => new Set();
    queryCovered.mockImplementation((q) => (q.lines[0]!.metric === 'memory' ? memory(q) : sim(q)));
    await open(source, 'mg1');
    expect(beside('Memory used')).toBe(NO_THRESHOLD);
    await publish({ now: NOW + 1000 });
    expect(queryCovered).toHaveBeenCalledTimes(2);

    let release = () => {};
    memory = (q) => new Promise((resolve) => (release = () => resolve(sim(q))));
    await read(answered(demo, NOW + MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(3);
    expect(beside('Memory used')).toBe(NO_THRESHOLD);
    // One question at a time.
    await read(answered(demo, NOW + 2 * MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(3);
    await act(async () => release());
    expect(linesOf('Memory used')).toEqual([90, 95]);
    expect(beside('Memory used')).toMatch(/^Pending HostOutOfMemory/);
  });

  it('asks again for the selector not covered yet alone, and keeps the line of the other', async () => {
    const { source, rules, read, demo, queryCovered } = driven();
    const used = 'instance:node_memory_used:percent';
    const two = demo.map((r): AlertRule =>
      r.name === 'HostOutOfMemory' && r.severity === 'critical'
        ? { ...r, condition: { measure: used, op: '>', value: 95 } }
        : r
    );
    rules(answered(two));
    const sim = queryCovered.getMockImplementation()!;
    let critical = async (): Promise<string[]> => [];
    queryCovered.mockImplementation(async (q) => {
      if (q.lines[0]!.metric !== 'memory') return sim(q);
      const others = q.lines.map((l) => l.selector).filter((selector) => selector !== used);
      const asksUsed = others.length < q.lines.length;
      return new Set([...others, ...(asksUsed ? await critical() : [])]);
    });
    await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([90]);
    const text = beside('Memory used');
    expect(text).toMatch(/^Pending HostOutOfMemory/);

    critical = () => Promise.reject(new Error('down'));
    queryCovered.mockClear();
    await read(answered(two, NOW + MINUTE));
    const asked = () => queryCovered.mock.calls.map(([q]) => q.lines.map((l) => l.selector));
    expect(asked()).toEqual([[used]]);
    expect(linesOf('Memory used')).toEqual([90]);
    expect(beside('Memory used')).toBe(text);

    critical = async () => [used];
    await read(answered(two, NOW + 2 * MINUTE));
    expect(asked()).toEqual([[used], [used]]);
    expect(linesOf('Memory used')).toEqual([90, 95]);
    await read(answered(two, NOW + 3 * MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(2);
  });

  it('asks nothing at the next reads of the rules once they all cover the host', async () => {
    const { source, read, demo, queryCovered } = driven();
    await open(source, 'mg1');
    expect(linesOf('Memory used')).toEqual([90, 95]);
    for (const minutes of [1, 2]) await read(answered(demo, NOW + minutes * MINUTE));
    expect(queryCovered).toHaveBeenCalledTimes(2);
    expect(linesOf('Memory used')).toEqual([90, 95]);
  });

  it('asks again on pause for the same instant', async () => {
    const { source, read, demo, queryCovered, publish } = driven();
    queryCovered.mockResolvedValue(new Set());
    const { show } = await open(source, 'mg1');
    await show('mg1', true);
    queryCovered.mockClear();
    await publish({ now: NOW + 5 * MINUTE });
    await read(answered(demo, NOW + 5 * MINUTE));
    expect(queryCovered.mock.calls.map(([q]) => q.end)).toEqual([NOW, NOW]);
  });

  it('says nothing of a coverage the server refused with the login: the banner does', async () => {
    const { source, queryCovered } = driven();
    queryCovered.mockRejectedValue(new LoginRefused());
    await open(source, 'mg1');
    expect(queryCovered).toHaveBeenCalledTimes(2);
    await act(async () => {});
    for (const title of WITH_LINES) expect(beside(title), title).toBeNull();
  });

  it("says that the alert state is unknown once Prometheus's alerts are stale", async () => {
    const { source, publish, snapshot } = driven();
    await open(source, 'mg1');
    const quiet = 'HostPhysicalComponentTooHot fires after 15 min above';
    expect(beside('Temperature')).toBe(quiet);
    const { prometheus } = snapshot().sources;
    await publish({ now: NOW + 3 * prometheus.refresh! * 1000 + 1000 });
    expect(beside('Temperature')).toBe(`${quiet}, alert state unknown`);
  });

  it('says nothing of the rules on a host with no sample, and draws its lines once it is back', async () => {
    vi.useFakeTimers({ now: NOW });
    try {
      const { source, queryRange, queryCovered } = driven();
      const sim = queryRange.getMockImplementation()!;
      let points = (all: Series['points']) => all.slice(0, 0);
      queryRange.mockImplementation(async (q) => {
        const series = await sim(q);
        return { ...series, points: points(series.points) };
      });
      await open(source, 'mg1');
      expect(card('Memory used')).toHaveTextContent('Memory used—nowNo sample');
      expect(queryCovered).not.toHaveBeenCalled();
      points = (all) => all;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(linesOf('Memory used')).toEqual([90, 95]);
      expect(beside('Memory used')).toMatch(/^Pending HostOutOfMemory/);
      // It dies: its curve stays with its lines, and the card says "No sample" alone.
      points = (all) => all.filter((p) => p.t < NOW - MINUTE);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(linesOf('Memory used')).toEqual([90, 95]);
      expect(card('Memory used')).toHaveTextContent(/max \d+ %No sample\d\d:/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts down over 24 hours, whose chart is asked again every 4 minutes only', async () => {
    const { source, publish, queryRange } = driven();
    await open(source, 'mg1', '/?range=24h');
    expect(beside('Memory used')).toMatch(/fires in 2 min$/);
    const asked = queryRange.mock.calls.length;
    await publish({ now: NOW + 50_000 });
    expect(beside('Memory used')).toMatch(/fires in 1 min$/);
    expect(queryRange).toHaveBeenCalledTimes(asked);
  });

  it('keeps its text on pause, whatever starts then, and shows it on resume', async () => {
    const { source, publish, read, demo, snapshot, queryCovered } = driven();
    const { show, over6Hours } = await open(source, 'mg1');
    const pending = 'Pending HostOutOfMemory, warning, fires in 2 min';
    expect(beside('Memory used')).toBe(pending);
    await show('mg1', true);
    const { ruleAlerts, sources } = snapshot();
    const later = NOW + 5 * MINUTE;
    await publish({
      now: later,
      sources: { ...sources, prometheus: { ...sources.prometheus, asOf: later } },
      ruleAlerts: [
        ...ruleAlerts.map((a) => ({ ...a, state: 'firing' as const })),
        {
          name: 'HostPhysicalComponentTooHot',
          severity: 'critical',
          host: 'mg1',
          state: 'firing',
          activeAt: NOW - 11 * MINUTE,
          keepFiringSince: null,
          ignored: false,
          labels: {},
        },
      ],
    });
    await read(answered(demo.filter((r) => r.severity === 'critical')));
    const frozen = () => {
      expect(beside('Memory used')).toBe(pending);
      expect(beside('Temperature')).toBe('HostPhysicalComponentTooHot fires after 15 min above');
      expect(linesOf('Memory used')).toEqual([90, 95]);
    };
    frozen();
    // A range picked while paused is drawn up to the same instant, and so is its text.
    charts.clear();
    queryCovered.mockClear();
    await over6Hours();
    expect(charts.size).toBe(4);
    frozen();
    // Prometheus is asked which rules cover the host then, not 5 minutes later, as the clock says.
    expect(queryCovered.mock.calls.map(([q]) => q.end)).toEqual([NOW, NOW]);
    await read(answered(demo));
    await show('mg1', false);
    expect(beside('Memory used')).toMatch(/^Firing HostOutOfMemory, warning, for 3 min/);
    expect(beside('Temperature')).toBe('Firing HostPhysicalComponentTooHot, critical, for 1 min');
  });

  it('holds the first rules that answer during a pause, until its end', async () => {
    const { source, rules, read, demo } = driven();
    rules({ data: null, at: null, failure: null });
    const { show } = await open(source, 'mg1');
    expect(charts.size).toBe(4);
    await show('mg1', true);
    await read(answered(demo));
    expect(linesOf('Memory used')).toEqual([90, 95]);
    await read(answered(demo.filter((r) => r.severity === 'critical')));
    expect(linesOf('Memory used')).toEqual([90, 95]);
    await show('mg1', false);
    expect(linesOf('Memory used')).toEqual([95]);
  });

  it('says that the site ignores an alert, with no colour of its own', async () => {
    const { source, publish, snapshot } = driven();
    await open(source, 'mg1');
    await publish({ ruleAlerts: snapshot().ruleAlerts.map((a) => ({ ...a, ignored: true })) });
    expect(beside('Memory used')).toBe('Ignored by BBUI HostOutOfMemory, warning, fires in 2 min');
    const { className } = within(card('Memory used')).getByText('Ignored by BBUI');
    await publish({ ruleAlerts: snapshot().ruleAlerts.map((a) => ({ ...a, ignored: false })) });
    // Neutral, as "Pending" is.
    expect(within(card('Memory used')).getByText('Pending')).toHaveClass(className, {
      exact: true,
    });
  });

  it('reads the alerts of this host alone', async () => {
    const { source } = driven();
    await open(source, 'mg2');
    expect(beside('Memory used')).toBe('HostOutOfMemory fires after 5 min above');
  });
});
