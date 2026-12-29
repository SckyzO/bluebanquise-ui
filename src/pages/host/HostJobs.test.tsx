import { render as renderBare, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import type { ActionJob } from '../../data/model';
import { HostJobs } from './HostJobs';

const Page = ({ children }: { children: ReactNode }) => (
  <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
    <MemoryRouter>{children}</MemoryRouter>
  </RoleContext>
);
const render = (ui: ReactElement) => renderBare(ui, { wrapper: Page });

const job: ActionJob = {
  id: 'job1',
  pack: 'operation',
  action: 'boot pxe',
  hosts: ['c017'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  message: '',
  started: 1000,
  ended: 2000,
  done: 1,
  results: { c017: { ok: true, detail: '' } },
};

describe('HostJobs', () => {
  it('the Job cell shows the first 8 characters of the id, the whole id on hover and to a screen reader', () => {
    const id = 'e5bda637-4b8a-41b5-84b9-3502390c1a90';
    render(<HostJobs jobs={[{ ...job, id }]} waiting={null} listed={false} now={5000} />);
    const cell = screen.getByRole('cell', { name: id });
    const shown = within(cell).getByText('e5bda637…');
    expect(shown).toHaveAttribute('aria-hidden', 'true');
    expect(shown.closest('[title]')).toHaveAttribute('title', id);
    expect(within(cell).getByText(id)).toHaveClass('sr-only');
  });

  it('names each job by its action name', () => {
    render(<HostJobs jobs={[job]} waiting={null} listed={false} now={5000} />);
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toContain('Operation: Next boot: network (PXE)');
  });

  it('says when, what, who and how it went: the page names the host', () => {
    render(<HostJobs jobs={[job]} waiting={null} listed={false} now={5000} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'When',
      'Action',
      'Who',
      'Result',
      'Job',
    ]);
    expect(screen.getByRole('cell', { name: 'you' })).toBeInTheDocument();
  });

  it('says why it is empty, with no table, when the host has no action yet', () => {
    render(<HostJobs jobs={[]} waiting={null} listed={false} now={5000} />);
    expect(screen.getByText('No action on this host yet')).toBeInTheDocument();
    expect(
      screen.getByText('Probes, maintenances, drains and power actions run on it show up here.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Actions on this host' })).not.toBeInTheDocument();
  });

  it('says how far it looked where BBUI knows the lists of the packs alone', () => {
    render(<HostJobs jobs={[]} waiting={null} listed now={5000} />);
    expect(screen.getByText('None among the last 50 jobs of each pack')).toBeInTheDocument();
    expect(screen.queryByText('No action on this host yet')).toBeNull();
  });

  it('does not say none while a list has not come, and shows what the others have', () => {
    const waiting = { read: { asOf: null, failure: null }, source: 'Slurm' };
    const { rerender } = render(<HostJobs jobs={[]} waiting={waiting} listed now={5000} />);
    expect(screen.getByText('No answer yet from Slurm.')).toBeInTheDocument();
    expect(screen.queryByText(/None among/)).toBeNull();
    rerender(<HostJobs jobs={[job]} waiting={waiting} listed now={5000} />);
    expect(screen.getByRole('table', { name: 'Actions on this host' })).toBeInTheDocument();
    // And that they are not all.
    expect(screen.getByText('No answer yet from Slurm.')).toBeInTheDocument();
    rerender(<HostJobs jobs={[job]} waiting={null} listed now={5000} />);
    expect(screen.queryByText(/No answer yet/)).toBeNull();
  });
});
