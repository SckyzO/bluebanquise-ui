import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext, type PreferencesContextValue } from '../../app/preferencesContext';
import type { Role } from '../../app/role';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../../config';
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
  makeHost,
  makeHosts,
  makeSnapshot,
  playScenario,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper, storeSource } from '../operations/fixtures/source';
import { Kpis } from './Kpis';
import { NowDataProvider } from './nowData';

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
      <NowDataProvider>
        <Kpis />
      </NowDataProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(source, role) }
  );
}

const ISSUES = 'Issues, nobody on it';
const COMPUTE = 'Compute nodes in production';
const INFRASTRUCTURE = 'Infrastructure nodes OK';
const LABELS = [ISSUES, COMPUTE, INFRASTRUCTURE, 'Jobs', 'CPU allocated', 'GPU allocated'];

const grid = () => document.querySelector<HTMLElement>('[style*="--kpi-grid-cols-"]')!;
const cells = () => [...grid().children] as HTMLElement[];
const labels = () =>
  cells().map((cell) =>
    [...LABELS, 'Hosts OK'].find((label) => cell.textContent.startsWith(label))
  );
const tile = (label: string) => cells().find((cell) => cell.textContent.startsWith(label))!;
const href = (label: string) => tile(label).querySelector('a')?.getAttribute('href') ?? null;
/** The intent of a tile shows on its number. */
const tone = (label: string) =>
  /\btext-(red|amber)-/.exec(tile(label).querySelector('.text-3xl')!.className)?.[1] ?? null;

/** The grid where it is not Cosmos'. */
const ownGrid = () => screen.getByText(ISSUES).closest('.min-w-0.grid')!.parentElement!;
/** What each tile takes of the six columns of its row. */
const rowsOf = () =>
  [...ownGrid().children].map((cell) => /\bcol-span-(\d)/.exec(cell.className)![1]);
/** How many tiles are in the only row. */
const inOneRow = () => Number(/^repeat\((\d), /.exec(ownGrid().style.gridTemplateColumns)![1]);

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
  it('are six on the demo, in order, each where it leads', () => {
    renderKpis();
    expect(labels()).toEqual(LABELS);
    expect(LABELS.map(href)).toEqual([
      '/operations?stage=detected',
      '/slurm',
      '/hosts?nodes=io07',
      '/slurm',
      null,
      null,
    ]);
  });

  it('lead a viewer to Hosts from the compute nodes, and nowhere from the jobs', () => {
    renderKpis(seeded('viewer'), 'viewer');
    expect(labels()).toEqual(LABELS);
    expect(href(COMPUTE)).toBe('/hosts');
    expect(href('Jobs')).toBeNull();
  });

  it('say the state of the demo', async () => {
    renderKpis();
    // svc4's NodeClockSkew is the oldest nobody is on.
    expect(tile(ISSUES)).toHaveTextContent(
      /^Issues, nobody on it5of 8 issues\. 5 nodes, oldest 3 h \(svc4\)$/
    );
    expect(tone(ISSUES)).toBe('amber');
    expect(tile(COMPUTE)).toHaveTextContent(`${COMPUTE}442 / 4481 down, 5 drained`);
    expect(tone(COMPUTE)).toBeNull();
    expect(tile(INFRASTRUCTURE)).toHaveTextContent(
      `${INFRASTRUCTURE}39 / 40io07 in error (fn_storage)`
    );
    expect(tone(INFRASTRUCTURE)).toBe('red');
    expect(tile('Jobs')).toHaveTextContent(/^Jobs\d+ running\d+ pending$/);
    expect(tone('Jobs')).toBeNull();
    await waitFor(() =>
      expect(tile('CPU allocated')).toHaveTextContent(/\d+\.\d %of the Slurm CPUs$/)
    );
    await waitFor(() =>
      expect(tile('GPU allocated')).toHaveTextContent(/\d+\.\d %of the Slurm GPUs$/)
    );
    // The curves are in the charts of the page.
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('have the first line in one element, in a tile that is one link', () => {
    renderKpis();
    const link = within(tile(ISSUES)).getByRole('link');
    expect(
      within(link).getByText('of 8 issues. 5 nodes, oldest 3 h (svc4)', { exact: true })
    ).toBeInTheDocument();
    expect(link.textContent).toBe(tile(ISSUES).textContent);
  });

  it('say that a rack fell', () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: NOW });
    const play = playScenario('rack');
    play.step(2);
    renderKpis(play.source);
    expect(tile(COMPUTE)).toHaveTextContent('rack r05 is down. 32 down, 5 drained');
    expect(tone(COMPUTE)).toBe('red');
    // c145, an issue before, is in the rack and joins its row.
    expect(tile(ISSUES)).toHaveTextContent(`${ISSUES}5of 8 issues. 36 nodes, oldest `);
    play.unsubscribe();
  });

  it.each([
    [10, true, null],
    [5, true, 'red'],
    [5, false, 'red'],
  ])('follow the settings of the site: %i %%, a rack %s', (downRedPercent, downRedRack, red) => {
    const hosts = bend({ c001: { slurm: 'down' }, c040: { slurm: 'down' } });
    renderKpis(sourceOf({ hosts }), 'operator', {
      ...DEFAULT_CONFIG,
      overview: { downRedPercent, downRedRack },
    });
    expect(tile(COMPUTE)).toHaveTextContent('38 / 402 down, 0 drained');
    expect(tone(COMPUTE)).toBe(red);
  });

  it('take from Operations when a rack is whole', () => {
    const hosts = SITE.map((h, i) => ({ ...h, rack: i < 4 ? 'r01' : 'r02' }));
    for (const host of hosts.slice(0, 3)) host.slurm = 'down';
    const config = (stormRackPercent: number) => ({
      ...DEFAULT_CONFIG,
      overview: { downRedPercent: 100, downRedRack: true },
      operations: { ...DEFAULT_CONFIG.operations, stormRackPercent },
    });
    const first = renderKpis(sourceOf({ hosts }), 'operator', config(75));
    expect(tone(COMPUTE)).toBeNull();
    first.unmount();
    renderKpis(sourceOf({ hosts }), 'operator', config(70));
    expect(tile(COMPUTE)).toHaveTextContent('rack r01 is down. 3 down, 0 drained');
    expect(tone(COMPUTE)).toBe('red');
  });
});

describe('the infrastructure', () => {
  it('leads to every host while all are OK', () => {
    renderKpis(sourceOf({ hosts: SITE }));
    expect(tile(INFRASTRUCTURE)).toHaveTextContent(`${INFRASTRUCTURE}4 / 4all OK`);
    expect(href(INFRASTRUCTURE)).toBe('/hosts');
    expect(tone(INFRASTRUCTURE)).toBeNull();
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
    expect(labels()).toEqual([ISSUES, 'Hosts OK']);
    expect(tile('Hosts OK')).toHaveTextContent('Hosts OK44 / 44all OK');
  });

  it('with nodes of Slurm alone have none on the infrastructure', () => {
    const hosts = SITE.filter((h) => h.slurm !== null);
    renderKpis(sourceOf({ hosts }));
    expect(labels()).toEqual(LABELS.filter((label) => label !== INFRASTRUCTURE));
  });

  it('ask nothing of the CPUs and the GPUs without Slurm', () => {
    const queryRange = vi.fn<DataSource['queryRange']>(() => new Promise(() => {}));
    renderKpis({ ...sourceOf({ hosts: SITE, sources: slurmTile(ABSENT) }), queryRange });
    expect(queryRange).not.toHaveBeenCalled();
  });

  it('with no pack are the issues alone', () => {
    const sources = { ...base.sources };
    for (const pack of ['supervision', 'operation', 'slurm'] as const) {
      sources[pack] = { ...sources[pack], ...ABSENT };
    }
    renderKpis(sourceOf({ hosts: SITE, sources }));
    expect(labels()).toEqual([ISSUES]);
  });

  it('with no GPU are five', async () => {
    const real = seeded();
    const source: DataSource = {
      ...real,
      queryRange: (q) =>
        q.metric === 'gpuAllocRatio'
          ? Promise.resolve({ name: '', points: [] })
          : real.queryRange(q),
    };
    renderKpis(source);
    await waitFor(() => expect(labels()).toEqual(LABELS.slice(0, 5)));
  });
});

describe('the issues', () => {
  it('are none', () => {
    renderKpis(sourceOf({ hosts: SITE }));
    expect(tile(ISSUES)).toHaveTextContent(/^Issues, nobody on it0no issue$/);
    expect(tone(ISSUES)).toBeNull();
  });

  it('are no zero with an old Slurm', () => {
    renderKpis(sourceOf({ hosts: SITE, sources: slurmTile({ asOf: NOW - HOUR }) }));
    expect(tile(ISSUES)).toHaveTextContent(/^Issues, nobody on itStaleSlurm data is stale$/);
    expect(tone(ISSUES)).toBe('amber');
  });

  it('are not said to be nobody’s before the store has answered', () => {
    renderKpis({ ...storeSource(seeded()), queryRange: () => new Promise(() => {}) });
    // Without the board, the issues date from their signals.
    expect(tile(ISSUES)).toHaveTextContent(
      /^Issues, nobody on itNo data yet8 issues\. 8 nodes, oldest .+No answer yet from BBUI's store\.$/
    );
    expect(tone(ISSUES)).toBeNull();
  });

  it('say so of no issue too', () => {
    renderKpis(sourceOf({ hosts: SITE, reads: reads({ board: NEVER }) }));
    expect(tile(ISSUES)).toHaveTextContent(
      /^Issues, nobody on itNo data yetNo answer yet from BBUI's store\.$/
    );
  });

  it('count the nodes of the oldest one when their names are long', () => {
    const names = expand('c[001,003,005,007,009,011,013,015,017,019,021,023]');
    const hosts = names.map((name) => makeHost(name));
    const alerts: Alert[] = names.map((host) =>
      makeAlert({ name: 'NodeHighLoad', host, since: NOW - 3 * HOUR })
    );
    renderKpis(sourceOf({ hosts, alerts }));
    expect(tile(ISSUES)).toHaveTextContent(`${ISSUES}1of 1 issue. 12 nodes, oldest 3 h (12 nodes)`);
  });
});

describe('Slurm', () => {
  it('that has not answered gives no number, and no colour', () => {
    renderKpis(
      sourceOf({ hosts: bend({ io01: { fed: 'error' } }), reads: reads({ slurmSummary: NEVER }) })
    );
    for (const label of [COMPUTE, INFRASTRUCTURE, 'Jobs']) {
      expect(tile(label)).toHaveTextContent(`${label}No data yetNo answer yet from Slurm.`);
      expect(tone(label)).toBeNull();
    }
    expect(href(INFRASTRUCTURE)).toBe('/hosts');
  });

  it('whose data is old is stale, but for the hosts that it does not know', () => {
    const sources = slurmTile({ asOf: NOW - 10 * MINUTE });
    renderKpis(sourceOf({ hosts: bend({ io01: { fed: 'error' } }), sources }));
    for (const label of [COMPUTE, 'Jobs']) {
      expect(tile(label)).toHaveTextContent(`${label}StaleSlurm data is stale`);
      expect(tone(label)).toBe('amber');
    }
    expect(tile(INFRASTRUCTURE)).toHaveTextContent('3 / 4io01 in error (fn_storage)');
    expect(tone(INFRASTRUCTURE)).toBe('red');
  });

  const NOT_READ = 'Slurm not read: timeout';
  it.each([
    ['since the pack started', { slurmSummary: NEVER }, `${COMPUTE}No data yet${NOT_READ}`],
    ['for a moment', {}, `${COMPUTE}40 / 400 down, 0 drained`],
  ])('that the pack cannot read, %s, has its jobs stale, and says why', (_, read, compute) => {
    renderKpis(
      sourceOf({
        hosts: SITE,
        jobCounts: null,
        reads: reads(read),
        sources: slurmTile({ text: NOT_READ }),
      })
    );
    expect(tile('Jobs')).toHaveTextContent(`JobsStale${NOT_READ}`);
    expect(tone('Jobs')).toBe('amber');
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
    expect(tile(COMPUTE)).toHaveTextContent('rack r01 is down. 32 down, 0 drained');
    expect(tone(COMPUTE)).toBe('red');
  });

  it('that says nothing of its jobs has no count of them', () => {
    renderKpis(sourceOf({ hosts: SITE, jobCounts: null }));
    expect(tile('Jobs')).toHaveTextContent('JobsNo dataSlurm does not count its jobs');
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

  it('have a space between the thousands, and are three in a row under 1700 px', () => {
    setWindowWidth(1699);
    renderKpis(large());
    expect(document.body).toHaveTextContent(/9.447 \/ 9.856/);
    expect(document.body).toHaveTextContent('0 down, 409 drained');
    // Of six columns.
    expect(rowsOf()).toEqual(['2', '2', '2', '2', '2', '2']);
    act(() => setWindowWidth(1700));
    expect(inOneRow()).toBe(6);
  });

  it('are three in a row in the boxed container, whatever the window', () => {
    render(
      <PreferencesContext value={boxed}>
        <NowDataProvider>
          <Kpis />
        </NowDataProvider>
      </PreferencesContext>,
      { wrapper: nowWrapper(large() as DataSource, 'operator') }
    );
    expect(rowsOf()).toEqual(['2', '2', '2', '2', '2', '2']);
  });

  it('are so from the number of hosts that the site sets', () => {
    render(
      <ConfigContext
        value={{
          config: { ...DEFAULT_CONFIG, maps: { ...DEFAULT_CONFIG.maps, marksMax: 100 } },
          warning: null,
        }}
      >
        <PreferencesContext value={boxed}>
          <NowDataProvider>
            <Kpis />
          </NowDataProvider>
        </PreferencesContext>
      </ConfigContext>,
      { wrapper: nowWrapper(seeded(), 'operator') }
    );
    expect(rowsOf()).toEqual(['2', '2', '2', '2', '2', '2']);
  });

  it('share the width of their last row', async () => {
    setWindowWidth(1699);
    const none = Promise.resolve({ name: '', points: [] });
    renderKpis({ ...large(), queryRange: () => none });
    await waitFor(() => expect(rowsOf()).toEqual(['2', '2', '2', '3', '3']));
  });

  it('are two that share the only row without Slurm', () => {
    renderKpis(large({ sources: slurmTile(ABSENT) }));
    expect(inOneRow()).toBe(2);
    act(() => setWindowWidth(1699));
    expect(rowsOf()).toEqual(['3', '3']);
  });

  it('are two by two on a phone, as at any size', () => {
    setWindowWidth(390);
    renderKpis(large());
    expect(rowsOf()).toEqual(['3', '3', '3', '3', '3', '3']);
  });
});

describe('the tiles on a phone', () => {
  beforeEach(() => setWindowWidth(390));

  it('are two by two, with no icon', () => {
    renderKpis();
    expect(rowsOf()).toEqual(['3', '3', '3', '3', '3', '3']);
    // The help of the two expressions is all that has one.
    const drawn = [...document.querySelectorAll('svg')].filter((svg) => !svg.closest('button'));
    expect(drawn).toEqual([]);
  });

  it('leave the fifth a row of its own', async () => {
    const none = Promise.resolve({ name: '', points: [] });
    renderKpis({ ...sourceOf({ hosts: SITE }), queryRange: () => none });
    await waitFor(() => expect(rowsOf()).toEqual(['3', '3', '3', '3', '6']));
  });
});
