import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { createSimulatorSource } from '../../sim';
import { PowerChart } from './PowerChart';

// The simulator, with the range queries spied on.
function spied() {
  const source = createSimulatorSource();
  const queryRange = vi.fn(source.queryRange);
  return { source: { ...source, queryRange } as DataSource, queryRange };
}

function mount(source: DataSource, url: string, director: Pick<Director, 'runStart'> | null) {
  const chart = (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <PowerChart paused={false} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  return render(
    director === null ? (
      chart
    ) : (
      <DirectorProvider director={director as Director}>{chart}</DirectorProvider>
    )
  );
}

describe('the power chart', () => {
  it('follows the range', async () => {
    const { source, queryRange } = spied();
    mount(source, '/?range=6h', null);
    expect(
      await screen.findByText(/Sum of the BMC readings in Prometheus, last 6 hours/)
    ).toBeInTheDocument();
    expect(queryRange).toHaveBeenCalledWith(
      expect.objectContaining({ metric: 'clusterPowerW', stepMs: 60_000 })
    );
    const [{ start, end }] = queryRange.mock.calls[0];
    expect(end - start).toBe(6 * 3_600_000);
    expect(await screen.findByLabelText(/Cluster power over the last 6 hours/)).toBeInTheDocument();
  });

  it('shows the note only when the range reaches before the run, and only with a Director', async () => {
    const { source, queryRange } = spied();
    const { now } = source.getSnapshot();
    const runStart = () => now - 10 * 60_000;
    const note = /^Before \d\d:\d\d: generated history \(demo\)$/;

    // 5 minutes starts after the run began: no note.
    const short = mount(source, '/?range=5m', { runStart });
    await vi.waitFor(() => expect(queryRange).toHaveBeenCalled());
    await screen.findByText(/last 5 minutes/);
    expect(screen.queryByRole('img', { name: note })).toBeNull();
    short.unmount();

    // 30 minutes starts before it.
    const long = mount(source, '/?range=30m', { runStart });
    expect(await screen.findByRole('img', { name: note })).toBeInTheDocument();
    long.unmount();

    // The same range without the simulator's Director: no note.
    queryRange.mockClear();
    mount(source, '/?range=30m', null);
    await vi.waitFor(() => expect(queryRange).toHaveBeenCalled());
    await screen.findByText(/last 30 minutes/);
    expect(screen.queryByRole('img', { name: note })).toBeNull();
  });
});
