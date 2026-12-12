import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '../data/model';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { Notifications } from './Notifications';
import { RoleContext, type Role } from './role';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  }),
}));

afterEach(() => vi.clearAllMocks());

const note = (n: number, tone: Notification['tone'] = 'err'): Notification => ({
  id: `notification/${n}`,
  ts: Date.UTC(2026, 11, 11, 9, 0, n),
  kind: 'alert',
  tone,
  title: `NodeDown ${n}`,
  body: `body ${n}`,
  href: '/alerts',
});

// The simulator's snapshot, with the notifications of the test, which it can add to.
function bell(initial: Notification[], role: Role = 'operator') {
  const base = createSimulatorSource();
  const listeners = new Set<() => void>();
  let snapshot = { ...base.getSnapshot(), notifications: initial };
  const source: DataSource = {
    ...base,
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter>
          <Notifications />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return {
    push: (n: Notification) =>
      act(() => {
        snapshot = { ...snapshot, notifications: [n, ...snapshot.notifications] };
        listeners.forEach((l) => l());
      }),
  };
}

const trigger = () => screen.getByRole('button', { name: /notifications/i });

describe('the notifications bell', () => {
  it('counts the notifications nobody read, and reads them when the panel opens', () => {
    bell([note(2), note(1)]);
    expect(trigger()).toHaveTextContent('2');
    fireEvent.click(trigger());
    expect(screen.getByText('NodeDown 2')).toBeInTheDocument();
    expect(screen.getByText('NodeDown 1')).toBeInTheDocument();
    expect(trigger()).not.toHaveTextContent('2');
  });

  it('counts again what arrives after the panel was read, and toasts it once', () => {
    const { push } = bell([note(1)]);
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(trigger());
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    push(note(2, 'warn'));
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning).toHaveBeenCalledWith('NodeDown 2', { description: 'body 2' });
    expect(trigger()).toHaveTextContent('1');
    push(note(3, 'ok'));
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('keeps the alerts and drops the job results for a viewer, in the bell and in the toasts', () => {
    const job: Notification = {
      ...note(2, 'ok'),
      kind: 'job',
      title: 'Operation · power off done',
    };
    const { push } = bell([note(1)], 'viewer');
    push(job);
    push(note(3, 'warn'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveTextContent('2');
    fireEvent.click(trigger());
    expect(screen.getByText('NodeDown 1')).toBeInTheDocument();
    expect(screen.queryByText('Operation · power off done')).toBeNull();
  });

  it('says an empty panel is empty', () => {
    bell([]);
    fireEvent.click(trigger());
    expect(screen.getByText('No notification')).toBeInTheDocument();
  });
});
