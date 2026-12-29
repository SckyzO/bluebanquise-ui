// What the Overview draws again at each tick. A tick comes every second; redrawing the charts for
// each kept a slow machine busy from one tick to the next (#232).
import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { act, render, screen } from '@testing-library/react';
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
  return { ...actual, LineAreaChart: vi.fn(actual.LineAreaChart) };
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
  // An application once it has its curve, and the values beside the titles: every answer is in.
  await screen.findByRole('application', { name: /^Allocated by Slurm, / });
  await screen.findByRole('application', { name: /^Power, / });
  for (const value of [/^CPU \d+\.\d %$/, /^GPU \d+\.\d %$/, /^\d+\.\d kW$/])
    await screen.findByText(value);
  vi.mocked(LineAreaChart).mockClear();

  // The page still follows the tick: no alert fires any more, and the link of the alerts goes.
  const alerts = () => screen.queryByRole('link', { name: /alerts? fires?/ });
  expect(alerts()).toBeInTheDocument();
  act(() =>
    tick((s) => ({
      ...s,
      alerts: s.alerts.map((a) => (a.state === 'firing' ? { ...a, state: 'silenced' } : a)),
    }))
  );
  expect(alerts()).toBeNull();
  expect(vi.mocked(LineAreaChart)).not.toHaveBeenCalled();
});
