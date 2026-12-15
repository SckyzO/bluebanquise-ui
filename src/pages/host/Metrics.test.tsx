import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostSeries } from '../../sim/metrics';
import { createWorld } from '../../sim/world';
import { Metrics } from './Metrics';

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

function mount(source: DataSource, host: string, url: string, paused = false) {
  return render(
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <Metrics host={host} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
}

const card = (title: string) => screen.getByText(title).parentElement!.parentElement!;

describe('the host metrics', () => {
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

  it('names the end of a paused chart rather than "now"', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const live = mount(source, 'c001', '/?range=30m');
    await screen.findAllByText('now');
    live.unmount();
    mount(source, 'c001', '/?range=30m', true);
    await screen.findAllByText(/^\d\d:\d\d:\d\d$/);
    expect(screen.queryByText('now')).toBeNull();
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
});
