import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ActionJob } from '../../data/model';
import { HostJobs } from './HostJobs';

const job: ActionJob = {
  id: 'job1',
  pack: 'operation',
  action: 'boot pxe',
  hosts: ['c017'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  started: 1000,
  ended: 2000,
  done: 1,
  results: { c017: { ok: true, detail: '' } },
};

describe('HostJobs', () => {
  it('the Job cell shows the first 8 characters of the id, the whole id on hover and to a screen reader', () => {
    const id = 'e5bda637-4b8a-41b5-84b9-3502390c1a90';
    render(<HostJobs jobs={[{ ...job, id }]} now={5000} />);
    const cell = screen.getByRole('cell', { name: id });
    const shown = within(cell).getByText('e5bda637…');
    expect(shown).toHaveAttribute('aria-hidden', 'true');
    expect(shown.closest('[title]')).toHaveAttribute('title', id);
    expect(within(cell).getByText(id)).toHaveClass('sr-only');
  });

  it('names each job by its action name', () => {
    render(<HostJobs jobs={[job]} now={5000} />);
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toContain('Operation: Next boot: network (PXE)');
  });

  it('says why it is empty, with no table, when the host has no action yet', () => {
    render(<HostJobs jobs={[]} now={5000} />);
    expect(screen.getByText('No action on this host yet')).toBeInTheDocument();
    expect(
      screen.getByText('Probes, maintenances, drains and power actions run on it show up here.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Actions on this host' })).not.toBeInTheDocument();
  });
});
