import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import type { HostGpu } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld, host } from '../../sim/world';
import { gpuColor } from './gpus';
import { GpusCard } from './GpusCard';

const NOW = Date.UTC(2026, 11, 21, 15, 19, 40);

/** The simulator on a fixed world, with its GPU answers recorded and bent by `bend`. */
function spied(world = createWorld(NOW), bend: (gpus: HostGpu[]) => HostGpu[] = (g) => g) {
  const source = createSimulatorSource(world);
  const queryGpus = vi.fn(async (q: { host: string; start: number; end: number }) =>
    bend(await source.queryGpus(q))
  );
  return { source: { ...source, queryGpus } as DataSource, queryGpus };
}

afterEach(() => vi.useRealTimers());

/** The card of `name` under its host's route, as the Overview mounts it; `pause` presses Pause. */
function mount(source: DataSource, name = 'g042') {
  const { inventory, supervision } = wholeDetail(source.hostDetail(name));
  const card = (paused: boolean) => (
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[`/hosts/${name}?range=6h`]}>
        <GpusCard host={name} inventory={inventory} config={supervision.config} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  const view = render(card(false));
  return { ...view, pause: () => view.rerender(card(true)) };
}

/** Waits until every GPU answer asked so far has been drawn. */
async function answered(queryGpus: ReturnType<typeof spied>['queryGpus']) {
  await waitFor(() => expect(queryGpus).toHaveBeenCalled());
  await act(async () => {
    await Promise.all(queryGpus.mock.results.map((r) => r.value as Promise<HostGpu[]>));
  });
}

const card = () => screen.getByRole('region', { name: 'GPUs' });
/** The line of GPU `n`. */
const lineOf = (n: number) =>
  within(card())
    .getAllByRole('listitem')
    .find((li) => within(li).queryByText(`GPU ${n}`) !== null)!;

describe('the GPUs card of the Overview', () => {
  it('shows one line per GPU of g042 and the link to the section', async () => {
    const { source, queryGpus } = spied();
    mount(source);
    await waitFor(() => expect(within(card()).getAllByRole('listitem')).toHaveLength(4));
    const gpus = (await queryGpus.mock.results[0]!.value) as HostGpu[];
    expect(gpus.map((g) => g.index)).toEqual([0, 1, 2, 3]);
    for (const g of gpus) {
      const line = within(lineOf(g.index));
      for (const text of [
        `${g.temperature!.toFixed(0)} °C`,
        `${g.utilization!.toFixed(0)} %`,
        `${(g.memoryUsedBytes! / 1e9).toFixed(0)} GB`,
        `${g.powerW!.toFixed(0)} W`,
        'no Xid',
      ]) {
        expect(line.getByText(text), `GPU ${g.index}: ${text}`).toBeInTheDocument();
      }
      // The square in the GPU's colour, just before its name.
      const name = line.getByText(`GPU ${g.index}`);
      expect((name.previousElementSibling as HTMLElement).style.backgroundColor).toBe(
        gpuColor(g.index)
      );
      expect(line.getByRole('progressbar', { name: `GPU ${g.index} utilization` })).toBeVisible();
      expect(line.getByRole('progressbar', { name: `GPU ${g.index} memory used` })).toBeVisible();
      // A healthy GPU: no colour on its name, its temperature or its power.
      expect(name).not.toHaveAttribute('data-intent');
      expect(line.getByText(`${g.temperature!.toFixed(0)} °C`)).not.toHaveAttribute('data-intent');
      expect(line.getByText(`${g.powerW!.toFixed(0)} W`)).not.toHaveAttribute('data-intent');
    }
    expect(within(card()).getByRole('heading', { level: 2, name: 'GPUs' })).toBeInTheDocument();
    expect(within(card()).getByRole('link', { name: 'GPUs' })).toHaveAttribute(
      'href',
      '/hosts/g042/gpus?range=6h'
    );
  });

  it('writes 4 × H100 · dcgm-exporter, now', async () => {
    mount(spied().source);
    expect(await screen.findByText('4 × H100 · dcgm-exporter, now')).toBeInTheDocument();
    expect(screen.queryByText(/: Xid/)).toBeNull();
  });

  it.each([4, 6, 8])('has a line for each of %i GPUs, tighter from five on', async (count) => {
    const { source } = spied(createWorld(NOW), (gpus) =>
      Array.from({ length: count }, (_, index) => ({ ...gpus[index % gpus.length]!, index }))
    );
    mount(source);
    await waitFor(() => expect(within(card()).getAllByRole('listitem')).toHaveLength(count));
    const lines = within(card()).getAllByRole('listitem');
    expect(lines.map((li) => within(li).getByText(/^GPU \d$/).textContent)).toEqual(
      Array.from({ length: count }, (_, n) => `GPU ${n}`)
    );
    expect(lines.map((li) => li.classList.contains('h-7'))).toEqual(
      Array.from({ length: count }, () => count > 4)
    );
  });

  it('writes the models the inventory lists in the head until the GPUs answer', async () => {
    mount({ ...spied().source, queryGpus: () => new Promise<HostGpu[]>(() => {}) });
    expect(await screen.findByText('4 × H100 · dcgm-exporter, now')).toBeInTheDocument();
    expect(within(card()).queryByRole('list')).toBeNull();
  });

  it('labels GPU 2: Xid 79', async () => {
    const world = createWorld(NOW);
    host(world, 'g042').xid[2] = 79;
    mount(spied(world).source);
    const label = await screen.findByText('GPU 2: Xid 79');
    // In the card's head, beside its meta, not in a line.
    expect(within(card()).getAllByRole('listitem')).toHaveLength(4);
    expect(label.closest('li')).toBeNull();
    expect(screen.getAllByText(/^GPU \d: Xid/)).toHaveLength(1);
    // GPU 2's line: the danger label, and its name and power in the danger colour.
    const line = within(lineOf(2));
    expect(line.getByText('Xid 79')).toBeInTheDocument();
    expect(line.queryByText('no Xid')).toBeNull();
    expect(line.getByText('GPU 2')).toHaveAttribute('data-intent', 'danger');
    expect(line.getByText(/^\d+ W$/)).toHaveAttribute('data-intent', 'danger');
    for (const n of [0, 1, 3]) {
      expect(within(lineOf(n)).getByText('no Xid')).toBeInTheDocument();
      expect(within(lineOf(n)).getByText(`GPU ${n}`)).not.toHaveAttribute('data-intent');
    }
  });

  it('labels each GPU with an Xid in the head', async () => {
    const world = createWorld(NOW);
    host(world, 'g042').xid[1] = 79;
    host(world, 'g042').xid[3] = 48;
    mount(spied(world).source);
    expect(await screen.findByText('GPU 1: Xid 79')).toBeInTheDocument();
    expect(screen.getByText('GPU 3: Xid 48')).toBeInTheDocument();
    expect(screen.getAllByText(/^GPU \d: Xid/)).toHaveLength(2);
  });

  it("keeps each GPU's colour when one is missing", async () => {
    const { source } = spied(createWorld(NOW), (gpus) => gpus.filter((g) => g.index !== 1));
    mount(source);
    await waitFor(() => expect(within(card()).getAllByRole('listitem')).toHaveLength(3));
    expect(within(card()).queryByText('GPU 1')).toBeNull();
    for (const n of [0, 2, 3]) {
      const name = within(lineOf(n)).getByText(`GPU ${n}`);
      expect((name.previousElementSibling as HTMLElement).style.backgroundColor).toBe(gpuColor(n));
    }
  });

  it('writes a temperature over the gpu_nvidia threshold in amber', async () => {
    // g042's probe fails above 85 °C.
    const { source } = spied(createWorld(NOW), (gpus) =>
      gpus.map((g) => (g.index === 1 ? { ...g, temperature: 86 } : g))
    );
    mount(source);
    const hot = await screen.findByText('86 °C');
    expect(hot).toHaveAttribute('data-intent', 'warning');
    // In words too, for a screen reader, and for GPU 1 alone.
    expect(hot).toHaveTextContent('86 °C, above the warning threshold');
    expect(screen.getByText(', above the warning threshold')).toHaveClass('sr-only');
    expect(within(lineOf(1)).getByText('GPU 1')).not.toHaveAttribute('data-intent');
  });

  it('says in one line that dcgm-exporter does not answer', async () => {
    const { source } = spied(createWorld(NOW), () => []);
    mount(source);
    expect(
      await screen.findByText('No answer from dcgm-exporter on g042: the GPUs have no numbers now.')
    ).toBeInTheDocument();
    expect(within(card()).queryByRole('list')).toBeNull();
  });

  it('says why the GPUs could not be read', async () => {
    const { source } = spied();
    mount({ ...source, queryGpus: () => Promise.reject(new Error('Prometheus is down')) });
    expect(await screen.findByText('Could not read the GPUs')).toBeInTheDocument();
    expect(screen.getByText('Prometheus is down')).toBeInTheDocument();
    expect(within(card()).queryByRole('list')).toBeNull();
  });

  it('keeps the GPUs when their refresh fails, and says so', async () => {
    vi.useFakeTimers({ now: NOW });
    const { source } = spied();
    let broken = false;
    mount({
      ...source,
      queryGpus: (q) =>
        broken ? Promise.reject(new Error('Prometheus does not answer.')) : source.queryGpus(q),
    });
    await act(async () => {});
    broken = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(within(card()).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Could not refresh: Prometheus does not answer.')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads the GPUs every 5 s, and once more at the end on screen when paused', async () => {
    vi.useFakeTimers();
    const { source: base, queryGpus } = spied();
    // The source's clock, moved by hand: it starts 10 s before the world's, so every question falls
    // in what the world has measured.
    let clock = NOW - 10_000;
    const { pause } = mount({
      ...base,
      getSnapshot: () => ({ ...base.getSnapshot(), now: clock }),
    });
    await act(async () => {});
    clock += 5000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(queryGpus.mock.calls.map(([q]) => q.end)).toEqual([NOW - 10_000, NOW - 5000]);
    // Paused 5 s later: read once more, at the end on screen, then no more.
    clock += 5000;
    pause();
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(queryGpus.mock.calls.map(([q]) => q.end)).toEqual([
      NOW - 10_000,
      NOW - 5000,
      NOW - 5000,
    ]);
  });

  it('is not on c017', async () => {
    const { source, queryGpus } = spied();
    const { container } = mount(source, 'c017');
    await answered(queryGpus);
    expect(queryGpus).toHaveBeenCalledWith(expect.objectContaining({ host: 'c017' }));
    expect(container).toBeEmptyDOMElement();
  });
});
