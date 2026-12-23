import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { MetricTiles } from './MetricTiles';

const intents = vi.hoisted(() => new Map<string, string | undefined>());
const lines = vi.hoisted(() => new Map<string, unknown>());
const scales = vi.hoisted(() => new Map<string, { min?: number; max?: number }>());

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    Sparkline: (props: React.ComponentProps<typeof actual.Sparkline>) => {
      lines.set(props.label ?? '', props.referenceLines);
      scales.set(props.label ?? '', { min: props.min, max: props.max });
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
      return <actual.KpiCard {...props} />;
    },
  };
});

const VALUES: Record<string, number> = { cpu: 1e6, memory: 90, temperature: 80, powerW: 500 };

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

describe('MetricTiles tone', () => {
  it('warns on Memory above its threshold, and stays neutral at it or with none', () => {
    render(
      <MemoryRouter initialEntries={['/hosts/c001']}>
        <MetricTiles host="c001" paused={false} />
      </MemoryRouter>
    );
    expect(screen.getByText('Memory used')).toBeInTheDocument();
    expect(intents.get('Memory used')).toBe('warning');
    expect(intents.get('Temperature')).toBe('neutral');
    expect(intents.get('Load (1 min)')).toBe('neutral');
    expect(intents.get('Power (BMC)')).toBe('neutral');
  });
});

describe('MetricTiles, for a screen reader', () => {
  it('says that a value is above its threshold, after it, and nothing at it or with none', () => {
    render(
      <MemoryRouter initialEntries={['/hosts/c001']}>
        <MetricTiles host="c001" paused={false} />
      </MemoryRouter>
    );
    // Memory's alone: Temperature is at its threshold, the two others have none.
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
    expect(screen.getByText('90 %')).toHaveTextContent('90 %, above the warning threshold');
  });
});

describe('MetricTiles threshold lines', () => {
  it('draws a dashed warning line at 85 % on Memory and 80 °C on Temperature, none without a threshold', () => {
    render(
      <MemoryRouter initialEntries={['/hosts/c001']}>
        <MetricTiles host="c001" paused={false} />
      </MemoryRouter>
    );
    expect(lines.get('Memory used')).toEqual([{ value: 85, intent: 'warning', dashed: true }]);
    expect(lines.get('Temperature')).toEqual([{ value: 80, intent: 'warning', dashed: true }]);
    // Drawn, with no line.
    expect(lines.has('Load (1 min)')).toBe(true);
    expect(lines.get('Load (1 min)')).toBeUndefined();
    expect(lines.has('Power (BMC)')).toBe(true);
    expect(lines.get('Power (BMC)')).toBeUndefined();
  });

  it("reads each tile on its tile's scale, which holds its threshold", () => {
    render(
      <MemoryRouter initialEntries={['/hosts/c001']}>
        <MetricTiles host="c001" paused={false} />
      </MemoryRouter>
    );
    expect(scales.get('Memory used')).toEqual({ min: 0, max: 100 });
    expect(scales.get('Temperature')).toEqual({ min: 20, max: 90 });
    expect(scales.get('Load (1 min)')).toEqual({});
  });
});

describe('MetricTiles, when a refresh fails', () => {
  it('keeps each value and its line, and says so', () => {
    failure.message = 'Prometheus does not answer.';
    try {
      render(
        <MemoryRouter initialEntries={['/hosts/c001']}>
          <MetricTiles host="c001" paused={false} />
        </MemoryRouter>
      );
      expect(screen.getAllByText('Could not refresh: Prometheus does not answer.')).toHaveLength(4);
      expect(screen.getByText('90 %')).toBeInTheDocument();
      expect(screen.getByLabelText(/^Memory used, /)).toBeInTheDocument();
      // The threshold of the tile stays beside it.
      expect(screen.getByText('warn above 85 %')).toBeInTheDocument();
      expect(screen.queryByText('Could not read this series')).toBeNull();
    } finally {
      failure.message = null;
    }
  });

  it('says why a tile has no value when that question alone fails', () => {
    Object.assign(failure, { message: 'Prometheus does not answer.', noValue: true });
    try {
      render(
        <MemoryRouter initialEntries={['/hosts/c001']}>
          <MetricTiles host="c001" paused={false} />
        </MemoryRouter>
      );
      expect(screen.getAllByText('—')).toHaveLength(4);
      expect(screen.getAllByText('Prometheus does not answer.')).toHaveLength(4);
    } finally {
      Object.assign(failure, { message: null, noValue: false });
    }
  });
});
