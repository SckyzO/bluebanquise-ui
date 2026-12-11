import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext } from '../app/role';
import { DataSourceProvider, type DataSource } from '../data/source';
import type { Snapshot } from '../data/model';
import { createSimulatorSource } from '../sim';
import { Logs } from './Logs';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

// A source whose snapshot the test moves on by hand.
function controlled() {
  const real = createSimulatorSource();
  let snapshot = real.getSnapshot();
  const listeners = new Set<() => void>();
  const source: DataSource = {
    ...real,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
  };
  return {
    source,
    snapshot: () => snapshot,
    set: (next: Snapshot) =>
      act(() => {
        snapshot = next;
        listeners.forEach((l) => l());
      }),
  };
}

function renderLogs(source: DataSource) {
  return render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <MemoryRouter>
          <Logs />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
}

const withLogs = (s: Snapshot, logs: Snapshot['logs']): Snapshot => ({ ...s, logs });
const line = (
  n: number,
  over: Partial<Snapshot['logs'][number]> = {}
): Snapshot['logs'][number] => ({
  id: `t${n}`,
  ts: 1_000_000 + n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `test line ${n}`,
  ...over,
});

describe('the logs page', () => {
  it('shows the LogQL of the filters, read-only, and updates it with them', () => {
    const { source } = controlled();
    renderLogs(source);
    expect(screen.getByText('{job="systemd-journal"}')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    fireEvent.click(screen.getByRole('button', { name: 'info', pressed: true }));
    const query = screen.getByText(
      '{job="systemd-journal", host=~"g04.*"} | level=~"error|warning"'
    );
    expect(query.tagName).toBe('CODE');
    // Read-only: no field carries it.
    expect(screen.queryByDisplayValue(query.textContent!)).not.toBeInTheDocument();
  });

  it('draws the Loki warning level as the viewer WARN', () => {
    const c = controlled();
    c.set(withLogs(c.snapshot(), [line(1, { level: 'warning' }), line(2, { level: 'error' })]));
    renderLogs(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    expect(within(log).getByText('WARN')).toBeInTheDocument();
    expect(within(log).getByText('ERROR')).toBeInTheDocument();
  });

  it('counts the new lines while paused, and shows them on resume', () => {
    const c = controlled();
    c.set(withLogs(c.snapshot(), [line(1), line(2)]));
    renderLogs(c.source);
    const log = () => screen.getByRole('log', { name: 'Host logs' });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('status', { name: 'Lines shown' })).toHaveTextContent(
      '0 new lines while paused'
    );
    c.set(withLogs(c.snapshot(), [line(1), line(2), line(3)]));
    expect(screen.getByRole('status', { name: 'Lines shown' })).toHaveTextContent(
      '1 new line while paused'
    );
    c.set(withLogs(c.snapshot(), [line(1), line(2), line(3), line(4), line(5)]));
    expect(screen.getByRole('status', { name: 'Lines shown' })).toHaveTextContent(
      '3 new lines while paused'
    );
    expect(within(log()).queryByText(/test line 5/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('status', { name: 'Lines shown' })).not.toHaveTextContent(
      'while paused'
    );
    expect(within(log()).getByText(/test line 5/)).toBeInTheDocument();
  });

  it('filters on the host of a line from its details', () => {
    const c = controlled();
    c.set(
      withLogs(c.snapshot(), [
        line(1, { host: 'c001' }),
        line(2, { host: 'g002', text: 'gpu line' }),
      ])
    );
    renderLogs(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    fireEvent.click(within(log).getAllByRole('button', { name: 'Show details' })[1]!);
    fireEvent.click(screen.getByRole('button', { name: /open details/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Filter on host' }));
    expect(screen.getByLabelText('Hosts')).toHaveValue('g002');
    expect(screen.queryByText(/test line 1/)).not.toBeInTheDocument();
    expect(screen.getByText(/gpu line/)).toBeInTheDocument();
  });

  it('names the Explore URL, with the LogQL in it, in a toast', () => {
    const { source } = controlled();
    renderLogs(source);
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    fireEvent.click(screen.getByRole('button', { name: /Open in Explore/ }));
    const [title, options] = vi.mocked(toast).mock.calls[0]!;
    expect(title).toBe('Open in Explore');
    const url = new URL(String(options!.description).replace('Would open ', ''));
    expect(url.origin + url.pathname).toBe('http://mg1:3000/explore');
    expect(url.searchParams.get('panes')).toContain('host=~\\"g04.*\\"');
  });

  it('says why a node set does not parse, and shows no line', () => {
    const { source } = controlled();
    renderLogs(source);
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'c[001-' } });
    expect(screen.getByText(/not closed/)).toBeInTheDocument();
    expect(screen.getByText('No line matches these filters')).toBeInTheDocument();
  });
});
