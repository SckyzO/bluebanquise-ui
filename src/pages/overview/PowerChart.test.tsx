import { LineAreaChart } from '@sckyzo/cosmos-charts';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { DirectorProvider } from '../../app/directorContext';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { createSimulatorSource } from '../../sim';
import { clusterSeries } from '../../sim/metrics';
import { createWorld } from '../../sim/world';
import { PowerChart } from './PowerChart';
import { useTile } from './useTile';

// The chart as the Overview mounts it: with the tile of the cluster power.
function Chart() {
  return <PowerChart tile={useTile('clusterPower', false, 1 / 1000)} />;
}

vi.mock('@sckyzo/cosmos-charts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sckyzo/cosmos-charts')>();
  return { ...actual, LineAreaChart: vi.fn(actual.LineAreaChart) };
});

// The simulator, with the range queries spied on.
function spied() {
  const source = createSimulatorSource();
  const queryRange = vi.fn(source.queryRange);
  return { source: { ...source, queryRange } as DataSource, queryRange };
}

function mount(
  source: DataSource,
  url: string,
  director: Pick<Director, 'measuredSince' | 'runStart' | 'subscribe'> | null
) {
  const chart = (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <Chart />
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
  it('titles the time axis "Time (UTC)" in UTC only', async () => {
    const chart = (times: 'local' | 'utc') => (
      <DataSourceProvider source={createSimulatorSource()}>
        <PreferencesContext
          value={{
            preferences: { ...DEFAULT_PREFERENCES, times },
            setPreference: () => {},
            appearance: DEFAULT_APPEARANCE,
            setAppearance: () => {},
          }}
        >
          <MemoryRouter>
            <Chart />
          </MemoryRouter>
        </PreferencesContext>
      </DataSourceProvider>
    );
    const xTitle = () => vi.mocked(LineAreaChart).mock.lastCall?.[0].xTitle;
    const utc = render(chart('utc'));
    await screen.findByLabelText(/Cluster power over the/);
    expect(xTitle()).toBe('Time (UTC)');
    utc.unmount();
    vi.mocked(LineAreaChart).mockClear();
    render(chart('local'));
    await screen.findByLabelText(/Cluster power over the/);
    expect(xTitle()).toBeUndefined();
  });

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
    const fake = (since: number) => ({
      measuredSince: () => since,
      runStart: () => 0,
      subscribe: () => () => {},
    });
    // The history line is the end of the help of the expression.
    const note = /Before \d\d:\d\d: generated history \(demo\)$/;

    // 5 minutes starts after the run began: no note.
    const short = mount(source, '/?range=5m', fake(now - 10 * 60_000));
    await vi.waitFor(() => expect(queryRange).toHaveBeenCalled());
    await screen.findByText(/last 5 minutes/);
    expect(screen.queryByRole('button', { name: note })).toBeNull();
    short.unmount();

    // 30 minutes starts before it.
    const long = mount(source, '/?range=30m', fake(now - 10 * 60_000));
    expect(await screen.findByRole('button', { name: note })).toBeInTheDocument();
    long.unmount();

    // The note says where the measured history of the series starts, wherever that is: the
    // clock is past the end of the ring when it is not the run start.
    const aged = mount(source, '/?range=30m', fake(now - 20 * 60_000));
    const since = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now - 20 * 60_000);
    expect(
      await screen.findByRole('button', {
        name: new RegExp(`Before ${since}: generated history \\(demo\\)$`),
      })
    ).toBeInTheDocument();
    aged.unmount();

    // The window starts at the start of the measured history, not before it: no note.
    const edge = mount(source, '/?range=15m', fake(now - 15 * 60_000));
    await screen.findByText(/last 15 minutes/);
    expect(screen.queryByRole('button', { name: note })).toBeNull();
    edge.unmount();

    // The same range without the simulator's Director: no note.
    queryRange.mockClear();
    mount(source, '/?range=30m', null);
    await vi.waitFor(() => expect(queryRange).toHaveBeenCalled());
    await screen.findByText(/last 30 minutes/);
    expect(screen.queryByRole('button', { name: note })).toBeNull();
  });

  it('shows the newest sample as the headline at every range', async () => {
    // On the 5 s grid, off the 7-day grid: a 7-day step ends well before the newest sample.
    const world = createWorld(Date.UTC(2026, 11, 14, 9) + 600_000);
    const newest = clusterSeries(world, 'clusterPowerW').at(-1)![1] / 1000;
    mount(createSimulatorSource(world), '/?range=7d', null);
    expect(
      await screen.findByText(
        (_, el) => el?.tagName === 'P' && el.textContent === `${newest.toFixed(1)} kW`
      )
    ).toBeInTheDocument();
  });

  it('says why the chart could not be read', async () => {
    const source = createSimulatorSource();
    const failing = {
      ...source,
      queryRange: () => Promise.reject(new Error('Prometheus is down')),
    };
    mount(failing as DataSource, '/?range=30m', null);
    expect(await screen.findByText('Prometheus is down')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('keeps the series when only the headline query fails, and says why there is no number', async () => {
    const source = createSimulatorSource();
    // Only the headline's question (the last 30 s) fails: the series answers.
    const rejected = vi.fn();
    const failing = {
      ...source,
      queryRange: (q: Parameters<DataSource['queryRange']>[0]) => {
        if (q.end - q.start > 30_000) return source.queryRange(q);
        rejected();
        return Promise.reject(new Error('The headline query failed'));
      },
    };
    mount(failing as DataSource, '/?range=30m', null);
    // The headline's answer is in (a failure) once the series is drawn, and the series stays.
    await screen.findByLabelText(/Cluster power over the/);
    await vi.waitFor(() => expect(rejected).toHaveBeenCalled());
    expect(screen.getByLabelText(/Cluster power over the/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      await screen.findByText('Could not read the power now: The headline query failed')
    ).toBeInTheDocument();
  });

  it('shows the error of the failed series query', async () => {
    const source = createSimulatorSource();
    const failing = {
      ...source,
      queryRange: (q: Parameters<DataSource['queryRange']>[0]) =>
        q.end - q.start > 30_000
          ? Promise.reject(new Error('The series query failed'))
          : source.queryRange(q),
    };
    mount(failing as DataSource, '/?range=30m', null);
    expect(await screen.findByText('The series query failed')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it.each([
    ['series', (rangeMs: number) => rangeMs > 30_000],
    ['headline', (rangeMs: number) => rangeMs === 30_000],
  ])('keeps the curve and the headline when a refresh of the %s fails', async (_, fails) => {
    vi.useFakeTimers();
    try {
      const source = createSimulatorSource();
      let broken = false;
      const queryRange: DataSource['queryRange'] = (q) =>
        broken && fails(q.end - q.start)
          ? Promise.reject(new Error('Prometheus does not answer.'))
          : source.queryRange(q);
      mount({ ...source, queryRange }, '/?range=30m', null);
      await act(async () => {});
      expect(screen.queryByText(/Could not refresh/)).toBeNull();
      broken = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.getByText('Could not refresh: Prometheus does not answer.')).toBeVisible();
      expect(screen.getByLabelText(/Cluster power over the/)).toBeInTheDocument();
      expect(screen.queryByText('—')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      broken = false;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.queryByText(/Could not refresh/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
