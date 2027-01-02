import { fireEvent, render as renderBare, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { RoleContext, roleValue } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import type { ActionJob } from '../data/model';
import { DataSourceProvider } from '../data/source';
import { createSimulatorSource } from '../sim';
import { setWindowWidth } from '../test-window';
import { BatchRunner } from './actions/BatchRunner';
import { ActionsTable } from './ActionsTable';
import { jobOf, names } from './actions/fixtures/dialog';

const source = createSimulatorSource();
const Page = ({ children }: { children: ReactNode }) => (
  <DataSourceProvider source={source}>
    <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
      <MemoryRouter>
        <h1>Overview</h1>
        <BatchRunner>{children}</BatchRunner>
      </MemoryRouter>
    </RoleContext>
  </DataSourceProvider>
);
const render = (ui: ReactElement) => renderBare(ui, { wrapper: Page });

const job = (n: number): ActionJob => ({
  id: `job${n}`,
  pack: 'supervision',
  action: 'probe',
  hosts: ['c001'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  message: '',
  started: 1000 + n,
  ended: 2000 + n,
  done: 1,
  results: { c001: { ok: true, detail: '' } },
});

const at = (day: number, hours: number) => new Date(2026, 11, day, hours).getTime();
const NOW = at(11, 9);
const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);
const cells = (row: number) =>
  within(screen.getAllByRole('row')[row]!)
    .getAllByRole('cell')
    .map((c) => c.textContent);

describe('ActionsTable', () => {
  it('says when, what, on which nodes, who and how it went, and sorts on none', () => {
    const drain = { ...job(1), pack: 'slurm' as const, action: 'drain', id: 'e33b7e3c-1' };
    render(
      <ActionsTable
        rows={[
          { ...drain, started: at(11, 7), hosts: ['c211', 'c212'] },
          { ...drain, started: at(10, 7), hosts: ['c098'], by: 'mlefevre', id: '9b07f5e6-1' },
        ]}
        now={NOW}
        label="Recent actions"
      />
    );
    expect(headers()).toEqual(['When', 'Action', 'Nodes', 'Who', 'Result', 'Job']);
    expect(cells(1)).toEqual([
      '07:00',
      'Slurm: Drain',
      'c[211-212]',
      'Jyou',
      'Success',
      'e33b7e3c…e33b7e3c-1',
    ]);
    expect(cells(2).slice(0, 4)).toEqual(['10 Dec 07:00', 'Slurm: Drain', 'c098', 'Mmlefevre']);
    expect(screen.getByRole('cell', { name: 'you' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'c[211-212]' })).toHaveAttribute(
      'href',
      '/hosts?nodes=c%5B211-212%5D'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('of one host, has no Nodes', () => {
    render(<ActionsTable rows={[job(1)]} now={NOW} label="Actions on this host" ofHost />);
    expect(headers()).toEqual(['When', 'Action', 'Who', 'Result', 'Job']);
  });

  it.each([
    [false, /^Slurm: Drain\s*Success\s*07:00 · c\[211-212\] · you$/],
    [true, /^Slurm: Drain\s*Success\s*07:00 · you$/],
  ])('on a phone, gives an action two lines (of one host: %s)', (ofHost, text) => {
    setWindowWidth(390);
    const drain = { ...job(1), pack: 'slurm' as const, action: 'drain' };
    render(
      <ActionsTable
        rows={[{ ...drain, started: at(11, 7), hosts: ['c211', 'c212'] }]}
        now={NOW}
        label="Recent actions"
        ofHost={ofHost}
      />
    );
    expect(within(screen.getByRole('list')).getByRole('listitem')).toHaveTextContent(text);
  });

  describe('of an action that failed', () => {
    const table = (rows: ActionJob[]) => (
      <ActionsTable rows={rows} now={NOW} label="Recent actions" />
    );
    const failed = (id: string, count: number, of: number) => {
      const hosts = names(of);
      const results = hosts.map((h, i) => [h, { ok: i >= count, detail: 'refused' }]);
      return jobOf(id, hosts, Object.fromEntries(results), { action: 'resume' });
    };
    // On a phone, the styles hide the table that is under the list.
    const badges = () =>
      within(screen.queryByRole('list') ?? screen.getByRole('table'))
        .getAllByRole('button')
        .map((b) => b.textContent);

    it.each([1440, 390])('counts the nodes that did, at %i px', (width) => {
      setWindowWidth(width);
      render(table([failed('a', 44, 147), failed('b', 147, 147), failed('c', 1, 1)]));
      expect(badges()).toEqual(['44 failed', '147 failed', 'Failed']);
      expect(
        screen.getAllByRole('button', { name: '44 failed, open the result of Slurm: Resume' })
      ).not.toEqual([]);
    });

    it('does not count as failed the nodes a job gave no result for', () => {
      render(table([jobOf('a', names(60), {}, { state: 'failed' })]));
      expect(badges()).toEqual(['Failed']);
    });

    it('opens its result, which stays when the job leaves the table, and then gives the focus to the page', async () => {
      const job = failed('a', 44, 147);
      const { rerender } = render(table([job]));
      const result = () => screen.queryByRole('dialog', { name: 'Resume: 44 of 147 failed' });
      fireEvent.click(screen.getByRole('button', { name: /^44 failed/ }));
      expect(result()).toBeInTheDocument();
      rerender(table([]));
      expect(result()).toBeInTheDocument();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await waitFor(() => expect(result()).toBeNull());
      expect(screen.getByRole('heading', { name: 'Overview' })).toHaveFocus();
    });

    it('gives the focus back to its badge', async () => {
      render(table([failed('a', 44, 147)]));
      const badge = screen.getByRole('button', { name: /^44 failed/ });
      fireEvent.click(badge);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(badge).toHaveFocus();
    });
  });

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

  it('without page size props it has the 10 rows of a card', () => {
    render(
      <ActionsTable
        rows={Array.from({ length: 30 }, (_, i) => job(i))}
        now={5000}
        label="Recent actions"
      />
    );
    expect(screen.queryByRole('combobox', { name: /rows per page/i })).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(1 + 10);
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
