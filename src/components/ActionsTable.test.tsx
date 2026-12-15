import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ActionJob } from '../data/model';
import { ActionsTable } from './ActionsTable';

const job = (n: number): ActionJob => ({
  id: `job${n}`,
  pack: 'supervision',
  action: 'probe',
  hosts: ['c001'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  started: 1000 + n,
  ended: 2000 + n,
  done: 1,
  results: { c001: { ok: true, detail: '' } },
});

describe('ActionsTable', () => {
  it('draws no pagination when the rows fit one page', () => {
    render(<ActionsTable rows={[job(1)]} now={5000} label="Recent actions" />);
    expect(screen.getByText('job1')).toBeInTheDocument();
    expect(screen.queryByText(/^Showing/)).toBeNull();
    expect(screen.queryByRole('button', { name: /show all/i })).toBeNull();
    expect(screen.queryByRole('navigation', { name: /pagination/i })).toBeNull();
  });

  it('brings it back when the rows pass a page', () => {
    render(
      <ActionsTable
        rows={Array.from({ length: 30 }, (_, i) => job(i))}
        now={5000}
        label="Recent actions"
      />
    );
    expect(screen.getByText(/^Showing/)).toBeInTheDocument();
  });

  it('the Job cell is a JobId', () => {
    render(<ActionsTable rows={[job(1)]} now={5000} label="Recent actions" />);
    expect(screen.getByText('job1')).toHaveClass('font-mono');
  });

  it('names each job by its action name', () => {
    render(
      <ActionsTable
        rows={[
          { ...job(1), action: 'acknowledge' },
          { ...job(2), action: 'note' },
        ]}
        now={5000}
        label="Recent actions"
      />
    );
    const cells = screen.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toContain('Supervision: Acknowledge error');
    expect(cells).toContain('Supervision: note');
  });
});
