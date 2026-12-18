import { render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { DataSource } from '../../data/source';
import { DataSourceProvider } from '../../data/source';
import type { LogLine } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { hostFixture } from './fixtures/hosts';
import { JobsCard } from './JobsCard';
import { LatestLogs } from './LatestLogs';
import { MetricTiles } from './MetricTiles';
import { ProbesSummary } from './ProbesSummary';
import { createJobsOn } from './jobsOn';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { PreferencesContext } from '../../app/preferencesContext';

const NOW = Date.UTC(2026, 11, 14, 9, 0, 0);

/** The cards link to a section with the page's parameters: they render under the host's route. */
const render = (ui: ReactElement) =>
  rtlRender(ui, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={['/hosts/c017']}>{children}</MemoryRouter>
    ),
  });

describe('ProbesSummary', () => {
  const show = (name: Parameters<typeof hostFixture>[0]) => {
    const { detail } = hostFixture(name);
    const now = (detail.supervision.lastProbe ?? NOW) + 120_000;
    render(<ProbesSummary supervision={detail.supervision} now={now} />);
    return { supervision: detail.supervision };
  };

  it('c017: "1 of 9 failed", the failed check with its whole output, then one line of the 8 others', () => {
    const { detail } = hostFixture('c017');
    const failing = detail.supervision.probes.find((p) => p.ok === false)!;
    const { supervision } = show('c017');
    expect(screen.getByText('1 of 9 failed')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Critical');
    expect(items[0]).toHaveTextContent(failing.label);
    expect(items[0]).toHaveTextContent(failing.id);
    expect(within(items[0]!).getByText(failing.id)).toHaveClass('font-mono');
    expect(items[0]).toHaveTextContent('last run');
    const pre = items[0]!.querySelector('pre');
    expect(pre).not.toBeNull();
    expect(pre!.textContent).toBe(failing.output);
    const passed = supervision.probes.filter((p) => p.ok === true);
    expect(passed).toHaveLength(8);
    expect(
      screen.getByText(`8 others pass: ${passed.map((p) => p.label).join(', ')}`)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'All 9' })).toHaveAttribute(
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
    render(<ProbesSummary supervision={{ ...base, probes }} now={base.lastProbe!} />);
    expect(screen.getByText(`1 other passes: ${keep.label}`)).toBeInTheDocument();
  });

  it('puts the checks that never ran after the failed ones', () => {
    const { detail } = hostFixture('c017');
    const base = detail.supervision;
    const probes = [
      { ...base.probes[0]!, ok: null, output: '', id: 'zzz', label: 'Never run' },
      ...base.probes.slice(1),
    ];
    render(<ProbesSummary supervision={{ ...base, probes }} now={base.lastProbe!} />);
    const items = screen.getAllByRole('listitem');
    const text = items.map((i) => i.textContent ?? '');
    const unknown = text.findIndex((t) => t.includes('Never run'));
    const failed = text.findIndex((t) => t.includes('Critical'));
    expect(failed).toBeGreaterThanOrEqual(0);
    expect(unknown).toBeGreaterThan(failed);
    expect(items[unknown]).toHaveTextContent('Unknown');
    expect(screen.getByText('1 of 9 failed')).toBeInTheDocument();
  });

  it('says the time of the pass on the failed row, not in the header', () => {
    show('c017');
    expect(screen.queryByText(/^Last pass/)).toBeNull();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/last run .*ago/);
  });

  it('all passed: "9 of 9 passed", a list named Checks with the 9 labels in order, and "Last pass"', () => {
    const { detail } = hostFixture('c001');
    const supervision = {
      ...detail.supervision,
      lastProbe: NOW,
      probes: detail.supervision.probes.map((p) => ({ ...p, ok: true, output: '' })),
    };
    render(<ProbesSummary supervision={supervision} now={NOW} />);
    expect(screen.getByText('9 of 9 passed')).toBeInTheDocument();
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
});

function mountTiles(source: DataSource, host: string, url: string, paused = false) {
  rtlRender(
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <MetricTiles host={host} paused={paused} />
      </MemoryRouter>
    </DataSourceProvider>
  );
}

describe('MetricTiles', () => {
  it("shows four tiles, Load (1 min), Memory used, Temperature, Power (BMC), on the page's range", async () => {
    mountTiles(createSimulatorSource(createWorld(NOW + 1234)), 'c001', '/hosts/c001?range=6h');
    for (const title of ['Load (1 min)', 'Memory used', 'Temperature', 'Power (BMC)']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(await screen.findAllByRole('img', { name: /, last 6 hours$/ })).toHaveLength(4);
    expect(screen.getByRole('heading', { level: 2, name: 'Metrics' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Metrics' })).toHaveAttribute(
      'href',
      '/hosts/c001/metrics?range=6h'
    );
  });

  it('says the threshold under Memory used and Temperature, and none under Load or Power', async () => {
    mountTiles(createSimulatorSource(createWorld(NOW + 1234)), 'c001', '/hosts/c001?range=30m');
    await screen.findAllByRole('img', { name: /, last 30 minutes$/ });
    expect(screen.getByText('warn above 85 %')).toBeInTheDocument();
    expect(screen.getByText('warn above 80 °C')).toBeInTheDocument();
    expect(screen.getAllByText(/^warn above/)).toHaveLength(2);
  });

  it('says "No sample: the BMC does not answer" on c330', async () => {
    mountTiles(createSimulatorSource(createWorld(NOW + 1234)), 'c330', '/hosts/c330?range=30m');
    expect(await screen.findByText('No sample: the BMC does not answer')).toBeInTheDocument();
  });
});

describe('JobsCard', () => {
  const world = createWorld(NOW + 1234);
  const source = createSimulatorSource(world);
  const snap = source.getSnapshot();
  const jobsOn = createJobsOn();
  const now = snap.now;
  const g042 = { detail: source.hostDetail('g042')!, sources: snap.sources };

  it('reads "48107 train_llm, cnguyen, … ago" for g042, at most three jobs, then "Jobs"', () => {
    const jobs = jobsOn(snap.jobs.running, 'g042');
    expect(jobs.length).toBeGreaterThan(0);
    render(<JobsCard input={g042} jobs={jobs} now={now} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(Math.min(3, jobs.length));
    expect(items[0]).toHaveTextContent(
      new RegExp(`^${jobs[0]!.id} ${jobs[0]!.name}, ${jobs[0]!.user}, .* ago$`)
    );
    expect(within(items[0]!).getByText(String(jobs[0]!.id))).toHaveClass('font-mono');
    expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/hosts/c017/jobs');
  });

  it('ends a job with no start at its user, with no trailing comma', () => {
    const job = { ...snap.jobs.running[0]!, id: 7, name: 'pending_io', user: 'jdoe', start: null };
    render(<JobsCard input={g042} jobs={[job]} now={now} />);
    expect(screen.getByRole('listitem')).toHaveTextContent(/^7 pending_io, jdoe$/);
  });

  it('caps the list at three jobs', () => {
    const base = snap.jobs.running[0]!;
    const jobs = [1, 2, 3, 4].map((id) => ({ ...base, id, start: now - id * 60_000 }));
    render(<JobsCard input={g042} jobs={jobs} now={now} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  // With no job, one line of text, as the mockup has it; the Jobs tab keeps its empty state.
  it('says "No job: c017 is drained." in one line', () => {
    render(<JobsCard input={hostFixture('c017')} jobs={[]} now={now} />);
    expect(screen.getByText('No job: c017 is drained.')).toBeInTheDocument();
  });

  it("says io01's sentence: not a Slurm node", () => {
    render(<JobsCard input={hostFixture('io01')} jobs={[]} now={now} />);
    expect(
      screen.getByText('No job runs on io01. Not a Slurm node: no job runs here.')
    ).toBeInTheDocument();
  });

  it('says "No data yet from Slurm", not "Not a Slurm node", when Slurm never answered', () => {
    render(<JobsCard input={hostFixture('never-slurm')} jobs={[]} now={now} />);
    expect(screen.getByText('No job runs on c001. No data yet from Slurm.')).toBeInTheDocument();
    expect(screen.queryByText(/Not a Slurm node/)).toBeNull();
  });

  it('gives no last state of a stale Slurm: no fresh data since, not drained', () => {
    const input = hostFixture('stale-slurm');
    expect(input.detail.host.slurm).toBe('drain');
    render(<JobsCard input={input} jobs={[]} now={now} />);
    expect(
      screen.getByText(/^No job runs on \w+\. No fresh data from Slurm since .+\.$/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/drained/)).toBeNull();
  });
});

describe('LatestLogs', () => {
  const line = (n: number, text: string): LogLine => ({
    id: `l${n}`,
    ts: NOW - (10 - n) * 60_000,
    host: 'c017',
    unit: 'kernel',
    level: null,
    text,
  });

  it('shows the three newest lines, newest first, with time, unit and text', () => {
    const logs = [line(1, 'one'), line(2, 'two'), line(3, 'three'), line(4, 'four')];
    render(<LatestLogs host="c017" logs={logs} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('four');
    expect(items[2]).toHaveTextContent('two');
    expect(items[0]).toHaveTextContent('kernel');
    expect(items[0]).toHaveTextContent(/\d\d:\d\d/);
    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('href', '/hosts/c017/logs');
  });

  it('writes each entry as one line, "time unit text", whole in its title', () => {
    const long = `EXT4-fs error (device nvme0n1p3): ${'x'.repeat(300)}`;
    render(<LatestLogs host="c017" logs={[line(1, long)]} />);
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent(/^\d\d:\d\d:\d\d kernel EXT4-fs error/);
    expect(item).toHaveAttribute('title', item.textContent);
    expect(item.textContent).toContain(long);
  });

  it('says "No line from c017 in what Loki holds now."', () => {
    render(<LatestLogs host="c017" logs={[]} />);
    expect(screen.getByText('No line from c017 in what Loki holds now.')).toBeInTheDocument();
  });

  const inZone = (times: 'local' | 'utc') =>
    render(
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <LatestLogs host="c017" logs={[line(1, 'one'), line(2, 'two')]} />
      </PreferencesContext>
    );

  it('says "Times in UTC." once under the title in UTC, and no line carries " UTC"', () => {
    inZone('utc');
    expect(screen.getAllByText(/Times in UTC\./)).toHaveLength(1);
    for (const item of screen.getAllByRole('listitem')) {
      expect(item).not.toHaveTextContent(' UTC');
      expect(item).toHaveTextContent(/\d\d:\d\d:\d\d/);
    }
  });

  it('has no UTC note in local time', () => {
    inZone('local');
    expect(screen.queryByText(/UTC/)).toBeNull();
  });
});
