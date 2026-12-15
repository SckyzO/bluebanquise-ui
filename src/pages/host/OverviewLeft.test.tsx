import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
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

/** The cards link to a tab with the page's parameters: they render under a router. */
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

describe('ProbesSummary', () => {
  const show = (name: Parameters<typeof hostFixture>[0], onTab = vi.fn()) => {
    const { detail } = hostFixture(name);
    const now = (detail.supervision.lastProbe ?? NOW) + 120_000;
    render(<ProbesSummary supervision={detail.supervision} now={now} onTab={onTab} />);
    return { supervision: detail.supervision, onTab };
  };

  it('lists the failed checks first (Critical, label, id in mono, first line, time), then the unknown ones, then "8 passed: SSH reachable, …"', () => {
    const { detail } = hostFixture('c017');
    const failing = detail.supervision.probes.find((p) => p.ok === false)!;
    const { supervision } = show('c017');
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Critical');
    expect(items[0]).toHaveTextContent(failing.label);
    expect(within(items[0]!).getByText(failing.id)).toHaveClass('font-mono');
    expect(items[0]).toHaveTextContent(failing.output.split('\n')[0]!);
    expect(items[0]).toHaveTextContent(/ago/);
    const passed = supervision.probes.filter((p) => p.ok === true);
    expect(
      screen.getByRole('button', { name: new RegExp(`^${passed.length} passed: SSH reachable`) })
    ).toBeInTheDocument();
  });

  it('puts the checks that never ran after the failed ones', () => {
    const { detail } = hostFixture('c017');
    const base = detail.supervision;
    const probes = [
      { ...base.probes[0]!, ok: null, output: '', id: 'zzz', label: 'Never run' },
      ...base.probes.slice(1),
    ];
    render(
      <ProbesSummary supervision={{ ...base, probes }} now={base.lastProbe!} onTab={vi.fn()} />
    );
    const items = screen.getAllByRole('listitem');
    const text = items.map((i) => i.textContent ?? '');
    const unknown = text.findIndex((t) => t.includes('Never run'));
    const failed = text.findIndex((t) => t.includes('Critical'));
    expect(failed).toBeGreaterThanOrEqual(0);
    expect(unknown).toBeGreaterThan(failed);
    expect(items[unknown]).toHaveTextContent('Unknown');
  });

  it("keeps the failed check's whole first line in the DOM, and gives it to the mouse", () => {
    const { detail } = hostFixture('c017');
    const first = detail.supervision.probes.find((p) => p.ok === false)!.output.split('\n')[0]!;
    show('c017');
    const [failed] = screen.getAllByRole('listitem');
    expect(within(failed!).getByText(first)).toHaveAttribute('title', first);
  });

  it('the passed line is a disclosure that lists them in place', () => {
    const { supervision } = show('c017');
    const passed = supervision.probes.filter((p) => p.ok === true);
    const names = passed.map((p) => p.label).join(', ');
    // The arrow after the list is drawn for the eye: the name ends at the last check.
    const toggle = screen.getByRole('button', { name: `${passed.length} passed: ${names}` });
    const arrow = () => toggle.querySelector('[aria-hidden="true"]');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(arrow()).toHaveTextContent('▸');
    const before = screen.getAllByRole('listitem').length;
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(arrow()).toHaveTextContent('▾');
    expect(screen.getAllByRole('listitem').length).toBe(before + passed.length);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('heads with "1 failed" or "All passed", and "All 9" opens the Probes tab', () => {
    const { supervision, onTab } = show('c017');
    const failed = supervision.probes.filter((p) => p.ok === false).length;
    expect(screen.getByText(`${failed} failed`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: `All ${supervision.probes.length}` }));
    expect(onTab).toHaveBeenCalledWith('probes');
  });

  it('heads with "All passed" when every check passed', () => {
    const { detail } = hostFixture('c001');
    const supervision = {
      ...detail.supervision,
      lastProbe: NOW,
      probes: detail.supervision.probes.map((p) => ({ ...p, ok: true, output: '' })),
    };
    render(<ProbesSummary supervision={supervision} now={NOW} onTab={vi.fn()} />);
    expect(screen.getByText('All passed')).toBeInTheDocument();
    expect(screen.queryByText(/failed$/)).toBeNull();
    // No row shows the time of the pass: the header does.
    expect(screen.getByText(/^Last pass/)).toBeInTheDocument();
  });

  it('says the time of the pass once: on the rows when a check failed, not in the header too', () => {
    show('c017');
    expect(screen.queryByText(/^Last pass/)).toBeNull();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/ago$/);
  });

  it('says "Never probed" with its sentence', () => {
    show('never-probed');
    expect(screen.getByText('Never probed')).toBeInTheDocument();
    expect(
      screen.getByText('The loop has not reached this host yet. Probe now runs its checks.')
    ).toBeInTheDocument();
    expect(screen.queryByText('All passed')).toBeNull();
  });
});

function mountTiles(source: DataSource, host: string, url: string, paused = false) {
  const onTab = vi.fn();
  rtlRender(
    <DataSourceProvider source={source}>
      <MemoryRouter initialEntries={[url]}>
        <MetricTiles host={host} paused={paused} onTab={onTab} />
      </MemoryRouter>
    </DataSourceProvider>
  );
  return onTab;
}

describe('MetricTiles', () => {
  it("shows four tiles, Load (1 min), Memory used, Temperature, Power (BMC), on the page's range", async () => {
    const onTab = mountTiles(createSimulatorSource(createWorld(NOW + 1234)), 'c001', '/?range=6h');
    for (const title of ['Load (1 min)', 'Memory used', 'Temperature', 'Power (BMC)']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(await screen.findAllByRole('img', { name: /, last 6 hours$/ })).toHaveLength(4);
    expect(screen.getByRole('heading', { level: 2, name: 'Metrics' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Metrics tab' }));
    expect(onTab).toHaveBeenCalledWith('metrics');
  });

  it('says "No sample: the BMC does not answer" on c330', async () => {
    mountTiles(createSimulatorSource(createWorld(NOW + 1234)), 'c330', '/?range=30m');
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

  it('reads "48107 train_llm, cnguyen, … ago" for g042, at most three jobs, then "Jobs tab"', () => {
    const jobs = jobsOn(snap.jobs.running, 'g042');
    expect(jobs.length).toBeGreaterThan(0);
    const onTab = vi.fn();
    render(<JobsCard input={g042} jobs={jobs} now={now} onTab={onTab} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(Math.min(3, jobs.length));
    expect(items[0]).toHaveTextContent(
      new RegExp(`^${jobs[0]!.id} ${jobs[0]!.name}, ${jobs[0]!.user}, .* ago$`)
    );
    expect(within(items[0]!).getByText(String(jobs[0]!.id))).toHaveClass('font-mono');
    fireEvent.click(screen.getByRole('link', { name: 'Jobs tab' }));
    expect(onTab).toHaveBeenCalledWith('jobs');
  });

  it('ends a job with no start at its user, with no trailing comma', () => {
    const job = { ...snap.jobs.running[0]!, id: 7, name: 'pending_io', user: 'jdoe', start: null };
    render(<JobsCard input={g042} jobs={[job]} now={now} onTab={vi.fn()} />);
    expect(screen.getByRole('listitem')).toHaveTextContent(/^7 pending_io, jdoe$/);
  });

  it('caps the list at three jobs', () => {
    const base = snap.jobs.running[0]!;
    const jobs = [1, 2, 3, 4].map((id) => ({ ...base, id, start: now - id * 60_000 }));
    render(<JobsCard input={g042} jobs={jobs} now={now} onTab={vi.fn()} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('says "No job runs on c017." with "It is drained: no new job starts."', () => {
    render(<JobsCard input={hostFixture('c017')} jobs={[]} now={now} onTab={vi.fn()} />);
    expect(screen.getByText('No job runs on c017.')).toBeInTheDocument();
    expect(screen.getByText('It is drained: no new job starts.')).toBeInTheDocument();
  });

  it("says io01's sentence: not a Slurm node", () => {
    render(<JobsCard input={hostFixture('io01')} jobs={[]} now={now} onTab={vi.fn()} />);
    expect(screen.getByText('No job runs on io01.')).toBeInTheDocument();
    expect(screen.getByText('Not a Slurm node: no job runs here.')).toBeInTheDocument();
  });

  it('says "No data yet from Slurm", not "Not a Slurm node", when Slurm never answered', () => {
    render(<JobsCard input={hostFixture('never-slurm')} jobs={[]} now={now} onTab={vi.fn()} />);
    expect(screen.getByText('No job runs on c001.')).toBeInTheDocument();
    expect(screen.getByText('No data yet from Slurm')).toBeInTheDocument();
    expect(screen.queryByText(/Not a Slurm node/)).toBeNull();
  });

  it('gives no last state of a stale Slurm: no fresh data since, not drained', () => {
    const input = hostFixture('stale-slurm');
    expect(input.detail.host.slurm).toBe('drain');
    render(<JobsCard input={input} jobs={[]} now={now} onTab={vi.fn()} />);
    expect(screen.getByText(/^No fresh data from Slurm since/)).toBeInTheDocument();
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
    const onTab = vi.fn();
    const logs = [line(1, 'one'), line(2, 'two'), line(3, 'three'), line(4, 'four')];
    render(<LatestLogs host="c017" logs={logs} onTab={onTab} />);
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('four');
    expect(items[2]).toHaveTextContent('two');
    expect(items[0]).toHaveTextContent('kernel');
    expect(items[0]).toHaveTextContent(/\d\d:\d\d/);
    fireEvent.click(screen.getByRole('link', { name: 'Logs tab' }));
    expect(onTab).toHaveBeenCalledWith('logs');
  });

  it('writes each entry as one line, "time unit text", whole in its title', () => {
    const long = `EXT4-fs error (device nvme0n1p3): ${'x'.repeat(300)}`;
    render(<LatestLogs host="c017" logs={[line(1, long)]} onTab={vi.fn()} />);
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent(/^\d\d:\d\d:\d\d kernel EXT4-fs error/);
    expect(item).toHaveAttribute('title', item.textContent);
    expect(item.textContent).toContain(long);
  });

  it('says "No line from c017 in what Loki holds now."', () => {
    render(<LatestLogs host="c017" logs={[]} onTab={vi.fn()} />);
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
        <LatestLogs host="c017" logs={[line(1, 'one'), line(2, 'two')]} onTab={vi.fn()} />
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
