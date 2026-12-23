// What the Overview draws again at each tick. A tick comes every second; redrawing the charts for
// each kept a slow machine busy from one tick to the next (#232).
import { LineAreaChart, Sparkline } from '@sckyzo/cosmos-charts';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { handTicked } from '../test-ticks';
import { Overview } from './Overview';

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return {
    ...actual,
    LineAreaChart: vi.fn(actual.LineAreaChart),
    Sparkline: vi.fn(actual.Sparkline),
  };
});

it('draws no chart again on a tick that brings no new point', async () => {
  const { source, tick } = handTicked(createSimulatorSource());
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
        <MemoryRouter>
          <Overview />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  for (const name of [/^CPU allocated, /, /^GPU allocated, /, /^Cluster power, /])
    await waitFor(() => expect(screen.getByRole('img', { name })).toBeInTheDocument());
  await waitFor(() => expect(screen.getByText('Power state')).toBeInTheDocument());
  vi.mocked(Sparkline).mockClear();
  vi.mocked(LineAreaChart).mockClear();

  // The page still follows the tick: the alert of a host fires, and the tile counts it.
  const firing = source.getSnapshot().alerts.filter((a) => a.state === 'firing').length;
  act(() =>
    tick((s) => ({
      ...s,
      alerts: s.alerts.map((a) => (a.state === 'firing' ? { ...a, state: 'silenced' } : a)),
    }))
  );
  expect(firing).toBeGreaterThan(0);
  expect(screen.getByText('View all 0')).toBeInTheDocument();
  expect(vi.mocked(Sparkline)).not.toHaveBeenCalled();
  expect(vi.mocked(LineAreaChart)).not.toHaveBeenCalled();
});
