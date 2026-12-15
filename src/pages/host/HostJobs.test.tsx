import { render, screen } from '@testing-library/react';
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
  it('the Job cell is a JobId', () => {
    render(<HostJobs jobs={[job]} now={5000} />);
    expect(screen.getByText('job1')).toHaveClass('font-mono');
  });

  it('names each job by its action name', () => {
    render(<HostJobs jobs={[job]} now={5000} />);
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toContain('Operation: Next boot: network (PXE)');
  });
});
