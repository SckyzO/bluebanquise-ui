import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Blockage } from '../../app/blockage';
import { DirectorProvider } from '../../app/directorContext';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import {
  LoginBlockedContext,
  LoginRefusedContext,
  RoleContext,
  roleValue,
  type Role,
} from '../../app/role';
import { ToolsContext } from '../../app/site';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ReadFailure, Snapshot, SourceTile } from '../../data/model';
import { HALF_HOUR_MS, HALF_HOURS, type JobsDay, type ServiceJobs } from '../../data/servicesDay';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import {
  serviceMarks,
  serviceRow,
  serviceRows,
  servicesWindow,
  servicesWord,
} from './fixtures/services';
import { ServicesLine } from './ServicesLine';

const line = (
  source: DataSource,
  role: Role = 'operator',
  tools: readonly OptionalTool[] = OPTIONAL_TOOLS
) => (
  <DataSourceProvider source={source}>
    <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
      <ToolsContext value={new Set(tools)}>
        <MemoryRouter>
          <ServicesLine />
        </MemoryRouter>
      </ToolsContext>
    </RoleContext>
  </DataSourceProvider>
);
const mount = (
  source: DataSource = createSimulatorSource(),
  role?: Role,
  tools?: readonly OptionalTool[]
) => render(line(source, role, tools));

// The simulator with some sources replaced, and some reads.
function withSources(
  change: (from: Snapshot) => Partial<Snapshot['sources']>,
  reads: Partial<Snapshot['reads']> = {},
  more: (from: Snapshot) => Partial<Snapshot> = () => ({})
): DataSource {
  const source = createSimulatorSource();
  let last: { from: Snapshot; to: Snapshot } | null = null;
  return {
    ...source,
    getSnapshot() {
      const from = source.getSnapshot();
      if (last?.from !== from) {
        const sources = { ...from.sources, ...change(from) };
        const to = { ...from, sources, reads: { ...from.reads, ...reads }, ...more(from) };
        last = { from, to };
      }
      return last.to;
    },
  };
}

const NEVER: SourceTile = {
  text: '',
  asOf: 0,
  refresh: null,
  failure: null,
};

const DOWN: ReadFailure = {
  kind: 'down',
  message: 'It does not answer.',
  since: 0,
  count: 2,
  refusedLogin: false,
};

/** The mark of a line, or of the word: the class that colors it. */
const mark = (of: HTMLElement) => of.querySelector('svg')!.getAttribute('class')!;

/** What a line says in the place of its marks. */
const UNMEASURED = 'No history: nothing measures it';
const READING = 'Reading the history';

const ALL = ['Supervision', 'Operation', 'Slurm', 'Alertmanager', 'Prometheus', 'Loki'];

describe('the word of the services', () => {
  it('counts the six while they answer', () => {
    mount();
    expect(servicesWord()).toHaveTextContent(/^6 services OK$/);
    expect(mark(servicesWord())).toContain('text-green');
  });

  it('counts five for a viewer, and on a site without Loki', () => {
    const { unmount } = mount(createSimulatorSource(), 'viewer');
    expect(servicesWord()).toHaveTextContent(/^5 services OK$/);
    unmount();
    mount(createSimulatorSource(), 'operator', []);
    expect(servicesWord()).toHaveTextContent(/^5 services OK$/);
  });

  it('says how many are well, with the mark of the worst', () => {
    const old = (from: Snapshot) => ({
      operation: { ...from.sources.operation, asOf: from.now - 600_000 },
    });
    const { unmount } = mount(withSources(old));
    expect(servicesWord()).toHaveTextContent(/^5 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-amber');
    unmount();
    const pending = { asOf: 0, failure: DOWN };
    mount(withSources(old, { pending }));
    expect(servicesWord()).toHaveTextContent(/^4 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-red');
  });

  it('says that it is checking until each has answered or failed', () => {
    mount(withSources(() => ({}), { pending: { asOf: null, failure: null } }));
    expect(servicesWord()).toHaveTextContent(/^Checking the services$/);
    expect(serviceRow('Prometheus')).toHaveTextContent(
      `no data yet${READING}No answer yet from Prometheus.`
    );
  });

  it('says what is wrong at once, whatever else it waits for', () => {
    const audit = { asOf: null, failure: null };
    mount(withSources(() => ({}), { pending: { asOf: 0, failure: DOWN }, audit }));
    expect(servicesWord()).toHaveTextContent(/^4 of 6 services OK$/);
    expect(mark(servicesWord())).toContain('text-red');
  });

  it('gives way to the banner of a login that is refused or blocked', () => {
    const source = createSimulatorSource();
    const page = (refused: boolean, blocked: Blockage | null) => (
      <LoginRefusedContext value={refused}>
        <LoginBlockedContext value={blocked}>{line(source)}</LoginBlockedContext>
      </LoginRefusedContext>
    );
    const { rerender } = render(page(true, null));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, { reason: 'Too many failed logins', until: 0 }));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, null));
    expect(servicesWord()).toBeVisible();
  });
});

describe('while BBUI itself does not answer', () => {
  const MINUTE = 60_000;
  const silent =
    (onlyErrors = false) =>
    ({ now }: Snapshot) => ({ bbui: { since: now - 5 * MINUTE, failedAt: now, onlyErrors } });

  it('says that the services are not known, in gray', () => {
    mount(withSources(() => ({}), { pending: { asOf: 0, failure: DOWN } }, silent()));
    expect(servicesWord()).toHaveTextContent(/^Services not known$/);
    expect(mark(servicesWord())).toContain('text-(--color-text-muted)');
  });

  it('has the reason in the window, and when each last answered', () => {
    const lastRead = (from: Snapshot) => ({
      ...silent()(from),
      reads: {
        ...from.reads,
        supervisionSummary: { asOf: from.now - 5 * MINUTE, failure: DOWN },
      },
    });
    mount(withSources(() => ({}), {}, lastRead));
    expect(servicesWindow()).toHaveTextContent(
      /^Services, the last 24 hoursNot knownBBUI does not answer, so it cannot say how they are\.Supervision/
    );
    expect(serviceRow('Supervision')).toHaveTextContent(
      /^SupervisionOK 5 min agoNo history while BBUI does not answer$/
    );
    for (const name of ALL) {
      expect(mark(serviceRow(name))).toContain('text-(--color-text-muted)');
    }
  });

  it('says so when it gives only errors', () => {
    mount(withSources(() => ({}), {}, silent(true)));
    expect(servicesWord()).toHaveTextContent(/^Services not known$/);
    expect(servicesWindow()).toHaveTextContent(
      'Not knownBBUI gives only errors, so it cannot say how they are.'
    );
    expect(serviceRow('Loki')).toHaveTextContent(UNMEASURED);
    expect(serviceRow('Prometheus')).toHaveTextContent('No history while BBUI gives only errors');
  });

  it('is checking the services once it is back, until each is asked', () => {
    const failure = { ...DOWN, toolSince: null, unsure: true as const };
    mount(withSources(() => ({}), { pending: { asOf: 0, failure } }));
    expect(servicesWord()).toHaveTextContent(/^Checking the services$/);
    expect(servicesWindow()).toHaveTextContent(/^Services, the last 24 hoursCheckingSupervision/);
    expect(serviceRow('Prometheus')).toHaveTextContent(/^PrometheusOK .+ ago/);
  });
});

describe('the window of the services', () => {
  it('has one line for each while all is well, with how old it is', () => {
    mount();
    expect(
      serviceRows().map((row) => ALL.find((name) => row.textContent.startsWith(name)))
    ).toEqual(ALL);
    expect(serviceRow('Slurm')).toHaveTextContent(
      /^SlurmOK, \d+ s agoNo history: nothing measures it$/
    );
    expect(servicesWindow()).toHaveTextContent(/^Services, the last 24 hoursAll answerSupervision/);
    for (const name of ALL) expect(mark(serviceRow(name))).toContain('text-green');
  });

  it('says what is wrong with one, since when and what it costs', () => {
    const simulated = createSimulatorSource();
    mount(simulated);
    act(() => simulated.director.stopPrometheus(true));
    expect(serviceRow('Prometheus')).toHaveTextContent(
      /down, \d+ sNo history while Prometheus does not answerNo charts, no CPU and GPU numbers, and no new alert can fire\. Prometheus .+\.$/
    );
    expect(servicesWindow()).toHaveTextContent(/^Services, the last 24 hours5 of 6 OK/);
    expect(mark(serviceRow('Prometheus'))).toContain('text-red');
    expect(mark(serviceRow('Loki'))).toContain('text-green');
  });

  it('gives the age of old data', () => {
    mount(
      withSources((from) => ({
        slurm: { ...from.sources.slurm, asOf: from.now - 600_000 },
      }))
    );
    expect(serviceRow('Slurm')).toHaveTextContent(
      /old, 10 minNo history: nothing measures itThe node states and the jobs may have changed since\.$/
    );
    expect(mark(serviceRow('Slurm'))).toContain('text-amber');
  });

  it('says that a Slurm pack could not read Slurm', () => {
    const text = 'Slurm not read: sinfo: error: Unable to contact slurm controller';
    mount(withSources((from) => ({ slurm: { ...from.sources.slurm, text } })));
    expect(serviceRow('Slurm')).toHaveTextContent(`${text}.`);
    expect(servicesWord()).toHaveTextContent('5 of 6 services OK');
  });

  it('says why one is not counted', () => {
    const absent = { ...NEVER, failure: { ...DOWN, kind: 'absent' as const } };
    const { unmount } = mount(
      withSources(() => ({ slurm: absent })),
      'viewer'
    );
    expect(servicesWord()).toHaveTextContent('4 services OK');
    expect(serviceRow('Slurm')).toHaveTextContent(/^SlurmNot installed on this site$/);
    expect(serviceRow('Loki')).toHaveTextContent(/^LokiFor operators only$/);
    unmount();
    mount(createSimulatorSource(), 'viewer', []);
    expect(serviceRow('Loki')).toHaveTextContent(/^LokiNot configured on this site$/);
  });

  it('closes on Escape, and gives the focus back to the word', () => {
    mount();
    act(() => servicesWord().focus());
    expect(servicesWindow()).toBeVisible();
    expect(servicesWord()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(servicesWindow(), { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Services' })).toBeNull();
    expect(servicesWord()).toHaveFocus();
  });
});

// Minutes of the demo, a minute of which can take a slow runner a second.
describe('the last 24 hours in the window', { timeout: 20_000 }, () => {
  const MINUTE = 60_000;
  const JOBS = { supervision: 'bluebanquise_supervision', prometheus: 'prometheus_master' };
  type Up = boolean | null;
  /** A day of a job: up, but for the half hours given, counted back from the last one, 0. */
  const day = (but: Record<number, Up> = {}): Up[] =>
    Array.from({ length: HALF_HOURS }, (_, i) => {
      const back = HALF_HOURS - 1 - i;
      return back in but ? but[back]! : true;
    });
  const WELL = { [JOBS.supervision]: day(), alertmanager: day(), [JOBS.prometheus]: day() };
  const answer = (up: Record<string, Up[]>) =>
    vi.fn(({ end }: { jobs: string[]; end: number }): Promise<JobsDay> =>
      Promise.resolve({ end, up: new Map(Object.entries(up)) })
    );
  const refusal = (message = 'bad_data') => Promise.reject<JobsDay>(new Error(message));
  /** The demo, whose Prometheus gives `up`. */
  function asked(up: Record<string, Up[]> = WELL) {
    const simulated = createSimulatorSource();
    const query = answer(up);
    return { ...simulated, queryServicesDay: query };
  }
  const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
  const open = async () => {
    servicesWindow();
    await settle();
  };
  const close = () => fireEvent.click(servicesWord());
  const withJobs = (source: DataSource, jobs: Partial<ServiceJobs>, role?: Role) => {
    const { overview } = DEFAULT_CONFIG;
    const serviceJobs = { ...overview.serviceJobs, ...jobs };
    const config = { ...DEFAULT_CONFIG, overview: { ...overview, serviceJobs } };
    return <ConfigContext value={{ config, warning: null }}>{line(source, role)}</ConfigContext>;
  };
  const fakeTime = () => vi.useFakeTimers({ now: Date.UTC(2027, 0, 1, 9) });
  afterEach(() => void vi.useRealTimers());

  it('asks nothing before the window opens, then every minute, and nothing once it is closed', async () => {
    fakeTime();
    const source = asked();
    mount(source);
    await settle(2 * MINUTE);
    expect(source.queryServicesDay).not.toHaveBeenCalled();
    await open();
    expect(source.queryServicesDay).toHaveBeenCalledTimes(1);
    expect(source.queryServicesDay.mock.lastCall![0]).toMatchObject({
      jobs: [JOBS.supervision, 'alertmanager', JOBS.prometheus],
      end: source.getSnapshot().now,
    });
    await settle(MINUTE);
    expect(source.queryServicesDay).toHaveBeenCalledTimes(2);
    close();
    await settle(3 * MINUTE);
    expect(source.queryServicesDay).toHaveBeenCalledTimes(2);
  });

  it('has 48 marks for each service that Prometheus measures', async () => {
    fakeTime();
    mount(asked({ ...WELL, alertmanager: day({ 3: false, 4: false, 10: null }) }));
    await open();
    for (const name of ['Supervision', 'Prometheus']) {
      expect(serviceMarks(name)).toHaveAccessibleName('Up for the last 24 hours');
      expect(serviceMarks(name).children).toHaveLength(48);
    }
    const marks = [...serviceMarks('Alertmanager').children].map(({ className }) => className);
    expect(serviceMarks('Alertmanager')).toHaveAccessibleName(
      'Down in 2 of the last 48 half hours, not known in 1'
    );
    expect(marks.flatMap((c, i) => (c.includes('bg-red') ? [i] : []))).toEqual([43, 44]);
    expect(marks.flatMap((c, i) => (/bg-(red|green)/.test(c) ? [] : [i]))).toEqual([37]);
    for (const name of ['Operation', 'Slurm', 'Loki']) {
      expect(serviceRow(name)).toHaveTextContent(new RegExp(`${UNMEASURED}$`));
    }
    expect(servicesWindow()).toHaveTextContent(/24 hours agonowOn mg1, by Supervision/);
  });

  it('says that nothing measures a service whose job has no series', async () => {
    fakeTime();
    mount(asked({ [JOBS.prometheus]: day() }));
    await open();
    expect(serviceRow('Supervision')).toHaveTextContent(new RegExp(`${UNMEASURED}$`));
    expect(serviceMarks('Prometheus')).toBeVisible();
  });

  it('asks for the jobs that the site names, and for no one else', async () => {
    fakeTime();
    const source = asked({ ...WELL, loki: day() });
    const { unmount } = render(withJobs(source, { loki: 'loki', alertmanager: null }));
    await open();
    expect(source.queryServicesDay.mock.lastCall![0].jobs).toEqual([
      JOBS.supervision,
      JOBS.prometheus,
      'loki',
    ]);
    expect(serviceMarks('Loki')).toBeVisible();
    expect(serviceRow('Alertmanager')).toHaveTextContent(new RegExp(`${UNMEASURED}$`));
    unmount();
    // A viewer does not read Loki.
    render(withJobs(source, { loki: 'loki' }, 'viewer'));
    await open();
    expect(source.queryServicesDay.mock.lastCall![0].jobs).not.toContain('loki');
  });

  it('asks nothing when the site names no job', async () => {
    fakeTime();
    const source = asked();
    render(withJobs(source, { supervision: null, alertmanager: null, prometheus: null }));
    await open();
    expect(source.queryServicesDay).not.toHaveBeenCalled();
    for (const name of ALL) expect(serviceRow(name)).toHaveTextContent(UNMEASURED);
    expect(servicesWindow()).not.toHaveTextContent('24 hours ago');
  });

  it('is red in the half hours that all lack for Prometheus, gray for the others', async () => {
    fakeTime();
    const hole = { 5: null, 6: null };
    mount(asked({ [JOBS.supervision]: day(hole), [JOBS.prometheus]: day(hole) }));
    await open();
    expect(serviceMarks('Prometheus')).toHaveAccessibleName('Down in 2 of the last 48 half hours');
    expect(serviceMarks('Supervision')).toHaveAccessibleName(
      'Up in the last 24 hours, not known in 2 of the 48 half hours'
    );
  });

  it('keeps its marks while Prometheus is down, in a window opened again too', async () => {
    fakeTime();
    const source = asked();
    mount(source);
    await open();
    act(() => source.director.stopPrometheus(true));
    source.queryServicesDay.mockImplementation(() => refusal());
    await settle(MINUTE);
    const expectMarks = () => {
      expect(serviceMarks('Supervision')).toHaveAccessibleName('Up for the last 24 hours');
      expect(serviceMarks('Prometheus')).toHaveAccessibleName(
        'Down in 1 of the last 48 half hours'
      );
      expect(serviceRow('Operation')).toHaveTextContent(UNMEASURED);
    };
    expectMarks();
    close();
    await settle(MINUTE);
    await open();
    expectMarks();
  });

  it('says why there is none while Prometheus is down, but for what nothing measures', async () => {
    fakeTime();
    const source = asked();
    source.queryServicesDay.mockImplementation(() => refusal());
    mount(source);
    act(() => source.director.stopPrometheus(true));
    await open();
    for (const name of ['Supervision', 'Alertmanager', 'Prometheus']) {
      expect(serviceRow(name)).toHaveTextContent('No history while Prometheus does not answer');
    }
    for (const name of ['Operation', 'Slurm', 'Loki']) {
      expect(serviceRow(name)).toHaveTextContent(UNMEASURED);
    }
  });

  it('says what Prometheus refuses', async () => {
    fakeTime();
    const source = asked();
    source.queryServicesDay.mockImplementation(() =>
      refusal('query processing would load too many samples')
    );
    mount(source);
    await open();
    expect(serviceRow('Supervision')).toHaveTextContent(
      'No history: query processing would load too many samples'
    );
  });

  it('forgets marks that are a day old', async () => {
    const now = fakeTime() && Date.now();
    const source = withSources(
      () => ({}),
      {},
      () => ({ now: Date.now() })
    );
    const query = answer(WELL);
    mount({ ...source, queryServicesDay: query });
    await open();
    expect(serviceMarks('Supervision')).toBeVisible();
    close();
    query.mockImplementation(() => refusal('timeout'));
    vi.setSystemTime(now + HALF_HOURS * HALF_HOUR_MS);
    await settle(10_000);
    await open();
    expect(serviceRow('Supervision')).toHaveTextContent('No history: timeout');
  });

  it('forgets the marks of a world that the Director replaced', async () => {
    fakeTime();
    const source = asked();
    render(<DirectorProvider director={source.director}>{line(source)}</DirectorProvider>);
    await open();
    expect(serviceMarks('Supervision')).toBeVisible();
    source.queryServicesDay.mockImplementation(() => new Promise(() => {}));
    // A run is known by its start.
    await settle(1000);
    await act(async () => source.director.reset());
    expect(serviceRow('Supervision')).toHaveTextContent(READING);
  });
});
