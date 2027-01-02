import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { checkShort } from '../../data/checks';
import { formatDuration } from '../../data/age';
import { LOG_LEVELS } from '../../data/logLevels';
import type { LogQuery } from '../../data/logQuery';
import type { DataSource } from '../../data/source';
import { DataSourceProvider } from '../../data/source';
import type { LogLine, ReadState } from '../../data/model';
import type { HostInput } from '../../data/production';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { hostFixture, wholeDetail } from '../../data/fixtures/hosts';
import type { GpuPresence } from './gpus';
import { JobsCard } from './JobsCard';
import { LatestLogs } from './LatestLogs';
import { MetricsCard } from './MetricsCard';
import { OverviewTab } from './OverviewTab';
import { ProbesSummary } from './ProbesSummary';
import { createJobsOn } from './jobsOn';
import type { HostSection } from './sections';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { PreferencesContext } from '../../app/preferencesContext';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

/** The cards link to a section with the page's parameters: they render under the host's route. */
const render = (ui: ReactElement, can = CAN_ALL, at = '/hosts/c017') =>
  rtlRender(ui, {
    wrapper: ({ children }) => (
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
        <MemoryRouter initialEntries={[at]}>{children}</MemoryRouter>
      </RoleContext>
    ),
  });

/** A read that answered. */
const READ: ReadState = { asOf: 1, failure: null };
const HOST = hostFixture('c017').detail.host;

describe('ProbesSummary', () => {
  const show = (name: Parameters<typeof hostFixture>[0]) => {
    const { detail } = hostFixture(name);
    const now = (detail.supervision.lastProbe ?? NOW) + 120_000;
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={detail.supervision}
        now={now}
      />
    );
    return { supervision: detail.supervision };
  };

  it('c017: "1 of 10 failed", the failed check with its whole output, then one line of the 9 others', () => {
    const { detail } = hostFixture('c017');
    const failing = detail.supervision.probes.find((p) => p.ok === false)!;
    const { supervision } = show('c017');
    expect(screen.getByText('1 of 10 failed')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Critical');
    expect(items[0]).toHaveTextContent(failing.label);
    expect(items[0]).toHaveTextContent(checkShort(failing.id));
    expect(within(items[0]!).getByText(checkShort(failing.id))).toHaveClass('font-mono');
    expect(items[0]).toHaveTextContent('last run');
    const pre = items[0]!.querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre!.textContent).toBe(failing.output);
    const passed = supervision.probes.filter((p) => p.ok === true);
    expect(passed).toHaveLength(9);
    expect(
      screen.getByText(`9 others pass: ${passed.map((p) => p.label).join(', ')}`)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'All 10' })).toHaveAttribute(
      'href',
      '/hosts/c017/probes'
    );
  });

  it('says "1 other passes" when exactly one check passes', () => {
    const { detail } = hostFixture('c017');
    const base = detail.supervision;
    const keep = base.probes.find((p) => p.ok === true)!;
    const probes = base.probes.map((p) =>
      p.ok === true && p !== keep ? { ...p, ok: false, output: 'bad' } : p
    );
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...base, probes }}
        now={base.lastProbe!}
      />
    );
    expect(screen.getByText(`1 other passes: ${keep.label}`)).toBeInTheDocument();
  });

  it('puts the checks that never ran after the failed ones', () => {
    const { detail } = hostFixture('c017');
    const base = detail.supervision;
    const probes = [
      { ...base.probes[0]!, ok: null, output: '', id: 'zzz', label: 'Never run' },
      ...base.probes.slice(1),
    ];
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...base, probes }}
        now={base.lastProbe!}
      />
    );
    const items = screen.getAllByRole('listitem');
    const text = items.map((i) => i.textContent ?? '');
    const unknown = text.findIndex((t) => t.includes('Never run'));
    const failed = text.findIndex((t) => t.includes('Critical'));
    expect(failed).toBeGreaterThanOrEqual(0);
    expect(unknown).toBeGreaterThan(failed);
    expect(items[unknown]).toHaveTextContent('Unknown');
    expect(screen.getByText('1 of 10 failed')).toBeInTheDocument();
  });

  it('puts a probe that was not checked after the failed ones, with what it wrote', () => {
    const base = hostFixture('c017').detail.supervision;
    const skipped = { ok: null, notChecked: true, output: 'No value for c017 in Prometheus' };
    const probes = base.probes.map((p, i) =>
      i === 0 ? { ...p, ok: null } : p.id === 'check_bmc' ? { ...p, ...skipped } : p
    );
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...base, probes }}
        now={base.lastProbe! + 120_000}
      />
    );
    const items = screen.getAllByRole('listitem');
    const badges = items.map((i) => i.querySelector('span')!.textContent);
    expect(badges).toEqual(['Critical', 'Not checked', 'Unknown']);
    expect(items[1]).toHaveTextContent(/BMC answers bmc/);
    expect(items[1]).toHaveTextContent(/last run .*ago/);
    expect(items[1]!.querySelector('pre')).toHaveTextContent('No value for c017 in Prometheus');
    expect(items[2]).toHaveTextContent('not run yet');
    expect(screen.getByText('1 of 10 failed')).toBeInTheDocument();
  });

  it('says what a probe not checked found when it was last checked', () => {
    const base = hostFixture('c001').detail.supervision;
    const skipped = { ok: null, notChecked: true, output: 'No value' };
    const at = base.lastProbe! - 600_000;
    const probes = base.probes.map((p, i) =>
      i === 0
        ? { ...p, ...skipped, lastChecked: { ok: false, at } }
        : i === 1
          ? { ...p, ...skipped }
          : p
    );
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...base, probes }}
        now={base.lastProbe!}
      />
    );
    const [failed, unknown] = screen.getAllByRole('listitem');
    expect(failed).toHaveTextContent(/Failed when last checked, (\d+ \w{3} )?\d\d:\d\d/);
    expect(unknown).not.toHaveTextContent(/when last checked/);
  });

  it('does not call a host without fault when a probe was not checked', () => {
    const base = hostFixture('c001').detail.supervision;
    const probes = base.probes.map((p, i) =>
      i === 0 ? { ...p, ok: null, notChecked: true, output: 'No value' } : p
    );
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...base, probes }}
        now={base.lastProbe!}
      />
    );
    expect(screen.getByText(`${probes.length - 1} of ${probes.length} passed`)).toBeInTheDocument();
    expect(screen.getByText('Not checked')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Checks' })).toBeNull();
  });

  it('says the time of the pass on the failed row, not in the header', () => {
    show('c017');
    expect(screen.queryByText(/^Last pass/)).toBeNull();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/last run .*ago/);
  });

  it('all passed: "10 of 10 passed", a list named Checks with the 10 labels in order, and "Last pass"', () => {
    const { detail } = hostFixture('c001');
    const supervision = {
      ...detail.supervision,
      lastProbe: NOW,
      probes: detail.supervision.probes.map((p) => ({ ...p, ok: true, output: '' })),
    };
    render(
      <ProbesSummary oneLineEach host={HOST} read={READ} supervision={supervision} now={NOW} />
    );
    expect(screen.getByText('10 of 10 passed')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Checks' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(supervision.probes.map((p) => p.label));
    expect(screen.getByText(/^Last pass/)).toBeInTheDocument();
    expect(screen.queryByText(/failed$/)).toBeNull();
  });

  it('says "Never probed" with its sentence', () => {
    show('never-probed');
    expect(screen.getByText('Never probed')).toBeInTheDocument();
    expect(
      screen.getByText('The loop has not reached this host yet. Probe now runs its checks.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/ of \d+ (passed|failed)$/)).toBeNull();
  });

  it('names no Probe now where BBUI cannot start one', () => {
    const { supervision } = hostFixture('never-probed').detail;
    render(
      <ProbesSummary oneLineEach host={HOST} read={READ} supervision={supervision} now={NOW} />,
      CAN_NOTHING
    );
    expect(screen.getByText('The loop has not reached this host yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Probe now/)).toBeNull();
  });

  it('says that a host "Never probed" could not be read again', () => {
    const { supervision } = hostFixture('never-probed').detail;
    const failure = {
      kind: 'down',
      message: 'Supervision does not answer.',
      since: 2,
      count: 2,
      refusedLogin: false,
    } as const;
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={{ asOf: 1, failure }}
        supervision={supervision}
        now={NOW}
      />
    );
    expect(screen.getByText('Never probed')).toBeInTheDocument();
    expect(screen.getByText('Could not refresh: Supervision does not answer.')).toBeVisible();
  });

  it('gives no success to a pass that ran no check', () => {
    const { supervision } = hostFixture('c001').detail;
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={READ}
        supervision={{ ...supervision, probes: [] }}
        now={NOW}
      />
    );
    const badge = screen.getByText('0 of 0 passed').parentElement!;
    expect(badge.outerHTML).not.toMatch(/green|success/);
  });

  it('says why Supervision gives nothing of the host, and counts nothing', () => {
    render(
      <ProbesSummary
        oneLineEach
        host={HOST}
        read={{ asOf: null, failure: null }}
        supervision={null}
        now={NOW}
      />
    );
    expect(screen.getByText('No data yet from Supervision')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('href', '/hosts/c017/probes');
    expect(screen.queryByText('Never probed')).toBeNull();
  });
});

function mountMetrics(source: DataSource, host: string, url: string, paused = false) {
  rtlRender(
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <MetricsCard host={host} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
}

describe('MetricsCard', () => {
  it("shows four charts, Load (1 min), Memory used, Temperature, Power (BMC), on the page's range", async () => {
    mountMetrics(createSimulatorSource(createWorld(NOW + 1234)), 'c001', '/hosts/c001?range=6h');
    for (const title of ['Load (1 min)', 'Memory used', 'Temperature', 'Power (BMC)']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(await screen.findAllByLabelText(/, last 6 hours$/)).toHaveLength(4);
    expect(screen.getByRole('heading', { level: 2, name: 'Metrics' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Metrics' })).toHaveAttribute(
      'href',
      '/hosts/c001/metrics?range=6h'
    );
  });

  it('says the thresholds of the rules that cover the host, and none under Load or Power', async () => {
    mountMetrics(createSimulatorSource(createWorld(NOW + 1234)), 'mg1', '/hosts/mg1?range=30m');
    await screen.findAllByLabelText(/, last 30 minutes$/);
    expect(await screen.findByText('warning 90 %, critical 95 %')).toBeInTheDocument();
    expect(await screen.findByText('warning 75 °C, critical 85 °C')).toBeInTheDocument();
    expect(screen.getAllByText(/^warning /)).toHaveLength(2);
  });

  it('says nothing under the Memory of a compute node, which no rule covers', async () => {
    mountMetrics(createSimulatorSource(createWorld(NOW + 1234)), 'c001', '/hosts/c001?range=30m');
    expect(await screen.findByText('warning 75 °C, critical 85 °C')).toBeInTheDocument();
    expect(screen.getAllByText(/^warning /)).toHaveLength(1);
  });

  it('says "No sample", and nothing of the rules, on a metric with no value', async () => {
    const source = createSimulatorSource(createWorld(NOW + 1234));
    const queryRange: DataSource['queryRange'] = async (q) => ({
      ...(await source.queryRange(q)),
      points: [],
    });
    mountMetrics({ ...source, queryRange }, 'mg1', '/hosts/mg1?range=30m');
    expect(await screen.findAllByText('No sample')).toHaveLength(3);
    expect(screen.queryByText(/^warning /)).toBeNull();
  });

  it('says "No sample: the BMC does not answer" on c330', async () => {
    mountMetrics(createSimulatorSource(createWorld(NOW + 1234)), 'c330', '/hosts/c330?range=30m');
    expect(await screen.findByText('No sample: the BMC does not answer')).toBeInTheDocument();
  });
});

describe('JobsCard', () => {
  const world = createWorld(NOW + 1234);
  const source = createSimulatorSource(world);
  const snap = source.getSnapshot();
  const jobsOn = createJobsOn();
  const now = snap.now;
  const g042 = { detail: wholeDetail(source.hostDetail('g042')), sources: snap.sources };

  it("draws g042's jobs in a table: Job, Name, User, Partition, CPUs and Runtime, at most three rows", () => {
    const jobs = jobsOn(snap.jobs.running, 'g042');
    expect(jobs.length).toBeGreaterThan(0);
    render(<JobsCard input={g042} jobs={jobs} read={READ} now={now} />);
    const table = screen.getByRole('table', { name: 'Jobs on g042' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent?.trim())
    ).toEqual(['Job', 'Name', 'User', 'Partition', 'CPUs', 'Runtime']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(Math.min(3, jobs.length));
    const first = jobs[0]!;
    const cells = within(rows[0]!)
      .getAllByRole('cell')
      .map((c) => c.textContent?.trim());
    expect(cells).toEqual([
      String(first.id),
      first.name,
      first.user,
      first.partition,
      first.cpus === null ? '—' : String(first.cpus),
      first.start === null ? '—' : formatDuration(now - first.start),
    ]);
    // Three rows are read as they are: no sort, no filter. Their height follows Customize.
    expect(within(table).queryByRole('button')).not.toBeInTheDocument();
    expect(table.closest('[data-density]')).toBeNull();
    expect(screen.getByText('running on g042')).toBeInTheDocument();
    expect(within(rows[0]!).getByText(String(first.id))).toHaveClass('font-mono');
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/hosts/c017/jobs');
  });

  it('leaves the partition out of a narrow card', () => {
    const jobs = jobsOn(snap.jobs.running, 'g042');
    render(<JobsCard input={g042} jobs={jobs} read={READ} now={now} isNarrow />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual([
      'Job',
      'Name',
      'User',
      'CPUs',
      'Runtime',
    ]);
  });

  it('shows — in CPUs and Runtime for a job with no cpus and no start', () => {
    const job = {
      ...snap.jobs.running[0]!,
      id: 7,
      name: 'pending_io',
      user: 'jdoe',
      start: null,
      cpus: null,
    };
    render(<JobsCard input={g042} jobs={[job]} read={READ} now={now} />);
    const cells = within(screen.getAllByRole('row')[1]!).getAllByRole('cell');
    expect(cells[4]).toHaveTextContent('—');
    expect(cells[5]).toHaveTextContent('—');
  });

  it('caps the table at three jobs', () => {
    const base = snap.jobs.running[0]!;
    const jobs = [1, 2, 3, 4].map((id) => ({ ...base, id, start: now - id * 60_000 }));
    render(<JobsCard input={g042} jobs={jobs} read={READ} now={now} />);
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });

  // With no job, one line of text; the Jobs tab keeps its empty state.
  it('says why a node just resumed has no job', () => {
    const { detail, ...rest } = hostFixture('c017');
    const host = { ...detail.host, slurm: 'resuming' as const };
    render(
      <JobsCard input={{ ...rest, detail: { ...detail, host } }} jobs={[]} read={READ} now={now} />
    );
    expect(
      screen.getByText('No job runs on c017. Waiting for its slurmd to answer.')
    ).toBeInTheDocument();
  });

  it('says "No job: c017 is drained, Slurm sends it none." in one line, with no meta', () => {
    render(<JobsCard input={hostFixture('c017')} jobs={[]} read={READ} now={now} />);
    expect(screen.getByText('No job: c017 is drained, Slurm sends it none.')).toBeInTheDocument();
    expect(screen.queryByText(/^running on/)).toBeNull();
  });

  it('says draining, not drained, while Slurm still runs jobs on the node', () => {
    const { detail, ...rest } = hostFixture('c017');
    const host = { ...detail.host, draining: true };
    render(
      <JobsCard input={{ ...rest, detail: { ...detail, host } }} jobs={[]} read={READ} now={now} />
    );
    expect(
      screen.getByText('No job listed: c017 is draining, no new job starts.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/drained/)).toBeNull();
  });

  it("says io01's sentence: not a Slurm node", () => {
    render(<JobsCard input={hostFixture('io01')} jobs={[]} read={READ} now={now} />);
    expect(
      screen.getByText('No job runs on io01. Not a Slurm node: no job runs here.')
    ).toBeInTheDocument();
  });

  it('says "No data yet from Slurm", not "Not a Slurm node", when Slurm never answered', () => {
    render(<JobsCard input={hostFixture('never-slurm')} jobs={[]} read={READ} now={now} />);
    expect(screen.getByText('No job runs on c001. No data yet from Slurm.')).toBeInTheDocument();
    expect(screen.queryByText(/Not a Slurm node/)).toBeNull();
  });

  it('gives no last state of a stale Slurm: no fresh data since, not drained', () => {
    const input = hostFixture('stale-slurm');
    expect(input.detail.host.slurm).toBe('drain');
    render(<JobsCard input={input} jobs={[]} read={READ} now={now} />);
    expect(
      screen.getByText(/^No job runs on \w+\. No fresh data from Slurm since .+\.$/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/drained/)).toBeNull();
  });
});

describe('LatestLogs', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const line = (n: number, text: string, level: LogLine['level'] = 'error'): LogLine => ({
    id: `l${n}`,
    ts: NOW - (10 - n) * 60_000,
    host: 'c017',
    unit: 'kernel',
    level,
    text,
  });
  const info = (n: number, age: number): LogLine => ({ ...line(n, 'one', 'info'), ts: NOW - age });

  const countLogs = vi.fn<DataSource['countLogs']>(async () => ({
    error: 356,
    warning: 30,
    info: 0,
  }));

  /** The card on a Loki that answers `answer`, with the questions it got. */
  async function card(
    answer: (q: LogQuery) => LogLine[] | Promise<LogLine[]>,
    times: 'local' | 'utc' = 'local',
    at?: string
  ) {
    countLogs.mockClear();
    const queryLogs = vi.fn(async (q: LogQuery) => answer(q));
    const source = {
      ...createSimulatorSource(),
      getSnapshot: () => ({ now: NOW }),
      queryLogs,
      countLogs,
    } as unknown as DataSource;
    render(
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <DataSourceProvider source={source}>
          <LatestLogs host="c017" />
        </DataSourceProvider>
      </PreferencesContext>,
      CAN_ALL,
      at
    );
    await act(async () => {});
    return queryLogs;
  }
  const NONE = { host: '', group: '', rack: '', unit: '', contains: '', only: 'c017' };

  it('is titled Logs, with the last lines of every level in a log named for the host', async () => {
    const queryLogs = await card(() => [line(1, 'one', 'info'), line(2, 'two', 'warning')]);
    expect(screen.getByRole('heading', { level: 2, name: 'Logs' })).toBeInTheDocument();
    expect(screen.getByText('the last lines, 24 h')).toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'Last lines of c017' });
    expect(log).toHaveTextContent('one');
    expect(log).toHaveTextContent('two');
    expect(log).toHaveTextContent('kernel');
    expect(within(log).getByText('WARN')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Logs' })).getByRole('link', { name: 'Logs' })
    ).toHaveAttribute('href', '/hosts/c017/logs?range=24h');
    expect(queryLogs.mock.calls.map(([q]) => q)).toEqual([
      { ...NONE, levels: [], windowMs: DAY, limit: 50 },
    ]);
  });

  it('asks for the oldest line of the host when it has no line in 24 h', async () => {
    const queryLogs = await card(() => []);
    expect(queryLogs.mock.calls.map(([q]) => q)).toEqual([
      { ...NONE, levels: [], windowMs: DAY, limit: 50 },
      { ...NONE, levels: [], windowMs: 7 * DAY, limit: 1, oldest: true },
    ]);
    expect(screen.getByText('No line from c017 in what Loki holds now.')).toBeInTheDocument();
    expect(screen.queryByText(/last 24 h/)).toBeNull();
    expect(screen.queryByRole('log')).toBeNull();
  });

  it('says "in the last 24 h" when Loki has an older line of the host', async () => {
    await card((q) => (q.oldest ? [info(1, 2 * DAY)] : []));
    expect(screen.getByText('No line from c017 in the last 24 h.')).toBeInTheDocument();
    expect(screen.queryByRole('log')).toBeNull();
  });

  const level = (name: string) =>
    within(screen.getByRole('group', { name: 'Level' })).getByRole('button', {
      name: new RegExp(`^${name}`),
    });
  const press = async (name: string) => {
    fireEvent.click(level(name));
    await act(async () => {});
  };
  const toLogs = () => screen.getByRole('link', { name: 'Logs' });

  it('shows the levels that are on, and its link opens the section with them', async () => {
    const queryLogs = await card(() => [line(1, 'one')]);
    for (const name of LOG_LEVELS) expect(level(name)).toHaveAttribute('aria-pressed', 'true');
    expect(level('error')).toHaveAccessibleName('error, 356 lines');
    await press('info');
    expect(level('info')).toHaveAttribute('aria-pressed', 'false');
    // Counted over the day of the card, once, whatever the levels.
    expect(countLogs.mock.calls.map(([q]) => q)).toEqual([{ ...NONE, levels: [], windowMs: DAY }]);
    expect(queryLogs.mock.lastCall![0]).toEqual({
      ...NONE,
      levels: ['error', 'warning'],
      windowMs: DAY,
      limit: 50,
    });
    expect(toLogs()).toHaveAttribute('href', '/hosts/c017/logs?level=error%2Cwarning&range=24h');
    await press('warning');
    // The last one on stays on.
    await press('error');
    expect(queryLogs.mock.lastCall![0].levels).toEqual(['error']);
    expect(toLogs()).toHaveAttribute('href', '/hosts/c017/logs?level=error&range=24h');
    await press('warning');
    await press('info');
    expect(queryLogs.mock.lastCall![0].levels).toEqual([]);
    expect(toLogs()).toHaveAttribute('href', '/hosts/c017/logs?range=24h');
  });

  it('says that the last 24 h have no error when Loki has older lines of another level', async () => {
    await card((q) => {
      if (q.oldest) return [info(1, 2 * DAY)];
      return q.levels.length === 0 ? [line(1, 'one', 'info')] : [];
    });
    await press('info');
    await press('warning');
    expect(screen.getByText('No error line from c017 in the last 24 h.')).toBeInTheDocument();
  });

  it('starts with every level, whatever the address keeps of the Logs section', async () => {
    await card(() => [line(1, 'one')], 'local', '/hosts/c017?range=6h&level=error&contains=oom');
    for (const name of LOG_LEVELS) expect(level(name)).toHaveAttribute('aria-pressed', 'true');
    // The lines of the card: no text looked for, and its 24 h.
    expect(toLogs()).toHaveAttribute('href', '/hosts/c017/logs?range=24h');
  });

  it('says which lines it has none of', async () => {
    const queryLogs = await card((q) => (q.levels.length === 0 ? [line(1, 'one', 'info')] : []));
    await press('info');
    // Loki may have lost what is older than the line of ten minutes ago.
    expect(
      screen.getByText('No error or warning line from c017 in what Loki holds now.')
    ).toBeInTheDocument();
    expect(queryLogs.mock.lastCall![0]).toMatchObject({ levels: [], oldest: true });
    await press('warning');
    expect(screen.getByText('No error line from c017 in what Loki holds now.')).toBeInTheDocument();
  });

  const NOTHING = /No .*line from/;

  it('says that it is loading, and nothing of the lines, before the first answer', async () => {
    await card(() => new Promise(() => {}));
    expect(screen.getByText('Loading lines…')).toBeInTheDocument();
    expect(screen.queryByText(NOTHING)).toBeNull();
  });

  it.each([
    ['the last lines', () => Promise.reject(new Error('Loki does not answer.'))],
    [
      'the oldest line',
      (q: LogQuery) => (q.oldest ? Promise.reject(new Error('Loki does not answer.')) : []),
    ],
  ])('says why when Loki does not give %s, and nothing of the lines', async (_, answer) => {
    await card(answer);
    expect(screen.getByText('Could not read the logs: Loki does not answer.')).toBeInTheDocument();
    expect(screen.queryByText('Loading lines…')).toBeNull();
    expect(screen.queryByText(NOTHING)).toBeNull();
  });

  it('asks again every 30 s, and keeps its lines when Loki stops', async () => {
    vi.useFakeTimers();
    try {
      let isUp = true;
      const queryLogs = await card(async () => {
        if (!isUp) throw new Error('Loki does not answer.');
        return [line(1, 'one')];
      });
      isUp = false;
      await act(() => vi.advanceTimersByTimeAsync(29_999));
      expect(queryLogs).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(queryLogs).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('log')).toHaveTextContent('one');
      expect(screen.getByText('Could not refresh: Loki does not answer.')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says "Times in UTC." once under the title in UTC', async () => {
    await card(() => [line(1, 'one')], 'utc');
    expect(screen.getAllByText(/Times in UTC\./)).toHaveLength(1);
  });

  it('has no UTC note in local time', async () => {
    await card(() => [line(1, 'one')]);
    expect(screen.queryByText(/UTC/)).toBeNull();
  });
});

describe('the three columns of the Overview', () => {
  // One cluster for them all: the cards only read it.
  const simulator = createSimulatorSource(createWorld(NOW + 1234));
  const queryGpus = vi.fn(simulator.queryGpus);
  const source = { ...simulator, queryGpus } as DataSource;
  const snap = simulator.getSnapshot();
  const inputOf = (name: string): HostInput => ({
    detail: wholeDetail(simulator.hostDetail(name)),
    alerts: snap.alerts.filter((a) => a.host === name),
    events: snap.events.filter((e) => e.host === name),
    sources: snap.sources,
    reads: snap.reads,
    now: snap.now,
  });

  /** The Overview of `name`, with the GPUs the page found on it. */
  async function overview(
    name: string,
    gpus: GpuPresence | null,
    absent: HostSection[] = [],
    todo?: () => ReactElement
  ) {
    queryGpus.mockClear();
    rtlRender(
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <MemoryRouter initialEntries={[`/hosts/${name}`]}>
            <OverviewTab
              input={inputOf(name)}
              known={new Set(['rack', 'hw', 'os'])}
              jobs={[]}
              jobsRead={READ}
              paused={false}
              onLogbook={() => {}}
              gpus={gpus}
              absent={new Set(absent)}
              todo={todo}
            />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    );
    // The four charts have drawn: every query of the cards has answered.
    await waitFor(() => expect(screen.getAllByLabelText(/, last 30 minutes$/)).toHaveLength(4));
  }

  const card = (title: string) => screen.getByRole('region', { name: title });
  /** The titles of each column's cards, from the left. */
  const columns = () =>
    [...card('Metrics').closest('.grid')!.children].map((column) =>
      within(column as HTMLElement)
        .getAllByRole('region')
        .map((region) => within(region).getByRole('heading', { level: 2 }).textContent?.trim())
    );

  it('puts what there is to do, then the measures, then what happened', async () => {
    await overview('g042', { inTrouble: 0, total: 4 });
    await screen.findByText('4 × H100 · dcgm-exporter, now');
    expect(columns()).toEqual([
      ['Probes', 'Jobs', 'Identity'],
      ['Metrics', 'GPUs'],
      ['Journal', 'Logs'],
    ]);
  });

  it('has no GPUs card and asks nothing of them on a host with none', async () => {
    await overview('c017', null);
    expect(columns()).toEqual([['Probes', 'Jobs', 'Identity'], ['Metrics'], ['Journal', 'Logs']]);
    expect(queryGpus).not.toHaveBeenCalled();
  });

  it('puts the to-do card of a host that is out first', async () => {
    await overview('c017', null, [], () => <section aria-label="To do">To do</section>);
    const [left] = card('Metrics').closest('.grid')!.children;
    expect(left!.firstElementChild).toBe(screen.getByRole('region', { name: 'To do' }));
  });

  it('has no card for a pack or a tool that the site does not have', async () => {
    await overview('c017', null, ['probes', 'jobs', 'logs']);
    expect(columns()).toEqual([['Identity'], ['Metrics'], ['Journal']]);
  });
});
