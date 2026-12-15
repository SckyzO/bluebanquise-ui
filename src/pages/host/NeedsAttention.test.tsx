import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import type { Alert } from '../../data/model';
import { attentionRows, type AttentionRow } from './attention';
import { hostFixture, type FixtureName } from './hostFixtures';
import { NeedsAttention } from './NeedsAttention';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function rowsOf(name: FixtureName) {
  const input = hostFixture(name);
  return { input, rows: attentionRows(input), now: input.sources.slurm.asOf || Date.now() };
}

function show(rows: AttentionRow[], now: number, onAction = vi.fn()) {
  const view = render(
    <MemoryRouter>
      <NeedsAttention rows={rows} now={now} onAction={onAction} />
    </MemoryRouter>
  );
  return { onAction, ...view };
}

const items = () => within(screen.getByRole('list')).getAllByRole('listitem');

describe('NeedsAttention', () => {
  it('is hidden with no row', () => {
    const { container } = show([], 0);
    expect(container).toBeEmptyDOMElement();
  });

  it("draws the mockup's c017 under an h2 \"Needs attention\", each row with its chip, title, reason and action, in order", () => {
    const { rows, now } = rowsOf('c017-mockup');
    show(rows, now + 2 * 3_600_000);
    expect(screen.getByRole('heading', { level: 2, name: 'Needs attention' })).toBeInTheDocument();
    const li = items();
    expect(li).toHaveLength(rows.length);
    expect(li[0]).toHaveTextContent('Error');
    expect(li[0]).toHaveTextContent(/Supervision: .*\(.+\) failed .* ago/);
    expect(within(li[0]!).getByRole('button', { name: /Acknowledge error…/ })).toBeInTheDocument();
    expect(li[1]).toHaveTextContent('Drained');
    expect(li[1]).toHaveTextContent(/Slurm: drained .* ago by mlefevre/);
    expect(li[1]).toHaveTextContent('Reason: [mlefevre] disk swap. No new job starts.');
    expect(within(li[1]!).getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(li[2]).toHaveTextContent('Maintenance');
    expect(li[2]).toHaveTextContent(/Supervision: in maintenance since .* by mlefevre/);
    expect(li[2]).toHaveTextContent('The probe loop skips this host until it ends.');
    expect(within(li[2]!).getByRole('button', { name: /End maintenance…/ })).toBeInTheDocument();
    expect(li[3]).toHaveTextContent(/Alert .*, firing for/);
    expect(within(li[3]!).getByRole('button', { name: 'Alertmanager' })).toBeInTheDocument();
  });

  it('says "It passes now: acknowledge it to clear it."', () => {
    const { rows, now } = rowsOf('c017');
    const passing = rows.map((r) => (r.kind === 'latched' ? { ...r, checks: [], output: null } : r));
    show(passing, now);
    expect(screen.getByText('It passes now: acknowledge it to clear it.')).toBeInTheDocument();
  });

  it('stale Slurm shows "Slurm: no fresh data since HH:MM" and no Drained row', () => {
    const { rows, now } = rowsOf('stale-slurm');
    show(rows, now);
    expect(screen.getByText(/Slurm: no fresh data since \d\d:\d\d/)).toBeInTheDocument();
    expect(screen.getByText('Its state is unknown until it answers again.')).toBeInTheDocument();
    expect(screen.queryByText('Drained')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('a pack that never answered says "no data yet", with no date', () => {
    const { rows, now } = rowsOf('never-operation');
    show(rows, now);
    expect(screen.getByText('Operation: no data yet')).toBeInTheDocument();
    expect(screen.queryByText(/1970|since/)).not.toBeInTheDocument();
  });

  it('"2 more firing alerts" links to /alerts?q=<host>; an alert row opens Alertmanager on the alert', () => {
    const { input, now } = rowsOf('c001');
    const alert = (i: number): Alert => ({
      fp: `fp${i}`, name: `Alert${i}`, severity: 'warning', host: 'c001', summary: `s${i}`, since: now - i * 3_600_000, state: 'firing',
    });
    input.alerts = [1, 2, 3, 4, 5].map(alert);
    show(attentionRows(input), now);
    expect(screen.getByRole('link', { name: '2 more firing alerts' })).toHaveAttribute('href', '/alerts?q=c001');
    fireEvent.click(within(items()[0]!).getByRole('button', { name: 'Alertmanager' }));
    expect(toast).toHaveBeenCalledWith('Alertmanager', {
      description: expect.stringMatching(/alertname%3D%22Alert1%22/),
    });
  });

  it('Acknowledge error…, End maintenance… and Resume call onAction', () => {
    const { rows, now } = rowsOf('c017-mockup');
    const { onAction } = show(rows, now);
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    fireEvent.click(screen.getByRole('button', { name: /End maintenance…/ }));
    expect(onAction.mock.calls.map((c) => c[0])).toEqual(['ack', 'resume', 'maintStop']);
  });

  it("hands over a returnFocus that reaches the next row's action, else the h1", () => {
    const { rows, now } = rowsOf('c017-mockup');
    const onAction = vi.fn();
    const h1 = document.createElement('h1');
    document.body.append(h1);
    const view = show(rows, now, onAction);
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge error…/ }));
    const ref = onAction.mock.calls[0]![1] as React.RefObject<HTMLElement | null>;
    // The row is still there: the focus goes back to its own button.
    expect(ref.current).toBe(screen.getByRole('button', { name: /Acknowledge error…/ }));
    // The row is gone: the focus goes to the action of the row that took its place.
    view.rerender(
      <MemoryRouter>
        <NeedsAttention rows={rows.filter((r) => r.kind !== 'latched')} now={now} onAction={onAction} />
      </MemoryRouter>
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Resume' }));
    // No row left: the h1.
    view.rerender(
      <MemoryRouter>
        <NeedsAttention rows={[]} now={now} onAction={onAction} />
      </MemoryRouter>
    );
    expect(ref.current).toBe(h1);
    h1.remove();
  });
});
