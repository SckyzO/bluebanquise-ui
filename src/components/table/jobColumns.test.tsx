import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import type { SlurmJob } from '../../data/model';
import * as nodeset from '../../data/nodeset';
import { setWindowWidth } from '../../test-window';
import { AppTable } from './AppTable';
import { jobColumns, jobPhone } from './jobColumns';

vi.mock('../../data/nodeset', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/nodeset')>();
  return { ...actual, expand: vi.fn(actual.expand) };
});

const at = (hours: number, minutes: number) => new Date(2026, 11, 11, hours, minutes).getTime();
const NOW = at(9, 0);

const job = (over: Partial<SlurmJob> = {}): SlurmJob => ({
  id: 48107,
  name: 'train_llm',
  user: 'cnguyen',
  account: 'ml',
  partition: 'gpu',
  nodes: 'g042',
  cpus: 96,
  start: at(4, 1),
  submit: at(4, 0),
  reason: '',
  ...over,
});

function renderJobs(kind: Parameters<typeof jobColumns>[0], rows: SlurmJob[]) {
  render(
    <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
      <MemoryRouter>
        <AppTable
          place="card"
          aria-label="Jobs"
          rows={rows}
          columns={jobColumns(kind, NOW)}
          phone={jobPhone(kind, NOW)}
          rowKey={(j) => j.id}
        />
      </MemoryRouter>
    </RoleContext>
  );
}

const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const cells = (row = 1) =>
  within(screen.getAllByRole('row')[row]!)
    .getAllByRole('cell')
    .map((c) => c.textContent);
const sortBy = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('columnheader', { name: new RegExp(`^${name}`) })).getAllByRole(
      'button'
    )[0]!
  );
const ids = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.textContent);

describe('jobColumns', () => {
  it('of running jobs: when each started and how long it has run, then its nodes', () => {
    renderJobs('running', [job()]);
    expect(headers()).toEqual([
      'Job',
      'Name',
      'User',
      'Partition',
      'CPUs',
      'Started',
      'Runtime',
      'Nodes',
    ]);
    expect(cells()).toEqual([
      '48107',
      'train_llm',
      'cnguyen',
      'gpu',
      '96',
      '04:01',
      '4 h 59',
      'g042',
    ]);
  });

  it('of pending jobs: when each was submitted, how long it has waited, and why', () => {
    renderJobs('pending', [job({ nodes: '', start: null, reason: 'Resources' })]);
    expect(headers()).toEqual([
      'Job',
      'Name',
      'User',
      'Partition',
      'CPUs',
      'Submitted',
      'For',
      'Reason',
    ]);
    expect(cells().slice(5)).toEqual(['04:00', '5 h', 'Resources']);
  });

  it('of a host: the running ones, with the account', () => {
    renderJobs('host', [job()]);
    expect(headers()).toEqual([
      'Job',
      'Name',
      'User',
      'Account',
      'Partition',
      'CPUs',
      'Started',
      'Runtime',
      'Nodes',
    ]);
    expect(cells()[3]).toBe('ml');
  });

  it('has narrower columns in a tight window, and the same ones', () => {
    const [wide, tight] = [false, true].map((t) => jobColumns('host', NOW, t));
    expect(tight!.map((c) => c.key)).toEqual(wide!.map((c) => c.key));
    const total = (columns: typeof wide) =>
      columns!.reduce((sum, c) => sum + parseFloat(c.width ?? c.minWidth!), 0) * 16;
    // The box of the table in a window of 1440 px, less a scrollbar.
    expect(total(tight)).toBeLessThanOrEqual(1095);
    expect(total(wide)).toBeGreaterThan(1095);
  });

  it('has a dash, with its word, for what Slurm does not say', () => {
    renderJobs('running', [job({ cpus: null, start: null, nodes: '' })]);
    expect(cells().slice(4)).toEqual(['—unknown', '—unknown', '—unknown', '—none']);
  });

  it.each([
    ['Job', ['1', '2', '3', '4']],
    ['Name', ['2', '3', '1', '4']],
    ['User', ['3', '1', '2', '4']],
    ['Partition', ['3', '1', '2', '4']],
    ['CPUs', ['2', '3', '1', '4']],
    ['Started', ['1', '3', '2', '4']],
    // The shortest first: the last one started.
    ['Runtime', ['2', '3', '1', '4']],
    ['Nodes', ['2', '1', '3', '4']],
  ])('sorts on %s, with what is not known last', (column, expected) => {
    renderJobs('running', [
      job({ id: 4, name: 'z', user: 'z', partition: 'z', cpus: null, start: null, nodes: '' }),
      job({ id: 3, name: 'b', user: 'a', partition: 'a', cpus: 64, start: at(5, 0), nodes: 'c3' }),
      job({ id: 2, name: 'a', user: 'c', partition: 'c', cpus: 9, start: at(6, 0), nodes: 'c1' }),
      job({ id: 1, name: 'c', user: 'b', partition: 'b', cpus: 128, start: at(1, 0), nodes: 'c2' }),
    ]);
    sortBy(column);
    expect(ids()).toEqual(expected);
  });

  it('links the nodes to their page or their list, and cuts a long set', () => {
    renderJobs('running', [job(), job({ id: 2, nodes: 'c[001-010,050]' })]);
    expect(screen.getByRole('link', { name: 'g042' })).toHaveAttribute('href', '/hosts/g042');
    const set = screen.getByRole('link', { name: 'c[001-010,050]' });
    expect(set).toHaveAttribute('href', '/hosts?nodes=c%5B001-010%2C050%5D');
    expect(set).toHaveClass('truncate');
    expect(set).toHaveAttribute('title', 'c[001-010,050]');
  });

  it('shows a set it cannot read as Slurm wrote it, with no link', () => {
    renderJobs('running', [job({ nodes: 'c[010-001]' })]);
    expect(screen.getByText('c[010-001]')).toHaveAttribute('title', 'c[010-001]');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('the search of the jobs', () => {
  it('reads a set of nodes once, though each snapshot has new jobs', () => {
    const spy = vi.mocked(nodeset.expand);
    spy.mockClear();
    const search = jobColumns('running', NOW).find((c) => c.key === 'nodes')!.searchValue!;
    expect(search(job({ nodes: 'c[301-303]' }))).toBe('c[301-303]\nc301\nc302\nc303');
    expect(search(job({ nodes: 'c[301-303]' }))).toBe('c[301-303]\nc301\nc302\nc303');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('jobPhone', () => {
  const card = () => within(screen.getByRole('list')).getByRole('listitem');

  it('gives a running job its name, its runtime, whose it is and its nodes', () => {
    setWindowWidth(390);
    renderJobs('running', [
      job({ name: 'gromacs_gpu', user: 'glambert', nodes: 'g[038-041]', start: at(5, 12) }),
    ]);
    expect(within(card()).getByText('gromacs_gpu')).toBeInTheDocument();
    expect(within(card()).getByText('3 h 48')).toBeInTheDocument();
    expect(card()).toHaveTextContent(/^gromacs_gpu\s*3 h 48\s*glambert · gpu · g\[038-041\]$/);
    expect(within(card()).getByRole('link', { name: 'g[038-041]' })).toHaveAttribute(
      'href',
      '/hosts?nodes=g%5B038-041%5D'
    );
  });

  it('gives a pending one how long it has waited, and why', () => {
    setWindowWidth(390);
    renderJobs('pending', [job({ nodes: '', start: null, reason: 'Priority' })]);
    expect(card()).toHaveTextContent(/^train_llm\s*5 h\s*cnguyen · gpu · Priority$/);
  });

  it('counts the wait of a pending one from its submission, though Slurm has planned its start', () => {
    setWindowWidth(390);
    renderJobs('pending', [job({ nodes: '', start: at(11, 0), reason: 'Priority' })]);
    expect(card()).toHaveTextContent(/^train_llm\s*5 h\s*/);
  });

  it('says what Slurm does not', () => {
    setWindowWidth(390);
    renderJobs('running', [job({ start: null, nodes: '', reason: 'None' })]);
    expect(card()).toHaveTextContent(/^train_llm\s*—unknown\s*cnguyen · gpu · —none$/);
  });

  it('says that a pending one has no reason', () => {
    setWindowWidth(390);
    renderJobs('pending', [job({ nodes: '', start: null })]);
    expect(card()).toHaveTextContent(/cnguyen · gpu · —unknown$/);
  });
});
