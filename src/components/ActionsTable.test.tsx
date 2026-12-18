import { render, screen, within } from '@testing-library/react';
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

  it('the Job cell shows the first 8 characters of the id, the whole id on hover and to a screen reader', () => {
    const id = 'f81d0636-3d57-406b-9d9f-f54a43fcb2e7';
    render(<ActionsTable rows={[{ ...job(1), id }]} now={5000} label="Recent actions" />);
    const cell = screen.getByRole('cell', { name: id });
    const shown = within(cell).getByText('f81d0636…');
    expect(shown).toHaveAttribute('aria-hidden', 'true');
    expect(shown.closest('[title]')).toHaveAttribute('title', id);
    expect(shown.closest('.font-mono')).not.toBeNull();
    expect(within(cell).getByText(id)).toHaveClass('sr-only');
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

  it('without page size props it pages as before', () => {
    render(
      <ActionsTable
        rows={Array.from({ length: 30 }, (_, i) => job(i))}
        now={5000}
        label="Recent actions"
      />
    );
    expect(screen.queryByRole('combobox', { name: /rows per page/i })).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(1 + 25);
  });

  it('says why it is empty', () => {
    render(<ActionsTable rows={[]} now={5000} label="Recent actions" />);
    expect(screen.getByText('No action yet')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Probes, maintenances, drains and power actions show up here once someone runs one.'
      )
    ).toBeInTheDocument();
  });

  it('says its own sentence when the caller gives one', () => {
    render(
      <ActionsTable
        rows={[]}
        now={5000}
        label="Last Slurm actions"
        emptyDescription="Drains and resumes show up here as soon as one is run."
      />
    );
    expect(
      screen.getByText('Drains and resumes show up here as soon as one is run.')
    ).toBeInTheDocument();
  });
});
