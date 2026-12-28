import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { MetricTiles } from './MetricTiles';

const intents = vi.hoisted(() => new Map<string, string | undefined>());
const surfaces = vi.hoisted(() => new Map<string, string | undefined>());
const lines = vi.hoisted(() => new Map<string, unknown>());
const listed = vi.hoisted(() => new Map<string, boolean | undefined>());
const tooltips = vi.hoisted(() => new Map<string, (v: number) => string>());
const buckets = vi.hoisted(() => new Map<string, number | undefined>());
const scales = vi.hoisted(() => new Map<string, { min?: number; max?: number }>());

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    Sparkline: (props: React.ComponentProps<typeof actual.Sparkline>) => {
      lines.set(props.label ?? '', props.referenceLines);
      listed.set(props.label ?? '', props.referenceLinesInTooltip);
      tooltips.set(props.label ?? '', props.formatValue!);
      scales.set(props.label ?? '', { min: props.min, max: props.max });
      buckets.set(props.label ?? '', props.buckets);
      return <actual.Sparkline {...props} />;
    },
  };
});

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-react')>();
  return {
    ...actual,
    KpiCard: (props: React.ComponentProps<typeof actual.KpiCard>) => {
      intents.set(props.label, props.intent);
      surfaces.set(props.label, props.variant);
      return <actual.KpiCard {...props} />;
    },
  };
});

const AT_REST: Record<string, number> = { cpu: 1e6, memory: 93, temperature: 75, powerW: 500 };
const VALUES = vi.hoisted(() => ({}) as Record<string, number>);

/** `noValue`: the question of the value has never answered. */
const failure = vi.hoisted(() => ({ message: null as string | null, noValue: false }));

vi.mock('../../data/useRangeQuery', () => ({
  CURRENT_RANGE_MS: 60_000,
  useRangeQuery: (key: string, _host: string, rangeMs: number) => ({
    series: failure.noValue && rangeMs === 60_000 ? null : { points: [{ t: 0, v: VALUES[key] }] },
    error: failure.noValue && rangeMs !== 60_000 ? null : failure.message,
    start: 0,
    since: null,
    end: 1,
  }),
}));

beforeEach(() => {
  Object.assign(VALUES, AT_REST);
});

const simulator = createSimulatorSource(createWorld(Date.UTC(2026, 11, 14, 9, 0, 0)));

/** mg1's tiles, once the coverage of its rules has answered. */
async function tiles(over: Partial<DataSource> = {}) {
  render(
    <DataSourceProvider source={{ ...simulator, ...over }}>
      <MemoryRouter initialEntries={['/hosts/mg1']}>
        <MetricTiles host="mg1" paused={false} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  await act(async () => {});
}

describe('MetricTiles tone', () => {
  it('warns on Memory above its warning threshold, and stays neutral at it or with none', async () => {
    await tiles();
    expect(screen.getByText('Memory used')).toBeInTheDocument();
    expect(intents.get('Memory used')).toBe('warning');
    expect(intents.get('Temperature')).toBe('neutral');
    expect(intents.get('Load (1 min)')).toBe('neutral');
    expect(intents.get('Power (BMC)')).toBe('neutral');
    // The surface of the tile takes the colour too, as the system tiles do.
    expect(surfaces.get('Memory used')).toBe('tinted');
    expect(surfaces.get('Temperature')).toBe('outline');
  });

  it('turns red above the critical threshold, and says so', async () => {
    VALUES.memory = 97;
    await tiles();
    expect(intents.get('Memory used')).toBe('danger');
    expect(screen.getByText('97 %')).toHaveTextContent('97 %, above the critical threshold');
  });
});

describe('MetricTiles, for a screen reader', () => {
  it('says that a value is above its threshold, after it, and nothing at it or with none', async () => {
    await tiles();
    // Memory's alone: Temperature is at its threshold, the two others have none.
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
    expect(screen.getByText('93 %')).toHaveTextContent('93 %, above the warning threshold');
  });
});

describe('MetricTiles threshold lines', () => {
  it('draws both thresholds of the rules on Memory and Temperature, dashed, none on the others', async () => {
    await tiles();
    expect(lines.get('Memory used')).toEqual([
      { value: 90, name: 'Warning', intent: 'warning', dashed: true },
      { value: 95, name: 'Critical', intent: 'danger', dashed: true },
    ]);
    expect(lines.get('Temperature')).toEqual([
      { value: 75, name: 'Warning', intent: 'warning', dashed: true },
      { value: 85, name: 'Critical', intent: 'danger', dashed: true },
    ]);
    expect(lines.get('Load (1 min)')).toEqual([]);
    expect(lines.get('Power (BMC)')).toEqual([]);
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
    await tiles({ rules: { ...simulator.rules, get: () => rules } });
    expect(listed.get('Memory used')).toBe(true);
    expect(tooltips.get('Memory used')!(93.4)).toBe('93 %');
    expect(tooltips.get('Memory used')!(90)).toBe('90 %');
    expect(listed.get('Temperature')).toBe(true);
    expect(tooltips.get('Temperature')!(82.4)).toBe('82 °C');
    expect(tooltips.get('Temperature')!(82.5)).toBe('82.5 °C');
    expect(tooltips.get('Load (1 min)')!(2.14)).toBe('2.1');
  });

  it("reads each tile on its tile's scale, widened to hold its highest line", async () => {
    await tiles();
    expect(scales.get('Memory used')).toEqual({ min: 0, max: 100 });
    expect(scales.get('Temperature')).toEqual({ min: 20, max: 90 });
    expect(scales.get('Load (1 min)')).toEqual({});
    const hotter = simulator.rules
      .get()
      .data!.map((r) =>
        r.condition?.value === 85 ? { ...r, condition: { ...r.condition, value: 95 } } : r
      );
    const rules = { data: hotter, at: 0, failure: null };
    await tiles({ rules: { ...simulator.rules, get: () => rules } });
    expect(scales.get('Temperature')).toEqual({ min: 20, max: 95 });
  });

  it('averages each line into 30 points, so that it reads as a trend', async () => {
    await tiles();
    expect(buckets.size).toBeGreaterThanOrEqual(4);
    expect([...new Set(buckets.values())]).toEqual([30]);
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
    await tiles({ rules: { ...simulator.rules, get: () => rules } });
    expect(intents.get('Memory used')).toBe('neutral');
    expect(lines.get('Memory used')).toEqual([]);
    expect(tooltips.get('Memory used')!(93)).toBe('93 %');
    expect(screen.queryByText(/threshold|warning|critical/i)).toBeNull();
  });
});

describe('MetricTiles, when a refresh fails', () => {
  it('keeps each value and its line, and says so', async () => {
    failure.message = 'Prometheus does not answer.';
    try {
      await tiles();
      expect(screen.getAllByText('Could not refresh: Prometheus does not answer.')).toHaveLength(4);
      expect(screen.getByText('93 %')).toBeInTheDocument();
      expect(screen.getByLabelText(/^Memory used, /)).toBeInTheDocument();
      // The thresholds of the tile stay beside it.
      expect(screen.getByText('warning 90 %, critical 95 %')).toBeInTheDocument();
      expect(screen.queryByText('Could not read this series')).toBeNull();
    } finally {
      failure.message = null;
    }
  });

  it('says why a tile has no value when that question alone fails', async () => {
    Object.assign(failure, { message: 'Prometheus does not answer.', noValue: true });
    try {
      await tiles();
      expect(screen.getAllByText('—')).toHaveLength(4);
      expect(screen.getAllByText('Prometheus does not answer.')).toHaveLength(4);
    } finally {
      Object.assign(failure, { message: null, noValue: false });
    }
  });
});
