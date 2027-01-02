import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../../app/preferencesContext';
import type { Role } from '../../app/role';
import { validateNodeMapStyle, type PresetId } from '../../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG, TILES_LOOKS, type Config } from '../../config';
import type { Alert, Host, InventoryHost, ReadState, Snapshot } from '../../data/model';
import { expand } from '../../data/nodeset';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { setWindowWidth } from '../../test-window';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeBoard,
  makeHost,
  makeHosts,
  makeSnapshot,
  playScenario,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper, storeSource } from '../operations/fixtures/source';
import { AllocatedProvider } from './allocated';
import { said, spokenOf, tile, tiles } from './fixtures/tiles';
import { Kpis } from './Kpis';
import { NowDataProvider } from './nowData';
import { OverviewChoicesProvider } from './overviewChoices';

// The seeded world at NOW, held there: only Date is faked, so the source finds no tick due.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  setWindowWidth(2560);
});
afterEach(() => {
  vi.useRealTimers();
});

const seeded = (role: Role = 'operator') => {
  const source = createSimulatorSource(createWorld(NOW));
  source.director.setIdentity({ user: 'jdoe', role });
  return source;
};

/** A source of one snapshot, whose Prometheus never answers. */
const sourceOf = (over: Partial<Snapshot>): DataSource => ({
  ...fakeSource(makeSnapshot(over)).source,
  refreshMs: () => 5000,
  queryRange: () => new Promise(() => {}),
});

function renderKpis(
  source: DataSource = seeded(),
  role: Role = 'operator',
  config: Config = DEFAULT_CONFIG
) {
  return render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <NowDataProvider>
          <AllocatedProvider>
            <Kpis />
          </AllocatedProvider>
        </NowDataProvider>
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(source, role) }
  );
}

/** A site whose config.json says `over` of its Overview. */
const siteOf = (over: Partial<Config['overview']>): Config => ({
  ...DEFAULT_CONFIG,
  overview: { ...DEFAULT_CONFIG.overview, ...over },
});

const ISSUES = 'Unassigned issues';
const ALERTS = 'Firing alerts';
const INFRASTRUCTURE = 'Infrastructure OK';
const COMPUTE = 'Compute in production';
const JOBS = 'Jobs running';
const ALLOCATED = 'CPU and GPU allocated';
const LABELS = [ISSUES, ALERTS, INFRASTRUCTURE, COMPUTE, JOBS, ALLOCATED];
const PHONE = ['Issues', ALERTS, 'Infra OK', 'Compute', JOBS, 'Allocated'];

/** The label of a tile is the first text of its card. */
const labels = () => {
  const known = [...LABELS, 'CPU, GPU allocated', 'CPU allocated', 'Hosts OK', ...PHONE];
  return tiles().map((cell) => known.find((label) => cell.textContent.startsWith(label)));
};
const href = (label: string) => tile(label).querySelector('a')?.getAttribute('href') ?? null;
const number = (label: string) => tile(label).querySelector<HTMLElement>('.text-3xl')!;
/** The intent of a tile shows on its number. */
const tone = (label: string) =>
  /\btext-(red|amber|green)-/.exec(number(label).className)?.[1] ?? null;
/** The color that fills a tile: its label takes it too, where a border alone leaves it gray. */
const fill = (label: string) => {
  const name = tile(label).querySelector('.uppercase')!;
  return /\btext-(red|amber|green|blue)-/.exec(name.className)?.[1] ?? null;
};
const fills = () => labels().map((label) => fill(label!));
const arrows = () => screen.queryAllByRole('button', { name: /^Numbers of / });
/** The parts of a bar, none for an empty track; null with no chart. */
const parts = (label: string) =>
  tile(label).querySelector('[data-track]')?.childElementCount ?? null;

/** How many tiles are in each row. */
const rows = () => {
  const row = tiles()[0]!.parentElement!;
  const columns = Number(/^repeat\((\d), /.exec(row.style.gridTemplateColumns)![1]);
  const counts: number[] = [];
  let left = 0;
  for (const cell of tiles()) {
    if (left === 0) {
      counts.push(0);
      left = columns;
    }
    counts[counts.length - 1]! += 1;
    left -= Number(/span (\d)/.exec(cell.style.gridColumn)![1]);
  }
  // The last row is full: it shares its width.
  expect(left).toBe(0);
  return counts;
};
const isNarrow = (label: string) => tile(label).querySelector('[class*="p-3.5"]') !== null;
const isSmall = (label: string) => tile(label).querySelector('[class*="text-2xl!"]') !== null;

/** Prometheus gives these shares, or says why not: null for a series that does not exist. */
const allocated = (cpu: number | null | Error, gpu: number | null | Error) =>
  ((q) => {
    const share = q.metric === 'cpuAllocRatio' ? cpu : gpu;
    if (share instanceof Error) return Promise.reject(share);
    const points = share === null ? [] : [{ t: q.end, v: share }];
    return Promise.resolve({ name: '', points });
  }) as DataSource['queryRange'];
const withShares = (...shares: Parameters<typeof allocated>): DataSource => ({
  ...seeded(),
  queryRange: allocated(...shares),
});

const NEVER: ReadState = { asOf: null, failure: null };
/** The reads and the sources of a snapshot by hand, with one bent. */
const base = makeSnapshot();
const reads = (over: Partial<Snapshot['reads']>) => ({ ...base.reads, ...over });
const slurmTile = (over: Partial<Snapshot['sources']['slurm']>) => ({
  ...base.sources,
  slurm: { ...base.sources.slurm, ...over },
});
const ABSENT = {
  asOf: 0,
  refresh: null,
  failure: { kind: 'absent', message: '', since: NOW, count: 2, refusedLogin: false },
} as const;

/** 40 Slurm nodes and 4 others, all well. */
const SITE: Host[] = [
  ...makeHosts('c[001-040]'),
  ...makeHosts('io[01-04]', { slurm: null, group: 'fn_storage' }),
];
const bend = (bent: Record<string, Partial<Host>>) =>
  SITE.map((host) => ({ ...host, ...bent[host.name] }));

describe('the tiles of the Overview', () => {
  it.each([
    [2560, LABELS],
    [1440, [ISSUES, ALERTS, INFRASTRUCTURE, 'Compute', JOBS, 'CPU, GPU allocated']],
    [390, PHONE],
  ])('are six on the demo at %i px, in order, each where it leads', (width, expected) => {
    setWindowWidth(width);
    renderKpis();
    expect(labels()).toEqual(expected);
    expect(expected.map(href)).toEqual([
      '/operations?stage=detected',
      '/alerts',
      '/hosts?nodes=io07',
      '/slurm',
      '/slurm',
      null,
    ]);
  });

  it('lead a viewer to Hosts from the compute nodes, and nowhere from the jobs', () => {
    renderKpis(seeded('viewer'), 'viewer');
    expect(labels()).toEqual(LABELS);
    expect(href(COMPUTE)).toBe('/hosts');
    expect(href(JOBS)).toBeNull();
  });

  it('say the state of the demo, each with its bar', () => {
    renderKpis();
    // svc4's NodeClockSkew is the oldest nobody is on.
    expect(said(ISSUES)).toBe(`${ISSUES}55 nodes, oldest 3 h (svc4)`);
    expect(tone(ISSUES)).toBe('amber');
    expect(spokenOf(ISSUES)).toBe('Unassigned 5, Assigned 3, Maint. 2');
    expect(said(ALERTS)).toBe(`${ALERTS}91 about no host, 1 silenced`);
    expect(spokenOf(ALERTS)).toBe('Critical 5, Warning 3, Info 1');
    expect(tone(ALERTS)).toBe('red');
    expect(said(INFRASTRUCTURE)).toBe(`${INFRASTRUCTURE}39 / 40io07 in error (fn_storage)`);
    expect(tone(INFRASTRUCTURE)).toBe('red');
    expect(spokenOf(INFRASTRUCTURE)).toBe('OK 39, Error 1');
    expect(said(COMPUTE)).toBe(`${COMPUTE}442 / 4486 out of production`);
    expect(tone(COMPUTE)).toBe('amber');
    expect(spokenOf(COMPUTE)).toMatch(/^Working \d+, Idle \d+, Drained 5, Down 1$/);
    expect(said(JOBS)).toMatch(/^Jobs running\d+ pending$/);
    expect(spokenOf(JOBS)).toMatch(/^Running \d+, Pending \d+$/);
    expect(tone(JOBS)).toBeNull();
    // The curves are in the charts of the page.
    expect(screen.queryByRole('img')).toBeNull();
    // The legends are there.
    expect(arrows()).toEqual([]);
  });

  it('have the first line in one element, in a tile that is one link', () => {
    renderKpis();
    const link = within(tile(ISSUES)).getByRole('link');
    expect(within(link).getByText('5 nodes, oldest 3 h (svc4)')).toBeInTheDocument();
    expect(link.textContent).toBe(tile(ISSUES).textContent);
  });

  it('say that a rack fell', () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    const play = playScenario('rack');
    play.step(2);
    renderKpis(play.source);
    expect(tile(COMPUTE)).toHaveTextContent('rack r05 is down');
    expect(tone(COMPUTE)).toBe('red');
    // c145, an issue before, is in the rack and joins its row.
    expect(tile(ISSUES)).toHaveTextContent(`${ISSUES}536 nodes, oldest `);
    play.unsubscribe();
  });

  it.each([
    [10, true, 'amber'],
    [5, true, 'red'],
    [5, false, 'red'],
  ])('follow the settings of the site: %i %%, a rack %s', (downRedPercent, downRedRack, red) => {
    const hosts = bend({ c001: { slurm: 'down' }, c040: { slurm: 'down' } });
    renderKpis(sourceOf({ hosts }), 'operator', {
      ...DEFAULT_CONFIG,
      overview: { ...DEFAULT_CONFIG.overview, downRedPercent, downRedRack },
    });
    expect(tile(COMPUTE)).toHaveTextContent('38 / 402 out of production');
    expect(tone(COMPUTE)).toBe(red);
  });

  it('take from Operations when a rack is whole', () => {
    const hosts = SITE.map((h, i) => ({ ...h, rack: i < 4 ? 'r01' : 'r02' }));
    for (const host of hosts.slice(0, 3)) host.slurm = 'down';
    const config = (stormRackPercent: number) => ({
      ...DEFAULT_CONFIG,
      overview: { ...DEFAULT_CONFIG.overview, downRedPercent: 100 },
      operations: { ...DEFAULT_CONFIG.operations, stormRackPercent },
    });
    const first = renderKpis(sourceOf({ hosts }), 'operator', config(75));
    expect(tone(COMPUTE)).toBe('amber');
    first.unmount();
    renderKpis(sourceOf({ hosts }), 'operator', config(70));
    expect(tile(COMPUTE)).toHaveTextContent('rack r01 is down');
    expect(tone(COMPUTE)).toBe('red');
  });
});

describe('the infrastructure', () => {
  it('leads to every host while all are OK', () => {
    renderKpis(sourceOf({ hosts: SITE }));
    expect(tile(INFRASTRUCTURE)).toHaveTextContent(`${INFRASTRUCTURE}4 / 4all OK`);
    expect(href(INFRASTRUCTURE)).toBe('/hosts');
    expect(tone(INFRASTRUCTURE)).toBe('green');
  });

  it.each([
    [INFRASTRUCTURE, {}],
    ['Hosts OK', { sources: slurmTile(ABSENT) }],
  ])('leads to the states when the names are too many for a link: %s', (label, over) => {
    // One name in two, each with its own letters: nothing folds.
    const hosts = Array.from({ length: 400 }, (_, i) =>
      makeHost(`storage-${i.toString(2).replaceAll('0', 'a').replaceAll('1', 'b')}`, {
        slurm: null,
        fed: 'unknown',
      })
    );
    renderKpis(sourceOf({ hosts, ...over }));
    expect(tile(label)).toHaveTextContent(`${label}0 / 400400 in an unknown state`);
    expect(href(label)).toBe('/hosts?state=error,maintenance,unknown');
  });
});

describe('the tiles of a site', () => {
  it('without Slurm are the issues and the hosts', () => {
    const hosts = SITE.map((h) => ({ ...h, slurm: null }));
    renderKpis(sourceOf({ hosts, sources: slurmTile(ABSENT) }));
    expect(labels()).toEqual([ISSUES, ALERTS, 'Hosts OK']);
    expect(said('Hosts OK')).toBe('Hosts OK44 / 44all OK');
  });

  it('with nodes of Slurm alone have none on the infrastructure', () => {
    const hosts = SITE.filter((h) => h.slurm !== null);
    renderKpis(sourceOf({ hosts }));
    expect(labels()).toEqual(LABELS.filter((label) => label !== INFRASTRUCTURE));
  });

  it.each([
    // The power, for the card that shows it, and never for a tile.
    ['load', ['clusterPowerW']],
    ['power', ['clusterPowerW']],
    ['allocated', []],
    ['happened', []],
  ] as const)('ask nothing of Prometheus without Slurm, whose card %s asks %j', (id, metrics) => {
    const queryRange = vi.fn<DataSource['queryRange']>(() => new Promise(() => {}));
    const source = { ...sourceOf({ hosts: SITE, sources: slurmTile(ABSENT) }), queryRange };
    renderKpis(source, 'operator', siteOf({ widgets: [[id]] }));
    expect(new Set(queryRange.mock.calls.map(([q]) => q.metric))).toEqual(new Set(metrics));
  });

  it('with no pack are the issues and the alerts', () => {
    const sources = { ...base.sources };
    for (const pack of ['supervision', 'operation', 'slurm'] as const) {
      sources[pack] = { ...sources[pack], ...ABSENT };
    }
    renderKpis(sourceOf({ hosts: SITE, sources }));
    expect(labels()).toEqual([ISSUES, ALERTS]);
  });

  it('with no GPU have the CPUs alone in the last', async () => {
    renderKpis(withShares(0.807, null));
    await waitFor(() => expect(labels()).toEqual([...LABELS.slice(0, 5), 'CPU allocated']));
    expect(said('CPU allocated')).toBe('CPU allocated81 %given to jobs by Slurm');
    expect(spokenOf('CPU allocated')).toBe('Allocated 81 %, Free 19 %');
    expect(tile('CPU allocated')).toHaveTextContent('Free19 %');
    expect(href('CPU allocated')).toBeNull();
  });
});

describe('the CPUs and the GPUs', () => {
  const GIVEN = 'given to jobs by Slurm';
  const SPOKEN = 'CPU 81 %, GPU 68 %';
  const loading = () => tile(ALLOCATED).querySelector('[aria-busy="true"]') !== null;

  it('are two numbers in whole percents, each with its bar and what is free', async () => {
    renderKpis(withShares(0.807, 0.684));
    await waitFor(() => expect(said(ALLOCATED)).toBe(`${ALLOCATED}81 %CPU68 %GPU${GIVEN}`));
    // The sign never leaves its number.
    expect(within(tile(ALLOCATED)).getByText('CPU').parentElement!.textContent).toBe(
      '81\u00a0%CPU'
    );
    expect(tile(ALLOCATED)).toHaveTextContent(/19 % free32 % free$/);
    expect(tile(ALLOCATED).querySelectorAll('[data-track]')).toHaveLength(2);
    // Read together with its name, and once.
    expect(within(tile(ALLOCATED)).getByText(SPOKEN)).toHaveClass('sr-only');
    expect(tile(ALLOCATED).querySelectorAll('.sr-only')).toHaveLength(1);
    // The help is beside the curves.
    expect(within(tile(ALLOCATED)).queryByRole('button')).toBeNull();
  });

  it.each([
    [1440, 'CPU, GPU allocated', true],
    [390, 'Allocated', false],
  ])('have their names under the numbers at %i px', async (width, label, free) => {
    setWindowWidth(width);
    renderKpis(withShares(0.807, 0.684));
    await waitFor(() => expect(said(label)).toBe(`${label}81 %68 %CPUGPU`));
    expect(tile(label).textContent.includes('% free')).toBe(free);
    expect(within(tile(label)).getByText(SPOKEN)).toHaveClass('sr-only');
  });

  it('are one number and one bar when a query fails', async () => {
    renderKpis(withShares(new Error('Prometheus said no'), 0.684));
    await waitFor(() =>
      expect(said(ALLOCATED)).toBe(
        `${ALLOCATED}No dataCPU68 %GPU${GIVEN}The query failedPrometheus said no`
      )
    );
    expect(tile(ALLOCATED).querySelectorAll('[data-track]')).toHaveLength(1);
    expect(within(tile(ALLOCATED)).getByText('CPU No data, GPU 68 %')).toHaveClass('sr-only');
  });

  it('say once why both fail', async () => {
    const no = new Error('Prometheus said no');
    renderKpis(withShares(no, no));
    await waitFor(() =>
      expect(said(ALLOCATED)).toBe(
        `${ALLOCATED}No dataCPUNo dataGPUThe query failedPrometheus said no`
      )
    );
    expect(parts(ALLOCATED)).toBeNull();
  });

  it('load until each has answered or failed', async () => {
    let answer = () => {};
    const gate = new Promise<void>((resolve) => (answer = resolve));
    const shares = allocated(0.807, new Error('no'));
    const source = seeded();
    renderKpis({
      ...source,
      queryRange: async (q) => {
        if (q.metric === 'gpuAllocRatio') await gate;
        return shares(q);
      },
    });
    await act(async () => {});
    expect(loading()).toBe(true);
    await act(async () => answer());
    await waitFor(() => expect(loading()).toBe(false));
    expect(said(ALLOCATED)).toContain('81 %CPUNo dataGPU');
  });
});

describe('the looks', () => {
  const compact = ['bars-compact', 'rings-compact'] as const;
  it.each(compact)('%s have five tiles, and six on a phone, as Bars', (tilesLook) => {
    const { unmount } = renderKpis(seeded(), 'operator', siteOf({ tilesLook }));
    expect(labels()).toEqual(LABELS.slice(0, 5));
    unmount();
    setWindowWidth(390);
    const phone = renderKpis(seeded(), 'operator', siteOf({ tilesLook }));
    expect(labels()).toEqual(PHONE);
    // Each render has ids of its own, for its tooltips.
    const htmlOf = (el: HTMLElement) => el.innerHTML.replace(/_r_\w+_/g, 'id');
    const drawn = htmlOf(phone.container);
    phone.unmount();
    expect(htmlOf(renderKpis(seeded(), 'operator').container)).toBe(drawn);
  });

  it('say the same of the nodes, with a bar or with a ring', () => {
    for (const tilesLook of ['bars', 'rings', ...compact] as const) {
      const { unmount } = renderKpis(seeded(), 'operator', siteOf({ tilesLook }));
      expect(said(COMPUTE)).toBe(`${COMPUTE}442 / 4486 out of production`);
      expect(spokenOf(COMPUTE)).toBe('Working 361, Idle 81, Drained 5, Down 1');
      expect(tile(COMPUTE).querySelector('svg[data-track]') !== null).toBe(
        tilesLook.startsWith('rings')
      );
      unmount();
    }
  });

  it.each([
    [2560, '88', 'CPU, outsideGPU, inside'],
    [1920, '76', 'CPU81 %GPU68 %'],
    [1440, '44', undefined],
  ])('rings: the CPUs and the GPUs in one at %i px', async (px, size, words) => {
    setWindowWidth(px);
    renderKpis(withShares(0.81, 0.68), 'operator', siteOf({ tilesLook: 'rings' }));
    const cell = () => tiles()[5]!;
    await waitFor(() => expect(cell().querySelector('svg[data-track]')).not.toBeNull());
    expect(cell().querySelector('svg[data-track]')).toHaveAttribute('width', size);
    expect(cell().querySelector('[data-legend]')?.textContent.replaceAll('\u00a0', ' ')).toBe(
      words
    );
  });

  it('have an arrow where they have no words', () => {
    setWindowWidth(1920);
    renderKpis(seeded(), 'operator', siteOf({ tilesLook: 'bars-compact' }));
    expect(arrows()).toHaveLength(5);
  });
});

describe('Mixed', () => {
  const mixed = siteOf({ tilesLook: 'mixed' });
  const wordsOf = (label: string) => tile(label).querySelector('[data-words]')?.textContent;
  const has = (label: string, chart: string) =>
    tile(label).querySelector(`[data-${chart}]`) !== null;

  // Up to 5 minutes of the whole cluster: a second here, and a busy GitHub runner is far slower.
  const MINUTES_TIMEOUT = 20_000;

  /** The demo, whose Prometheus refuses what is in `down`. */
  function mountDay(down: Set<string>, config = mixed) {
    const source = seeded();
    const { queryAlertsDay, queryRange } = source;
    const answer = <T,>(asked: string, ask: () => Promise<T>) =>
      down.has(asked) ? Promise.reject(new Error('down')) : ask();
    const asked = {
      queryAlertsDay: vi.fn<DataSource['queryAlertsDay']>((q) =>
        answer('alerts', () => queryAlertsDay(q))
      ),
      queryRange: vi.fn<DataSource['queryRange']>((q) => answer(q.metric, () => queryRange(q))),
    };
    renderKpis({ ...source, ...asked }, 'operator', config);
    const daysOf = (metric: string) =>
      asked.queryRange.mock.calls.filter(([q]) => q.metric === metric).length;
    return {
      settle: () => act(() => vi.advanceTimersByTimeAsync(0)),
      pass: (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms)),
      asked: () => [
        asked.queryAlertsDay.mock.calls.length,
        daysOf('jobsRunning'),
        daysOf('jobsPending'),
      ],
    };
  }
  const allTimers = () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  };

  it('has a chart of its own in each tile, and its numbers in words', async () => {
    allTimers();
    await mountDay(new Set()).settle();
    expect(labels()).toEqual(LABELS);
    expect(has(ALERTS, 'columns')).toBe(true);
    expect(has(JOBS, 'curves')).toBe(true);
    expect(wordsOf(ISSUES)).toBe('5 unassigned3 assigned2 maint.');
    expect(wordsOf(ALERTS)).toBe('5 critical3 warning1 info');
    expect(wordsOf(COMPUTE)).toMatch(/^1 down5 drained\d+ idle$/);
    expect(wordsOf(JOBS)).toMatch(/^running\d+ pending$/);
    // 12 racks of 32 nodes, and 4 of 16 with GPUs.
    expect(tile(COMPUTE).querySelectorAll('[data-column]')).toHaveLength(16);
    expect(tile(INFRASTRUCTURE).querySelectorAll('[data-marks] [title]')).toHaveLength(40);
    expect(spokenOf(ISSUES)).toMatch(/\. Under 1 hour \d, 1 to 4 hours \d, /);
    expect(spokenOf(ALERTS)).toMatch(
      /^Critical 5, Warning 3, Info 1\. Alerts that fired in each of the last 24 hours, silenced ones included: \d+ at most, \d+ now$/
    );
    expect(spokenOf(JOBS)).toMatch(/Running, \d+ to \d+ over 24 hours\. Pending, \d+ to \d+$/);
  });

  it('gives a screen reader the line of the other looks', () => {
    renderKpis(seeded(), 'operator', mixed);
    const line = (label: string) =>
      tile(label).querySelector('[data-words]')!.parentElement!.querySelector('.sr-only');
    expect(line(ISSUES)).toHaveTextContent('5 nodes, oldest 3 h (svc4)');
    expect(line(ALERTS)).toHaveTextContent('1 about no host, 1 silenced');
    expect(line(COMPUTE)).toHaveTextContent('6 out of production');
  });

  it('names both curves of the jobs when none waits', () => {
    const source = sourceOf({ jobCounts: { running: 3, pending: 0 } });
    const queryAlertsDay = () => new Promise<never>(() => {});
    renderKpis({ ...source, queryAlertsDay }, 'operator', mixed);
    expect(wordsOf(JOBS)).toBe('running0 pending');
  });

  it.each([
    [ALERTS, 'alerts', 'columns', 60_000],
    [JOBS, 'jobsRunning', 'curves', 240_000],
    [JOBS, 'jobsPending', 'curves', 240_000],
  ])(
    'has the bar of %s back when %s is refused after an answer',
    async (label, asked, chart, every) => {
      allTimers();
      const down = new Set<string>();
      const day = mountDay(down);
      // Before the first answer.
      expect(has(label, 'track')).toBe(true);
      await day.settle();
      expect(has(label, chart)).toBe(true);
      down.add(asked);
      await day.pass(every);
      expect(has(label, chart)).toBe(false);
      expect(has(label, 'track')).toBe(true);
      expect(has(label, 'legend')).toBe(false);
      down.clear();
      await day.pass(30_000);
      expect(has(label, chart)).toBe(true);
    },
    MINUTES_TIMEOUT
  );

  it('has the bar when Prometheus refuses from the start', async () => {
    allTimers();
    await mountDay(new Set(['alerts', 'jobsRunning'])).settle();
    expect(spokenOf(ALERTS)).toBe('Critical 5, Warning 3, Info 1');
    expect(has(ALERTS, 'track')).toBe(true);
    expect(has(JOBS, 'track')).toBe(true);
  });

  it.each<[Config['overview']['tilesLook'], number, number]>([
    ['mixed', 2560, 1],
    ['bars', 2560, 0],
    ['rings', 2560, 0],
    ['bars-compact', 2560, 0],
    ['rings-compact', 2560, 0],
    ['mixed', 390, 0],
  ])('with %s at %i px asks each question of the day %i times', async (tilesLook, width, times) => {
    allTimers();
    setWindowWidth(width);
    const day = mountDay(new Set(), siteOf({ tilesLook }));
    await day.settle();
    expect(day.asked()).toEqual([times, times, times]);
  });
});

describe('without the tile of the CPUs and the GPUs', () => {
  it.each([
    ['five', undefined, [5], true],
    ['four, wide, with nodes of Slurm alone', makeHosts('c[001-008]'), [4], false],
  ])('the row has %s', (_, hosts, expected, narrow) => {
    setWindowWidth(1440);
    const source = hosts === undefined ? seeded() : sourceOf({ hosts });
    renderKpis(source, 'operator', siteOf({ cpuGpuTile: false }));
    expect(labels()).not.toContain('CPU, GPU allocated');
    expect(rows()).toEqual(expected);
    expect(isNarrow(ISSUES)).toBe(narrow);
  });
});

describe('the color of the tiles', () => {
  const failed = (count: number, asOf: number | null = NOW): ReadState => ({
    asOf,
    failure: { kind: 'down', message: 'It is down.', since: NOW, count, refusedLogin: false },
  });
  const critical = makeAlert({ name: 'NodeDown', host: 'c001', severity: 'critical' });

  it('is that of their state for the four that have one', () => {
    renderKpis();
    expect(labels()).toEqual(LABELS);
    expect(fills()).toEqual(['amber', 'red', 'red', 'amber', null, null]);
  });

  it('is green on a day with nothing wrong', () => {
    renderKpis(sourceOf({ hosts: SITE }));
    expect(fills().slice(0, 4)).toEqual(['green', 'green', 'green', 'green']);
  });

  it.each([
    ['alerts', 'red'],
    ['none', null],
  ] as const)('with %s, is that of before on the others', (tilesColor, alerts) => {
    renderKpis(seeded(), 'operator', siteOf({ tilesColor }));
    expect(fills()).toEqual([null, alerts, null, null, null, null]);
    expect(LABELS.map(tone)).toEqual(['amber', alerts, 'red', null, null, null]);
  });

  describe('in the other styles of the node map', () => {
    const styled = (preset: PresetId, over: Partial<Config['overview']> = {}): Config => ({
      ...siteOf(over),
      nodeMapStyle: { preset, states: {} },
    });
    /** The shape beside each name, in words; null without one. */
    const shapes = () =>
      tiles().map(
        (cell) => cell.querySelector('[data-state-shape]')?.getAttribute('aria-label') ?? null
      );
    const isOrange = (label: string) =>
      tile(label).querySelector('[class*="--color-red-500:var(--color-orange-500)"]') !== null;
    const isThick = (label: string) => tile(label).querySelector('[class*="inset-ring"]') !== null;
    const TOLD = ['Warning', 'Critical', 'Critical', 'Warning', null, null];
    const CALM = ['OK', 'OK', 'OK', 'OK', null, null];
    const NONE = [null, null, null, null, null, null];

    it.each([
      ['colorblind', ['amber', 'red', 'red', 'amber', null, null]],
      ['contrast', ['amber', 'red', 'red', 'amber', null, null]],
      ['shapes', NONE],
    ] as const)('follows %s, with a shape beside the name', (preset, filled) => {
      renderKpis(seeded(), 'operator', styled(preset));
      expect(fills()).toEqual(filled);
      expect(shapes()).toEqual(TOLD);
      for (const label of [ALERTS, INFRASTRUCTURE]) {
        // The red of Cosmos is there a dark orange, on that tile alone.
        expect(isOrange(label)).toBe(preset === 'colorblind');
        expect(isThick(label)).toBe(preset !== 'shapes');
      }
      expect(isOrange(ISSUES)).toBe(false);
      expect(isThick(ISSUES)).toBe(false);
    });

    it.each([
      ['colorblind', 'blue'],
      ['contrast', null],
      ['shapes', null],
    ] as const)('is, with %s, %s where nothing is wrong', (preset, color) => {
      renderKpis(sourceOf({ hosts: SITE }), 'operator', styled(preset));
      expect(fills().slice(0, 4)).toEqual([color, color, color, color]);
      expect(shapes().slice(0, 4)).toEqual(CALM.slice(0, 4));
    });

    it('has no shape with BlueBanquise', () => {
      renderKpis();
      expect(shapes()).toEqual(NONE);
    });

    it('has neither a fill nor a shape without a sure number', () => {
      const lost = { hosts: SITE, alerts: [critical], reads: reads({ alerts: failed(2) }) };
      renderKpis(sourceOf(lost), 'operator', styled('colorblind'));
      expect(fill(ALERTS)).toBeNull();
      expect(shapes()[1]).toBeNull();
    });

    it.each([
      ['colorblind', 'alerts', ['amber', 'red', 'red', null, null, null]],
      ['colorblind', 'none', ['amber', null, 'red', null, null, null]],
      ['contrast', 'alerts', ['amber', 'red', 'red', null, null, null]],
      ['contrast', 'none', ['amber', null, 'red', null, null, null]],
      ['shapes', 'alerts', NONE],
      ['shapes', 'none', NONE],
    ] as const)('with %s and %s, leaves the others as they were', (preset, tilesColor, tones) => {
      renderKpis(seeded(), 'operator', styled(preset, { tilesColor }));
      const alone = tilesColor === 'alerts' ? 'Critical' : null;
      expect(shapes()).toEqual([null, alone, null, null, null, null]);
      const isFilled = alone !== null && preset !== 'shapes';
      expect(fills()).toEqual([null, isFilled ? 'red' : null, null, null, null, null]);
      expect(LABELS.map(tone)).toEqual(tones);
      expect(isOrange(INFRASTRUCTURE)).toBe(preset === 'colorblind');
      expect(isThick(INFRASTRUCTURE)).toBe(false);
    });

    it.each([
      ['colorblind', 'amber'],
      ['contrast', 'amber'],
      ['shapes', null],
    ] as const)('with %s, has "Stale" in %s and no shape', (preset, color) => {
      const sources = slurmTile({ asOf: NOW - HOUR });
      renderKpis(sourceOf({ hosts: SITE, sources }), 'operator', styled(preset));
      expect(number(COMPUTE)).toHaveTextContent('Stale');
      expect(tone(COMPUTE)).toBe(color);
      expect(shapes()[3]).toBeNull();
    });

    it('does not follow a state edited in the map', () => {
      const nodeMapStyle = validateNodeMapStyle({
        preset: 'bluebanquise',
        states: { federated: { error: { intent: 'pink' } } },
      }).style;
      renderKpis(seeded(), 'operator', { ...DEFAULT_CONFIG, nodeMapStyle });
      expect(fills()).toEqual(['amber', 'red', 'red', 'amber', null, null]);
      expect(shapes()).toEqual(NONE);
    });

    it('is of the style of the reader before that of the site, and changes at once', () => {
      const view = (preset: PresetId | null) => {
        const nodeMapStyle = preset === null ? null : { preset, states: {} };
        const preferences = { ...DEFAULT_PREFERENCES, nodeMapStyle };
        return (
          <ConfigContext value={{ config: styled('shapes'), warning: null }}>
            <PreferencesContext
              value={{ preferences, appearance: DEFAULT_APPEARANCE } as PreferencesContextValue}
            >
              <OverviewChoicesProvider>
                <NowDataProvider>
                  <AllocatedProvider>
                    <Kpis />
                  </AllocatedProvider>
                </NowDataProvider>
              </OverviewChoicesProvider>
            </PreferencesContext>
          </ConfigContext>
        );
      };
      const { rerender } = render(view('colorblind'), {
        wrapper: nowWrapper(seeded(), 'operator'),
      });
      expect(isOrange(ALERTS)).toBe(true);
      rerender(view('bluebanquise'));
      expect(shapes()).toEqual(NONE);
      expect(fill(ALERTS)).toBe('red');
      rerender(view(null));
      expect(fill(ALERTS)).toBeNull();
      expect(shapes()).toEqual(TOLD);
    });

    it('says the shape once to a screen reader', () => {
      renderKpis(seeded(), 'operator', styled('shapes'));
      const link = within(tile(ALERTS)).getByRole('link');
      expect(link).toHaveAccessibleName(/^Firing alerts ?Critical ?9/);
      expect(within(tile(ALERTS)).getAllByRole('img', { name: 'Critical' })).toHaveLength(1);
    });

    const PRESETS = ['colorblind', 'contrast', 'shapes'] as const;
    it.each(PRESETS.flatMap((preset) => TILES_LOOKS.map((look) => [preset, look] as const)))(
      'has the colors of %s in the charts of %s',
      (preset, tilesLook) => {
        renderKpis(seeded(), 'operator', styled(preset, { tilesLook }));
        expect(shapes().slice(0, 4)).toEqual(TOLD.slice(0, 4));
        const chart = tile(COMPUTE).querySelector('[data-track], [data-columns]')!;
        expect(chart.innerHTML).toContain(
          preset === 'colorblind' ? '--color-blue-500' : '--tile-gray-fine'
        );
        expect(chart.innerHTML).not.toContain('--color-green-');
        expect(chart.innerHTML.includes('--color-red-')).toBe(preset === 'contrast');
      }
    );
  });

  it('is that of a node down, and not of a drained one', () => {
    const drained = renderKpis(sourceOf({ hosts: bend({ c001: { slurm: 'drain' } }) }));
    expect(fill(COMPUTE)).toBe('green');
    drained.unmount();
    renderKpis(sourceOf({ hosts: bend({ c001: { slurm: 'down' } }) }));
    expect(fill(COMPUTE)).toBe('amber');
  });

  it.each([
    ['in maintenance', 'maintenance', 'green'],
    ['in an unknown state', 'unknown', 'amber'],
    ['in error', 'error', 'red'],
  ] as const)('is, with a host of the infrastructure %s, %s: %s', (_, fed, color) => {
    renderKpis(sourceOf({ hosts: bend({ io01: { fed } }) }));
    expect(fill(INFRASTRUCTURE)).toBe(color);
  });

  it('is orange for a host in error that does not turn "Hosts OK" red', () => {
    setWindowWidth(2560);
    const sources = { ...base.sources, slurm: { ...base.sources.slurm, ...ABSENT } };
    const hosts = bend({ io01: { fed: 'error' } }).map((h) => ({ ...h, slurm: null }));
    renderKpis(sourceOf({ hosts, sources }));
    expect(fill('Hosts OK')).toBe('amber');
  });

  it('goes with Alertmanager, but for the issues that are there without it', () => {
    // An alert that fires on a host is an issue by itself: none is left here.
    const lost = { alerts: [], reads: reads({ alerts: failed(2, null) }) };
    const none = renderKpis(sourceOf({ hosts: SITE, ...lost }));
    expect(fill(ALERTS)).toBeNull();
    expect(fill(ISSUES)).toBeNull();
    expect(tone(ISSUES)).toBeNull();
    none.unmount();
    renderKpis(sourceOf({ hosts: bend({ c001: { slurm: 'down' } }), ...lost }));
    expect(fill(ALERTS)).toBeNull();
    expect(fill(ISSUES)).toBe('amber');
  });

  it.each([
    ['board', ISSUES],
    ['pending', ISSUES],
    ['pending', ALERTS],
    ['supervisionHosts', ISSUES],
    ['operationSummary', INFRASTRUCTURE],
    ['slurmSummary', COMPUTE],
  ] as const)('goes once %s fails after an answer: "%s" is not green', (id, label) => {
    const well = renderKpis(sourceOf({ hosts: SITE }));
    expect(fill(label)).toBe('green');
    well.unmount();
    renderKpis(sourceOf({ hosts: SITE, reads: reads({ [id]: failed(2) }) }));
    expect(fill(label)).toBeNull();
  });

  it('stays red or orange without Prometheus: Alertmanager still gives those alerts', () => {
    const lost = reads({ pending: failed(2) });
    renderKpis(sourceOf({ hosts: SITE, alerts: [critical], reads: lost }));
    expect(fill(ALERTS)).toBe('red');
    expect(fill(ISSUES)).toBe('amber');
  });

  it('stays for one missed answer, and goes at the second', () => {
    const of = (count: number) =>
      sourceOf({ hosts: SITE, alerts: [critical], reads: reads({ alerts: failed(count) }) });
    const once = renderKpis(of(1));
    expect(fill(ALERTS)).toBe('red');
    once.unmount();
    renderKpis(of(2));
    expect(fill(ALERTS)).toBeNull();
    // Its number stays.
    expect(said(ALERTS)).toMatch(/^Firing alerts1/);
  });
});

describe('the alerts', () => {
  it('wait for Alertmanager', () => {
    renderKpis(sourceOf({ hosts: SITE, reads: reads({ alerts: NEVER }) }));
    expect(said(ALERTS)).toBe(`${ALERTS}No data yetNo answer yet from Alertmanager.`);
    expect(parts(ALERTS)).toBeNull();
  });

  it('are zero with an empty bar when none fires', () => {
    renderKpis(sourceOf({ hosts: SITE, alerts: [] }));
    expect(said(ALERTS)).toBe(`${ALERTS}0none silenced`);
    expect(parts(ALERTS)).toBe(0);
    expect(href(ALERTS)).toBe('/alerts');
  });

  const critical = (state: Alert['state'] = 'firing') =>
    makeAlert({ name: 'NodeDown', host: 'c001', severity: 'critical', state });
  const warning = makeAlert({ name: 'NodeHighLoad', host: 'c002', severity: 'warning' });
  const info = makeAlert({ name: 'NodeRebooted', host: 'c003', severity: 'info' });
  it.each([
    ['a critical one fires', [critical(), warning], 'red'],
    ['the only critical one is silenced', [critical('silenced'), warning], 'amber'],
    ['the only critical one is inhibited', [critical('inhibited')], 'green'],
    ['only info fires', [info], 'green'],
  ])('when %s', (_, alerts, expected) => {
    for (const tilesColor of ['all', 'alerts'] as const) {
      const page = renderKpis(
        sourceOf({ hosts: SITE, alerts }),
        'operator',
        siteOf({ tilesColor })
      );
      expect(fill(ALERTS)).toBe(expected);
      page.unmount();
    }
    renderKpis(sourceOf({ hosts: SITE, alerts }), 'operator', siteOf({ tilesColor: 'none' }));
    expect(fill(ALERTS)).toBeNull();
    expect(tone(ALERTS)).toBeNull();
  });

  it('have no color before Alertmanager has answered', () => {
    const over = { hosts: SITE, alerts: [critical()], reads: reads({ alerts: NEVER }) };
    renderKpis(sourceOf(over));
    expect(tone(ALERTS)).toBeNull();
  });
});

describe('the issues', () => {
  it('are none', () => {
    renderKpis(sourceOf({ hosts: SITE }));
    expect(said(ISSUES)).toBe(`${ISSUES}0no issue`);
    expect(parts(ISSUES)).toBe(0);
    expect(tone(ISSUES)).toBe('green');
  });

  it('are all assigned when somebody is on each', () => {
    const names = ['c001', 'c002', 'c003'];
    const hosts = names.map((name) => makeHost(name));
    const alerts = names.map((host, i) =>
      makeAlert({ name: `Fault${i}`, host, since: NOW - HOUR })
    );
    const board = makeBoard({
      claims: [{ id: 'k1', hosts: names, by: 'jdoe', since: NOW - MINUTE }],
    });
    renderKpis(sourceOf({ hosts, alerts, board }));
    expect(said(ISSUES)).toBe(`${ISSUES}0all assigned`);
    expect(tone(ISSUES)).toBe('green');
    expect(spokenOf(ISSUES)).toMatch(/^Assigned \d$/);
  });

  it('are no zero with an old Slurm', () => {
    renderKpis(sourceOf({ hosts: SITE, sources: slurmTile({ asOf: NOW - HOUR }) }));
    expect(said(ISSUES)).toBe(`${ISSUES}StaleSlurm data is stale`);
    expect(parts(ISSUES)).toBeNull();
    expect(tone(ISSUES)).toBe('amber');
  });

  it('are not said to be nobody’s before the store has answered', () => {
    renderKpis({ ...storeSource(seeded()), queryRange: () => new Promise(() => {}) });
    // Without the board, the issues date from their signals.
    expect(tile(ISSUES)).toHaveTextContent(
      /^Unassigned issuesNo data yet8 issues\. 8 nodes, oldest .+No answer yet from BBUI's store\.$/
    );
    expect(parts(ISSUES)).toBeNull();
    expect(tone(ISSUES)).toBeNull();
  });

  it('say so of no issue too', () => {
    renderKpis(sourceOf({ hosts: SITE, reads: reads({ board: NEVER }) }));
    expect(tile(ISSUES)).toHaveTextContent(
      /^Unassigned issuesNo data yetNo answer yet from BBUI's store\.$/
    );
  });

  it('count the nodes of the oldest one when their names are long', () => {
    const names = expand('c[001,003,005,007,009,011,013,015,017,019,021,023]');
    const hosts = names.map((name) => makeHost(name));
    const alerts: Alert[] = names.map((host) =>
      makeAlert({ name: 'NodeHighLoad', host, since: NOW - 3 * HOUR })
    );
    renderKpis(sourceOf({ hosts, alerts }));
    expect(tile(ISSUES)).toHaveTextContent(`${ISSUES}112 nodes, oldest 3 h (12 nodes)`);
  });
});

describe('Slurm', () => {
  it('that has not answered gives no number, and no colour', () => {
    renderKpis(
      sourceOf({ hosts: bend({ io01: { fed: 'error' } }), reads: reads({ slurmSummary: NEVER }) })
    );
    for (const label of [COMPUTE, INFRASTRUCTURE, JOBS]) {
      expect(tile(label)).toHaveTextContent(`${label}No data yetNo answer yet from Slurm.`);
      expect(tone(label)).toBeNull();
      expect(parts(label)).toBeNull();
    }
    expect(href(INFRASTRUCTURE)).toBe('/hosts');
  });

  it('whose data is old is stale, but for the hosts that it does not know', () => {
    const sources = slurmTile({ asOf: NOW - 10 * MINUTE });
    renderKpis(sourceOf({ hosts: bend({ io01: { fed: 'error' } }), sources }));
    for (const label of [COMPUTE, JOBS]) {
      expect(tile(label)).toHaveTextContent(`${label}StaleSlurm data is stale`);
      expect(tone(label)).toBe('amber');
      expect(parts(label)).toBeNull();
    }
    expect(tile(INFRASTRUCTURE)).toHaveTextContent('3 / 4io01 in error (fn_storage)');
    expect(tone(INFRASTRUCTURE)).toBe('red');
  });

  const NOT_READ = 'Slurm not read: timeout';
  it.each([
    ['since the pack started', { slurmSummary: NEVER }, `${COMPUTE}No data yet${NOT_READ}`],
    ['for a moment', {}, `${COMPUTE}40 / 40all in production`],
  ])('that the pack cannot read, %s, has its jobs stale, and says why', (_, read, compute) => {
    renderKpis(
      sourceOf({
        hosts: SITE,
        jobCounts: null,
        reads: reads(read),
        sources: slurmTile({ text: NOT_READ }),
      })
    );
    expect(tile(JOBS)).toHaveTextContent(`${JOBS}Stale${NOT_READ}`);
    expect(tone(JOBS)).toBe('amber');
    expect(tile(COMPUTE)).toHaveTextContent(compute);
  });

  it('does not call a rack down before Supervision may say that it is in maintenance', () => {
    const silent = bend(
      Object.fromEntries(
        expand('c[001-032]').map((name) => [
          name,
          { slurm: 'drain', notResponding: true, rack: 'r01', packs: {} } as const,
        ])
      )
    );
    const failed = {
      kind: 'down',
      message: '',
      since: NOW,
      count: 2,
      refusedLogin: false,
    } as const;
    const of = (supervisionSummary: ReadState) =>
      sourceOf({ hosts: silent, reads: reads({ supervisionSummary }) });
    const first = renderKpis(of(NEVER));
    expect(tile(COMPUTE)).toHaveTextContent('No data yetNo answer yet from Supervision.');
    expect(tone(COMPUTE)).toBeNull();
    first.unmount();
    // Once it has failed, Slurm alone says it.
    renderKpis(of({ asOf: null, failure: failed }));
    expect(tile(COMPUTE)).toHaveTextContent('rack r01 is down');
    expect(tone(COMPUTE)).toBe('red');
  });

  it('that says nothing of its jobs has no count of them', () => {
    renderKpis(sourceOf({ hosts: SITE, jobCounts: null }));
    expect(tile(JOBS)).toHaveTextContent(`${JOBS}No dataSlurm does not count its jobs`);
  });
});

describe('the tiles of a large cluster', () => {
  const boxed = {
    preferences: DEFAULT_PREFERENCES,
    appearance: { ...DEFAULT_APPEARANCE, container: 'boxed' },
  } as PreferencesContextValue;
  const inventory = Array.from({ length: 10_000 }, () => ({}) as InventoryHost);
  const hosts = [
    ...makeHosts('c[0001-9447]'),
    ...makeHosts('c[9448-9856]', { slurm: 'drain' }),
    ...makeHosts('io[001-144]', { slurm: null }),
  ];
  const large = (over: Partial<Snapshot> = {}) => sourceOf({ hosts, inventory, ...over });

  it('have a space between the thousands, and are three in a row under 1880 px', () => {
    setWindowWidth(1879);
    renderKpis(large());
    expect(document.body).toHaveTextContent(/9.447 \/ 9.856/);
    expect(document.body).toHaveTextContent('409 out of production');
    expect(rows()).toEqual([3, 3]);
    expect(isNarrow(COMPUTE)).toBe(false);
    act(() => setWindowWidth(1880));
    expect(rows()).toEqual([6]);
  });

  it('are three in a row in the boxed container, whatever the window', () => {
    render(
      <PreferencesContext value={boxed}>
        <OverviewChoicesProvider>
          <NowDataProvider>
            <AllocatedProvider>
              <Kpis />
            </AllocatedProvider>
          </NowDataProvider>
        </OverviewChoicesProvider>
      </PreferencesContext>,
      { wrapper: nowWrapper(large() as DataSource, 'operator') }
    );
    expect(rows()).toEqual([3, 3]);
  });

  it.each([
    [1000, 1440, { rows: [6], narrow: true, small: true }],
    [1001, 1440, { rows: [3, 3], narrow: false, small: false }],
    [1000, 1920, { rows: [6], narrow: false, small: false }],
    [1001, 1920, { rows: [6], narrow: false, small: true }],
    [1001, 2200, { rows: [6], narrow: false, small: false }],
  ])('start past 1,000 hosts: %i at %i px', (count, width, expected) => {
    setWindowWidth(width);
    renderKpis(large({ inventory: inventory.slice(0, count) }));
    expect({ rows: rows(), narrow: isNarrow(JOBS), small: isSmall(JOBS) }).toEqual(expected);
  });

  it('are three in a row from the number of hosts that the site sets', () => {
    const config = { ...DEFAULT_CONFIG, maps: { ...DEFAULT_CONFIG.maps, marksMax: 100 } };
    setWindowWidth(1440);
    renderKpis(sourceOf({ hosts: SITE, inventory: inventory.slice(0, 100) }), 'operator', config);
    expect(rows()).toEqual([6]);
    cleanup();
    renderKpis(sourceOf({ hosts: SITE, inventory: inventory.slice(0, 101) }), 'operator', config);
    expect(rows()).toEqual([3, 3]);
  });

  it('share the width of their last row', () => {
    setWindowWidth(1879);
    renderKpis(large({ hosts: hosts.filter((h) => h.slurm !== null) }));
    expect(rows()).toEqual([3, 2]);
  });

  it('are three that share the only row without Slurm', () => {
    renderKpis(large({ sources: slurmTile(ABSENT) }));
    expect(rows()).toEqual([3]);
    act(() => setWindowWidth(1879));
    expect(rows()).toEqual([3]);
  });

  it('are two by two on a phone, as at any size', () => {
    setWindowWidth(390);
    renderKpis(large());
    expect(rows()).toEqual([2, 2, 2]);
  });
});

describe('the tiles on a phone', () => {
  beforeEach(() => setWindowWidth(390));

  it('are two by two, with no icon, and a short line', () => {
    renderKpis();
    expect(rows()).toEqual([2, 2, 2]);
    expect(said('Issues')).toBe('Issues5unassigned, 3 h');
    expect(said(ALERTS)).toBe(`${ALERTS}95 critical`);
    expect(said('Infra OK')).toBe('Infra OK39 / 40io07 in error');
    const drawn = [...document.querySelectorAll('svg')].filter((svg) => !svg.closest('button'));
    expect(drawn).toEqual([]);
  });

  it('say that no alert is critical', () => {
    const alerts = [makeAlert({ name: 'NodeHighLoad', severity: 'warning', host: 'c001' })];
    renderKpis(sourceOf({ hosts: SITE, alerts }));
    expect(said(ALERTS)).toBe(`${ALERTS}1none critical`);
  });

  it('have an arrow each for their numbers, but the last', () => {
    renderKpis();
    expect(arrows().map((arrow) => arrow.getAttribute('aria-label'))).toEqual(
      LABELS.slice(0, 5).map((label) => `Numbers of ${label}`)
    );
    expect(screen.queryByText('Critical')).toBeNull();
    fireEvent.click(arrows()[1]!);
    expect(screen.getByText('Critical')).toBeInTheDocument();
    // That tile alone.
    expect(screen.queryByText('Nobody')).toBeNull();
  });

  it('have no arrow with nothing to open', () => {
    renderKpis(sourceOf({ hosts: SITE, reads: reads({ slurmSummary: NEVER, alerts: NEVER }) }));
    expect(arrows()).toEqual([]);
  });

  it('leave the fifth a row of its own', () => {
    renderKpis(sourceOf({ hosts: SITE.filter((h) => h.slurm !== null) }));
    expect(rows()).toEqual([2, 2, 1]);
  });
});
