import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { MetricTiles } from './MetricTiles';

const intents = vi.hoisted(() => new Map<string, string | undefined>());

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

vi.mock('../../data/useRangeQuery', () => ({
  CURRENT_RANGE_MS: 60_000,
  useRangeQuery: (key: string) => ({
    series: { points: [{ t: 0, v: VALUES[key] }] },
    error: null,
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
