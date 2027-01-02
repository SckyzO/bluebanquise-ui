import { act, render, renderHook } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../../config';
import type { Snapshot } from '../../data/model';
import type { RangeMetric } from '../../data/range';
import type { DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { setWindowWidth } from '../../test-window';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { AllocatedProvider, useAllocated } from './allocated';
import { Kpis } from './Kpis';
import { AllocatedCard, LoadCard, PowerCard } from './LoadCard';
import { NowDataProvider } from './nowData';
import { OverviewChoicesProvider, useOverviewChoices } from './overviewChoices';

type Query = Parameters<DataSource['queryRange']>[0];

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const PACE = 15 * SECOND;
const isNumber = (q: Query) => q.end - q.start === 30 * SECOND;
const ofSlurm = (q: Query) => q.metric === 'cpuAllocRatio' || q.metric === 'gpuAllocRatio';
/** What a question that ends `s` seconds after the start answers: `s` percent. */
const at = (s: number) => NOW + s * SECOND;
const valueOf = (q: Query) => (q.end - NOW) / SECOND / 100;

/** A site asked every 15 s, whose Slurm may be `absent`. `on` answers in its place. */
function siteOf(on: (q: Query) => Promise<number | null> | undefined = () => undefined) {
  let snapshot = makeSnapshot({ now: NOW });
  const shape = (over: Partial<Snapshot>) => (snapshot = { ...snapshot, ...over });
  const { source } = fakeSource(snapshot);
  const listeners = new Set<() => void>();
  const queryRange = vi.fn(async (q: Query) => {
    const own = on(q);
    const v = own === undefined ? valueOf(q) : await own;
    return { name: q.metric, points: v === null ? [] : [{ t: q.end, v }] };
  });
  const site: DataSource = {
    ...source,
    refreshMs: () => PACE,
    queryRange,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => (snapshot.now === Date.now() ? snapshot : shape({ now: Date.now() })),
  };
  return {
    site,
    asked: () => queryRange.mock.calls.map(([q]) => q),
    clear: () => queryRange.mockClear(),
    publish: (over: Partial<Snapshot>) =>
      act(async () => {
        shape(over);
        for (const listener of listeners) listener();
      }),
  };
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function mount(site: DataSource, director: Pick<Director, 'measuredSince'> | null = null) {
  const Providers = nowWrapper(site);
  const wrapper = ({ children }: { children: ReactNode }) => {
    const page = (
      <OverviewChoicesProvider>
        <AllocatedProvider>{children}</AllocatedProvider>
      </OverviewChoicesProvider>
    );
    return (
      <Providers>
        {director === null ? (
          page
        ) : (
          <DirectorProvider director={director as Director}>{page}</DirectorProvider>
        )}
      </Providers>
    );
  };
  const pending: boolean[] = [];
  const { result } = renderHook(
    () => {
      const allocated = useAllocated();
      pending.push(allocated.cpu.now.pending);
      return allocated;
    },
    { wrapper }
  );
  return {
    pending,
    card: () => result.current.cpu.card,
    now: () => result.current.cpu.now,
    gpu: () => result.current.gpu,
    range: () => result.current,
    pause: (paused: boolean) => act(async () => result.current.onPaused(paused)),
  };
}

const ABSENT = {
  asOf: 0,
  refresh: null,
  failure: { kind: 'absent', message: '', since: NOW, count: 2, refusedLogin: false },
} as const;

beforeEach(() => {
  setWindowWidth(2560);
  localStorage.clear();
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the CPUs and the GPUs allocated', () => {
  it('are asked once for the tile and the cards, and the power too', async () => {
    const lines = '[["load","happened"],["allocated","power"]]';
    const { widgets } = DEFAULT_CONFIG.overview;
    keepChoice(OVERVIEW_CHOICE_KEYS.widgets, lines, JSON.stringify(widgets));
    const { site, asked, clear } = siteOf();
    const Providers = nowWrapper(site);
    render(
      <Providers>
        <NowDataProvider>
          <OverviewChoicesProvider>
            <AllocatedProvider>
              <Kpis />
              <LoadCard />
              <AllocatedCard />
              <PowerCard />
            </AllocatedProvider>
          </OverviewChoicesProvider>
        </NowDataProvider>
      </Providers>
    );
    await pass(SECOND);
    clear();
    await pass(60 * SECOND);
    expect(asked().filter(ofSlurm)).toHaveLength(16);
    // The curve and the number of the cards: no tile has it.
    expect(asked().filter((q) => q.metric === 'clusterPowerW')).toHaveLength(8);
  });

  it('stop on the card when it is paused, and not on the tile', async () => {
    const { site } = siteOf();
    const { card, now, pause } = mount(site);
    await pass(40 * SECOND);
    expect([card().last, now().last]).toEqual([30, 30]);
    await pause(true);
    expect(card().last).toBe(40);
    expect(card().points.at(-1)).toEqual({ t: at(40), v: 40 });
    await pass(60 * SECOND);
    expect(card().last).toBe(40);
    expect(card().points.at(-1)!.t).toBe(at(40));
    expect(now().last).toBe(90);
  });

  it('are of now on both once the card resumes, even if the next question fails', async () => {
    let broken = false;
    const { site } = siteOf(() => (broken ? Promise.reject(new Error('timeout')) : undefined));
    const { card, now, pause, pending } = mount(site);
    await pass(SECOND);
    pending.length = 0;
    await pause(true);
    await pass(HOUR);
    broken = true;
    await pause(false);
    expect([card().last, now().last]).toEqual([3600, 3600]);
    // The curve could not be asked again, and the card says so; the tile draws none.
    expect(card().refreshError).toBe('timeout');
    expect(now().refreshError).toBeNull();
    // The tile's question is the same all along.
    expect(new Set(pending)).toEqual(new Set([false]));
  });

  it('are live on a card added once the one that was paused has gone', async () => {
    const Providers = nowWrapper(siteOf().site);
    const { result } = renderHook(
      () => ({
        pause: useAllocated().pause,
        onPaused: useAllocated().onPaused,
        ...useOverviewChoices(),
      }),
      {
        wrapper: ({ children }) => (
          <Providers>
            <OverviewChoicesProvider>
              <AllocatedProvider>{children}</AllocatedProvider>
            </OverviewChoicesProvider>
          </Providers>
        ),
      }
    );
    await pass(SECOND);
    await act(async () => result.current.onPaused(true));
    // Another card that follows the same pause keeps it.
    await act(async () => result.current.set({ widgets: [['happened'], ['power']] }));
    expect(result.current.pause.paused).toBe(true);
    await act(async () => result.current.set({ widgets: [['happened']] }));
    await act(async () => result.current.set({ widgets: [['happened'], ['power']] }));
    expect(result.current.pause.paused).toBe(false);
  });

  it('hold at a pause what the card had, until its question is answered', async () => {
    let gate: Promise<null> | undefined;
    let refuse: (reason: Error) => void = () => {};
    const { site } = siteOf((q) => (gate !== undefined && isNumber(q) ? gate : undefined));
    const { card, now, pause } = mount(site);
    await pass(40 * SECOND);
    await pause(true);
    expect(card().last).toBe(40);
    await pause(false);
    await pass(HOUR);
    const live = now().last;
    expect(live).toBeGreaterThan(3600);
    // The second pause: its question is out, and so is the tile's next one.
    gate = new Promise((_, reject) => (refuse = reject));
    await pause(true);
    expect(card()).toMatchObject({ last: live, pending: false, refreshError: null });
    gate = undefined;
    await act(async () => refuse(new Error('timeout')));
    expect(card()).toMatchObject({ last: live, refreshError: 'timeout', valueError: null });
    await pass(60 * SECOND);
    expect(now().last).toBeGreaterThan(live!);
    expect(card()).toMatchObject({ last: live, refreshError: 'timeout' });
  });

  it('do not hold the value of the world before a reset of the demo', async () => {
    let run = 1;
    const listeners = new Set<() => void>();
    const director = {
      measuredSince: () => null,
      runStart: () => run,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    let silent = false;
    const { site } = siteOf(() => (silent ? new Promise(() => {}) : undefined));
    const { card, pause, range } = mount(site, director as unknown as Director);
    await pass(SECOND);
    await pause(true);
    silent = true;
    await act(async () => {
      run = 2;
      listeners.forEach((listener) => listener());
    });
    expect(range().pause).toEqual({ paused: true, end: null });
    expect(card()).toMatchObject({ last: undefined, pending: true });
  });

  it('are absent for both on a site with no GPU, whatever the pause', async () => {
    const { site } = siteOf((q) =>
      q.metric === 'gpuAllocRatio' ? Promise.resolve(null) : undefined
    );
    const { gpu, pause, card } = mount(site);
    const absent = () => [gpu().card.absent, gpu().now.absent];
    await pass(SECOND);
    expect(absent()).toEqual([true, true]);
    await pause(true);
    expect(absent()).toEqual([true, true]);
    await pause(false);
    expect(absent()).toEqual([true, true]);
    expect(card().absent).toBe(false);
  });

  it('are not asked without Slurm, and are at once when it answers, on the same page', async () => {
    const mounted = vi.fn();
    function Page() {
      useEffect(() => mounted(), []);
      return null;
    }
    const { site, asked, publish } = siteOf();
    const { sources } = site.getSnapshot();
    await publish({ sources: { ...sources, slurm: { ...sources.slurm, ...ABSENT } } });
    const Providers = nowWrapper(site);
    render(
      <Providers>
        <OverviewChoicesProvider>
          <AllocatedProvider>
            <Page />
          </AllocatedProvider>
        </OverviewChoicesProvider>
      </Providers>
    );
    await pass(60 * SECOND);
    const metrics = () => new Set(asked().map((q): RangeMetric => q.metric));
    expect(metrics()).toEqual(new Set(['clusterPowerW']));
    await publish({ sources });
    expect(metrics()).toEqual(new Set(['clusterPowerW', 'cpuAllocRatio', 'gpuAllocRatio']));
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  const SLURM = ['cpuAllocRatio', 'gpuAllocRatio'];
  const POWER = ['clusterPowerW'];
  // The card, the tile, its look and the window, then what Prometheus is asked.
  it.each([
    ['load', true, 'bars', 2560, [...SLURM, ...POWER]],
    ['load', false, 'bars', 2560, [...SLURM, ...POWER]],
    ['allocated', false, 'bars', 2560, SLURM],
    ['power', false, 'bars', 2560, POWER],
    ['power', true, 'bars', 2560, [...SLURM, ...POWER]],
    [null, true, 'bars', 2560, SLURM],
    [null, false, 'bars', 2560, []],
    // A compact look has no such tile, except on a phone.
    [null, true, 'bars-compact', 2560, []],
    [null, true, 'bars-compact', 390, SLURM],
    ['load', true, 'bars-compact', 2560, [...SLURM, ...POWER]],
  ] as const)(
    'with the card: %s, the tile: %s, %s at %i px, are asked: %j',
    async (card, cpuGpuTile, tilesLook, px, metrics) => {
      setWindowWidth(px);
      const { site, asked } = siteOf();
      const Providers = nowWrapper(site);
      const overview: Config['overview'] = {
        ...{ ...DEFAULT_CONFIG.overview, cpuGpuTile, tilesLook },
        widgets: card ? [['happened'], [card]] : [['happened']],
      };
      render(
        <ConfigContext value={{ config: { ...DEFAULT_CONFIG, overview }, warning: null }}>
          <Providers>
            <OverviewChoicesProvider>
              <AllocatedProvider />
            </OverviewChoicesProvider>
          </Providers>
        </ConfigContext>
      );
      await pass(60 * SECOND);
      expect(new Set(asked().map((q) => q.metric))).toEqual(new Set(metrics));
    }
  );

  it.each([
    ['[["happened"]]', 0],
    ['[["happened"],["load"]]', 3],
    ['[["power","allocated"]]', 3],
  ])(
    'without the tile, follow the lines of the reader and not those of the site: %s',
    async (lines, n) => {
      const { cpuGpuTile, widgets } = DEFAULT_CONFIG.overview;
      keepChoice(OVERVIEW_CHOICE_KEYS.cpuGpuTile, 'false', `${cpuGpuTile}`);
      keepChoice(OVERVIEW_CHOICE_KEYS.widgets, lines, JSON.stringify(widgets));
      const { site, asked } = siteOf();
      mount(site);
      await pass(60 * SECOND);
      expect(new Set(asked().map((q) => q.metric)).size).toBe(n);
    }
  );
});
