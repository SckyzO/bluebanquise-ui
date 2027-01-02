import type { LineAreaChartProps } from '@sckyzo/cosmos-charts';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { MetricsCard } from './MetricsCard';

/** How many times a chart was drawn. */
const draws = vi.hoisted(() => ({ count: 0 }));
/** What the chart named so was last given. */
const charts = vi.hoisted(() => new Map<string, LineAreaChartProps>());

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    LineAreaChart: (props: LineAreaChartProps) => {
      draws.count += 1;
      charts.set(props.series[0]!.name, props);
      return <actual.LineAreaChart {...props} />;
    },
  };
});

const AT_REST: Record<string, number> = { cpu: 1e6, memory: 93, temperature: 75, powerW: 500 };
const VALUES = vi.hoisted(() => ({}) as Record<string, number>);

/** `noValue`, `noCurve`: the question of the value, or of the curve, has never answered. */
const failure = vi.hoisted(() => ({
  message: null as string | null,
  noValue: false,
  noCurve: false,
}));

/** The same series as long as the value is the same, as a query keeps its last answer. */
const answers = vi.hoisted(() => new Map<string, { points: { t: number; v: number }[] }>());
const seriesOf = (key: string) => {
  const id = `${key} ${VALUES[key]}`;
  if (!answers.has(id)) answers.set(id, { points: [{ t: 0, v: VALUES[key]! }] });
  return answers.get(id)!;
};

vi.mock('../../data/useRangeQuery', () => ({
  CURRENT_RANGE_MS: 60_000,
  useRangeQuery: (key: string, _host: string, rangeMs: number) => ({
    series: (rangeMs === 60_000 ? failure.noValue : failure.noCurve) ? null : seriesOf(key),
    error: failure.noValue && !failure.noCurve && rangeMs !== 60_000 ? null : failure.message,
    start: 0,
    since: null,
    end: 1,
  }),
}));

beforeEach(() => {
  charts.clear();
  Object.assign(VALUES, AT_REST);
});

const simulator = createSimulatorSource(createWorld(Date.UTC(2026, 11, 14, 9, 0, 0)));

/** mg1's card, once the coverage of its rules has answered. */
async function card(over: Partial<DataSource> = {}) {
  const source = { ...simulator, ...over };
  const page = () => (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={['/hosts/mg1']}>
        <MetricsCard host="mg1" paused={false} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  const { rerender } = render(page());
  await act(async () => {});
  return { again: () => rerender(page()) };
}

const intentOf = (value: string) =>
  screen.getByText(value, { exact: false, selector: '[data-intent]' }).getAttribute('data-intent');

describe('the value of a metric', () => {
  it('warns on Memory above its warning threshold, and has no colour at it or with none', async () => {
    await card();
    expect(intentOf('93 %')).toBe('warning');
    // Temperature is at its threshold, the two others have none.
    expect(screen.getAllByText(/./, { selector: '[data-intent]' })).toHaveLength(1);
    // In words too, for a screen reader.
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
    expect(screen.getByText('93 %')).toHaveTextContent('93 %, above the warning threshold');
  });

  it('turns red above the critical threshold, and says so', async () => {
    VALUES.memory = 97;
    await card();
    expect(intentOf('97 %')).toBe('danger');
    expect(screen.getByText('97 %')).toHaveTextContent('97 %, above the critical threshold');
  });
});

describe('the chart of a metric', () => {
  it('is drawn again when its own points change, and not with the page or another metric', async () => {
    const { again } = await card();
    draws.count = 0;
    again();
    expect(draws.count).toBe(0);
    VALUES.memory = 50;
    again();
    expect(draws.count).toBe(1);
  });

  it('draws both thresholds of the rules on Memory and Temperature, dashed, none on the others', async () => {
    await card();
    expect([...charts.keys()]).toEqual([
      'Load (1 min)',
      'Memory used',
      'Temperature',
      'Power (BMC)',
    ]);
    expect(charts.get('Memory used')!.referenceLines).toMatchObject([
      { value: 90, name: 'Warning', intent: 'warning', dashed: true },
      { value: 95, name: 'Critical', intent: 'danger', dashed: true },
    ]);
    expect(charts.get('Temperature')!.referenceLines).toMatchObject([
      { value: 75, name: 'Warning', intent: 'warning', dashed: true },
      { value: 85, name: 'Critical', intent: 'danger', dashed: true },
    ]);
    expect(charts.get('Load (1 min)')!.referenceLines).toEqual([]);
    expect(charts.get('Power (BMC)')!.referenceLines).toEqual([]);
    expect(screen.getByText('warning 90 %, critical 95 %')).toBeInTheDocument();
    expect(screen.getByText('warning 75 °C, critical 85 °C')).toBeInTheDocument();
  });

  it('lists the thresholds under the value on hover, with their own decimals', async () => {
    const decimals = simulator.rules
      .get()
      .data!.map((r) =>
        r.condition?.value === 85 ? { ...r, condition: { ...r.condition, value: 82.5 } } : r
      );
    const rules = { data: decimals, at: 0, failure: null };
    await card({ rules: { ...simulator.rules, get: () => rules } });
    expect(charts.get('Memory used')!.referenceLinesInTooltip).toBe(true);
    expect(charts.get('Memory used')!.formatValue!(93.4)).toBe('93 %');
    expect(charts.get('Temperature')!.formatValue!(82.4)).toBe('82 °C');
    expect(charts.get('Temperature')!.formatValue!(82.5)).toBe('82.5 °C');
    expect(charts.get('Load (1 min)')!.formatValue!(2.14)).toBe('2.1');
  });

  it('has the curve alone, with no colour and no text, while the rules are unknown', async () => {
    const failure = {
      kind: 'down' as const,
      message: 'down',
      since: 0,
      count: 3,
      refusedLogin: false,
    };
    const rules = { data: null, at: null, failure };
    await card({ rules: { ...simulator.rules, get: () => rules } });
    expect(screen.queryAllByText(/./, { selector: '[data-intent]' })).toEqual([]);
    expect(charts.get('Memory used')!.referenceLines).toEqual([]);
    expect(charts.get('Memory used')!.formatValue!(93)).toBe('93 %');
    expect(screen.queryByText(/threshold|warning|critical/i)).toBeNull();
  });
});

describe('the Metrics card, when a refresh fails', () => {
  it('keeps each value and its chart, and says so', async () => {
    failure.message = 'Prometheus does not answer.';
    try {
      await card();
      expect(screen.getAllByText('Could not refresh: Prometheus does not answer.')).toHaveLength(4);
      expect(screen.getByText('93 %')).toBeInTheDocument();
      expect(screen.getByLabelText(/^Memory used, /)).toBeInTheDocument();
      // The thresholds stay beside it.
      expect(screen.getByText('warning 90 %, critical 95 %')).toBeInTheDocument();
      expect(screen.queryByText('Could not read this series')).toBeNull();
    } finally {
      failure.message = null;
    }
  });

  it('says why in two lines at most when nothing has ever answered, the whole text as a title', async () => {
    const message = `found duplicate series for the match group ${'{instance="mg1"} '.repeat(30)}`;
    Object.assign(failure, { message, noValue: true, noCurve: true });
    try {
      await card();
      const errors = screen.getAllByText(/^Could not read this series: found duplicate series/);
      expect(errors).toHaveLength(4);
      for (const error of errors) {
        expect(error).toHaveClass('line-clamp-2');
        expect(error).toHaveAttribute('title', `Could not read this series: ${message}`);
      }
      expect(screen.queryByLabelText(/^Memory used, /)).toBeNull();
    } finally {
      Object.assign(failure, { message: null, noValue: false, noCurve: false });
    }
  });

  it('says why a metric has no value when that question alone fails', async () => {
    Object.assign(failure, { message: 'Prometheus does not answer.', noValue: true });
    try {
      await card();
      expect(screen.getAllByText('—')).toHaveLength(4);
      expect(screen.getAllByText('Could not refresh: Prometheus does not answer.')).toHaveLength(4);
      // The curves answered: they stay.
      expect(screen.getByLabelText(/^Memory used, /)).toBeInTheDocument();
    } finally {
      Object.assign(failure, { message: null, noValue: false });
    }
  });
});
