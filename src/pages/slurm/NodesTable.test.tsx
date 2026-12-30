import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_TOOLS } from '../../app/mode';
import { RoleContext, roleValue } from '../../app/role';
import { ToolsContext } from '../../app/site';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Host, SlurmJob, Snapshot } from '../../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld, DEFAULT_SEED } from '../../sim/world';
import { setWindowWidth } from '../../test-window';
import { NodesTable } from './NodesTable';

const HOUR = 3_600_000;

type Shape = (s: Snapshot) => Snapshot;

function renderTable({
  shape = (s) => s,
  can = CAN_ALL,
  slurmrestd = true,
}: { shape?: Shape; can?: Can; slurmrestd?: boolean } = {}) {
  const sim = createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'small'));
  let last: { from: Snapshot; to: Snapshot } | null = null;
  const resume = vi.fn(sim.act.resume);
  const drain = vi.fn(sim.act.drain);
  const source: DataSource = {
    ...sim,
    can,
    act: { ...sim.act, resume, drain },
    getSnapshot: () => {
      const from = sim.getSnapshot();
      if (last?.from !== from) last = { from, to: shape(from) };
      return last.to;
    },
  };
  render(
    <ToolsContext value={new Set(OPTIONAL_TOOLS.filter((t) => t !== 'slurmrestd' || slurmrestd))}>
      <ConfigContext value={{ config: DEFAULT_CONFIG, warning: null }}>
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
            <MemoryRouter>
              <BatchRunner>
                <NodesTable />
              </BatchRunner>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      </ConfigContext>
    </ToolsContext>
  );
  return { resume, drain, snapshot: () => source.getSnapshot() };
}

/** Every Slurm node idle and with no job, but for what is said of these. */
const only =
  (said: Record<string, Partial<Host>>, running: Partial<SlurmJob>[] = []): Shape =>
  (s) => ({
    ...s,
    hosts: s.hosts.map((h) =>
      h.slurm === null
        ? h
        : {
            ...h,
            slurm: 'idle' as const,
            slurmReason: '',
            slurmReasonAt: null,
            draining: false,
            notResponding: false,
            ...said[h.name],
          }
    ),
    jobs: {
      pending: [],
      running: running.map((job, i) => ({
        id: i + 1,
        name: '',
        user: '',
        account: 'hpc',
        partition: 'cpu',
        cpus: 1,
        start: s.now - i * HOUR,
        submit: null,
        reason: '',
        nodes: '',
        ...job,
      })),
    },
  });

const table = () => within(screen.getByRole('table', { name: 'Slurm nodes' }));
const row = (name: string) => table().getByRole('row', { name: new RegExp(`^${name}`) });
const cells = (name: string) =>
  within(row(name))
    .getAllByRole('cell')
    .map((c) => c.textContent);
const headers = () =>
  table()
    .getAllByRole('columnheader')
    .map((h) => h.textContent);
const drainOf = (name: string) => screen.getByRole('button', { name: `Drain… ${name}` });
const resumeOf = (name: string) => screen.getByRole('button', { name: `Resume ${name}` });

const stale: Shape = (s) => ({
  ...s,
  hosts: s.hosts.map((h) =>
    h.slurm === null ? h : { ...h, packs: { ...h.packs, slurm: 'unknown' } }
  ),
  sources: { ...s.sources, slurm: { ...s.sources.slurm, asOf: 1 } },
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('the nodes of a small cluster', () => {
  it('has a row per Slurm node, on one page, and none for the other hosts', () => {
    const { snapshot } = renderTable();
    const names = snapshot()
      .hosts.filter((h) => h.slurm !== null)
      .map((h) => h.name);
    expect(names).toHaveLength(16);
    expect(
      table()
        .getAllByRole('link')
        .map((a) => a.textContent)
    ).toEqual(names.sort());
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect(headers()).toEqual([
      'Node',
      'State',
      'Partitions',
      'Jobs',
      'Reason',
      'Since',
      'For',
      'Action',
    ]);
  });

  it('names the jobs of a node with their users, two at most, and all of them in the title', () => {
    renderTable({
      shape: only({ c02: { slurm: 'alloc' }, c03: { slurm: 'mix' }, c04: { slurm: 'mix' } }, [
        { name: 'wrf_run', user: 'bmartin', nodes: 'c03' },
        { name: 'nemo_ocean', user: 'emoreau', nodes: 'c[03-04]' },
        { name: 'train_llm', user: 'bmartin', nodes: 'c[02-04]' },
      ]),
    });
    expect(cells('c02')[3]).toBe('train_llm (bmartin)');
    expect(cells('c04')[3]).toBe('nemo_ocean (emoreau), train_llm (bmartin)');
    expect(cells('c03')[3]).toBe('wrf_run (bmartin), nemo_ocean (emoreau) and 1 more');
    expect(
      within(row('c03')).getByTitle('wrf_run (bmartin), nemo_ocean (emoreau), train_llm (bmartin)')
    ).toBeInTheDocument();
    expect(cells('c05')[3]).toBe('—none');
  });

  it('does not say that a node which drains runs nothing', () => {
    const drains = only({ c03: { slurm: 'drain', draining: true } });
    renderTable({ shape: drains });
    expect(cells('c03')[3]).toBe('—unknown');
    expect(cells('c04')[3]).toBe('—none');
  });

  it('knows no job while slurmrestd has not answered', () => {
    renderTable({
      shape: (s) => ({ ...s, reads: { ...s.reads, jobs: { asOf: null, failure: null } } }),
    });
    expect(cells('c01')[3]).toBe('—unknown');
  });

  it('has no Jobs without slurmrestd', () => {
    renderTable({ slurmrestd: false });
    expect(headers()).not.toContain('Jobs');
    expect(screen.queryByText(/its jobs/)).toBeNull();
  });

  it('says why a node is out, since when and for how long, and nothing of one in production', () => {
    renderTable({
      shape: (s) =>
        only({
          c03: { slurm: 'drain', slurmReason: '[jdoe] DIMM swap', slurmReasonAt: s.now - 3 * HOUR },
          c04: { slurm: 'down' },
        })(s),
    });
    const [, state, , , reason, since, lasted, button] = cells('c03');
    expect([state, reason, lasted, button]).toEqual([
      'Drained',
      '[jdoe] DIMM swap',
      '3 h',
      'Resume',
    ]);
    expect(since).toMatch(/^(\d+ [A-Z][a-z]{2} )?\d\d:\d\d$/);
    expect(cells('c04').slice(4)).toEqual(['—none', '—unknown', '—unknown', 'Resume']);
    expect(cells('c05').slice(4)).toEqual(['—none', '—none', '—none', 'Drain…']);
  });

  it('asks for the reason of a drain in the dialog, and keeps the focus on the button, now Resume', () => {
    vi.useFakeTimers();
    const { drain } = renderTable();
    const button = drainOf('c05');
    act(() => button.focus());
    fireEvent.click(button);
    const dialog = within(screen.getByRole('dialog', { name: /^Drain c05/ }));
    expect(dialog.getByRole('button', { name: /^Drain/ })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: 'disk swap' } });
    fireEvent.click(dialog.getByRole('button', { name: /^Drain/ }));
    expect(drain).toHaveBeenCalledExactlyOnceWith(['c05'], 'disk swap', 'jdoe');
    act(() => void vi.advanceTimersByTime(60_000));
    fireEvent.click(dialog.getAllByRole('button', { name: 'Close' }).at(-1)!);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cells('c05')[1]).toBe('Drained');
    expect(cells('c05')[4]).toBe('[jdoe] disk swap');
    expect(resumeOf('c05')).toBe(button);
    expect(button).toHaveFocus();
  });

  it('resumes a node at once, and the focus stays on the button of its row', () => {
    vi.useFakeTimers();
    const { resume } = renderTable();
    const button = resumeOf('c07');
    act(() => button.focus());
    fireEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(resume).toHaveBeenCalledExactlyOnceWith(['c07'], 'jdoe');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(drainOf('c07')).toBe(button);
    expect(button).toHaveFocus();
  });

  it('has a Resume for a node that is down', () => {
    const { resume } = renderTable({ shape: only({ c04: { slurm: 'down' } }) });
    fireEvent.click(resumeOf('c04'));
    expect(resume).toHaveBeenCalledExactlyOnceWith(['c04'], 'jdoe');
  });

  it('gives who cannot act every column but the action', () => {
    renderTable({ can: CAN_NOTHING });
    expect(headers()).toEqual(['Node', 'State', 'Partitions', 'Jobs', 'Reason', 'Since', 'For']);
    expect(screen.queryByRole('button', { name: /^(Drain|Resume)/ })).toBeNull();
    expect(cells('c07')[4]).not.toBe('—none');
  });

  it('says why there is no node yet when Slurm never answered', () => {
    renderTable({
      shape: (s) => ({
        ...s,
        reads: { ...s.reads, slurmSummary: { asOf: null, failure: null } },
      }),
    });
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('region', { name: 'Nodes' })).toHaveTextContent(/Slurm/);
  });

  it('says no state from old data, and that it is old', () => {
    renderTable({ shape: stale });
    expect(screen.getByText(/^Slurm data is stale\./)).toBeInTheDocument();
    const rows = table().getAllByRole('row').slice(1);
    for (const r of rows) expect(within(r).getAllByRole('cell')[1]).toHaveTextContent(/^Unknown/);
  });

  it('says nothing of old data while it is fresh', () => {
    renderTable();
    expect(screen.queryByText(/stale/)).toBeNull();
  });

  it('leaves out Partitions and Since where the window is narrow', () => {
    setWindowWidth(1280);
    renderTable();
    expect(headers()).toEqual(['Node', 'State', 'Jobs', 'Reason', 'For', 'Action']);
  });

  describe('on a phone', () => {
    beforeEach(() => setWindowWidth(390));

    it('keeps the focus on the button of its card after a Resume', () => {
      vi.useFakeTimers();
      renderTable();
      // The table is there too, hidden by its styles, which jsdom does not read.
      const inCard = (name: string) =>
        screen.getAllByRole('button', { name }).find((b) => b.closest('li') !== null)!;
      const button = inCard('Resume c07');
      act(() => button.focus());
      fireEvent.click(button);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(inCard('Drain… c07')).toBe(button);
      expect(button).toHaveFocus();
    });

    const card = (name: string) =>
      screen
        .getAllByRole('listitem')
        .find((li) => li.hasAttribute('data-row-key') && li.textContent.startsWith(name))!;

    it('is a card a node: its button, then for how long and why, or its jobs', () => {
      const { resume } = renderTable({
        shape: (s) =>
          only(
            {
              c03: {
                slurm: 'drain',
                slurmReason: 'supervision: ssh_check_dmesg_errors',
                slurmReasonAt: s.now - 3 * HOUR,
              },
              c04: { slurm: 'alloc' },
            },
            [{ name: 'train_llm', user: 'cnguyen', nodes: 'c04' }]
          )(s),
      });
      expect(card('c03')).toHaveTextContent(
        /^c03\s*Drained\s*Resume\s*3 h · Kernel errors \(dmesg\)$/
      );
      expect(card('c04')).toHaveTextContent(/^c04\s*Allocated\s*Drain…\s*train_llm \(cnguyen\)$/);
      expect(card('c05')).toHaveTextContent(/^c05\s*Idle\s*Drain…\s*No job$/);
      fireEvent.click(within(card('c03')).getByRole('button', { name: 'Resume c03' }));
      expect(resume).toHaveBeenCalledExactlyOnceWith(['c03'], 'jdoe');
    });
  });
});
