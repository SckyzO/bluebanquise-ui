import { toast } from '@sckyzo/cosmos-react';
import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { fold } from '../data/nodeset';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { heldAnswer } from '../test-answer';
import { toastsOf } from '../test-toast';
import { useRunAction } from './useRunAction';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

/** The simulator with its store's recordAction spied on, as the hook finds it. */
function spied(record?: DataSource['store']['recordAction']) {
  const real = createSimulatorSource();
  const recordAction = vi.fn(record ?? real.store.recordAction);
  const source = { ...real, store: { ...real.store, recordAction } } as DataSource;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
        {children}
      </RoleContext>
    </DataSourceProvider>
  );
  return { recordAction, wrapper };
}

/** `spied`, with a journal that does not answer until the test refuses the entry. */
function journalHeld() {
  const { answer, reject } = heldAnswer<string>();
  return { ...spied(() => answer), refuse: reject };
}

describe('useRunAction', () => {
  it('gives the job id', () => {
    const { wrapper } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    const onRefused = vi.fn();
    let job: string | null = null;
    act(() => {
      job = result.current(
        'Probe now c211',
        { name: 'Probe now', hosts: ['c211'], reason: '', send: () => '4f2a1c' },
        onRefused
      );
    });
    expect(job).toBe('4f2a1c');
    expect(toast.success).toHaveBeenCalledWith('Probe now c211', expect.anything());
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('the toast of a started job writes its id in mono', () => {
    const { wrapper } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    act(() => {
      result.current('Probe now c211', {
        name: 'Probe now',
        hosts: ['c211'],
        reason: '',
        send: () => '4f2a1c',
      });
    });
    const { description } = vi.mocked(toast.success).mock.calls[0]![1] as {
      description: ReactNode;
    };
    const { container } = render(<>{description}</>);
    expect(container).toHaveTextContent(/^Job 4f2a1c started$/);
    expect(container.querySelector('.font-mono')).toHaveTextContent('4f2a1c');
  });

  it('on several nodes, says the set over the job, cut when it is long', () => {
    const { wrapper } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    // Every other node: a set that does not fold.
    const scattered = Array.from(
      { length: 147 },
      (_, i) => `c${String(2 * i + 1).padStart(3, '0')}`
    );
    act(() => {
      for (const hosts of [['c001', 'c002'], scattered]) {
        result.current('Drain', { name: 'Drain', hosts, reason: 'x', send: () => '4f2a1c' });
      }
    });
    expect(toastsOf(toast.success)).toEqual([
      ['Drain', 'c[001-002] Job 4f2a1c started'],
      ['Drain', 'c[001,003,005] and 144 more Job 4f2a1c started'],
    ]);
  });

  it('cuts the set that a refusal names', () => {
    const { wrapper } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    const busy = fold(Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`));
    act(() => {
      result.current('Resume c101', {
        name: 'Resume',
        hosts: ['c101'],
        reason: '',
        send: () => {
          throw new Error(`Already in a running job, wait for its end: ${busy}`);
        },
      });
    });
    expect(toastsOf(toast.error)).toEqual([
      [
        'Resume c101: refused',
        'Already in a running job, wait for its end: c[101,103,105] and 144 more',
      ],
    ]);
  });

  it('says the set of several nodes over a refusal too', () => {
    const { wrapper } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    act(() => {
      result.current('Drain 2 nodes', {
        name: 'Drain',
        hosts: ['c001', 'c002'],
        reason: 'x',
        send: () => {
          throw new Error('Busy.');
        },
      });
    });
    expect(toastsOf(toast.error)).toEqual([['Drain 2 nodes: refused', 'c[001-002] Busy.']]);
  });

  it('a handler made before a downgrade sends nothing', () => {
    const source = createSimulatorSource();
    let role: Role = 'operator';
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
          {children}
        </RoleContext>
      </DataSourceProvider>
    );
    const { result, rerender } = renderHook(() => useRunAction(), { wrapper });
    const handler = result.current;
    role = 'viewer';
    rerender();
    const send = vi.fn(() => '4f2a1c');
    let job: string | null = 'unset';
    act(() => {
      job = handler('Drain c001', { name: 'Drain', hosts: ['c001'], reason: 'disk swap', send });
    });
    expect(job).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(['actions', 'silences'] as const)('for %s, sends only where the source can', (needs) => {
    const sent = (can: Can) => {
      const source = { ...createSimulatorSource(), can };
      const wrapper = ({ children }: { children: ReactNode }) => (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
            {children}
          </RoleContext>
        </DataSourceProvider>
      );
      const { result } = renderHook(() => useRunAction(needs), { wrapper });
      const send = vi.fn(() => '4f2a1c');
      act(() => void result.current('Do it', { name: 'Do it', hosts: ['c001'], reason: '', send }));
      return send.mock.calls.length;
    };
    expect(sent({ ...CAN_NOTHING, [needs]: true })).toBe(1);
    expect(sent({ ...CAN_ALL, [needs]: false })).toBe(0);
  });

  it('toasts nothing when `said` gives null: the screen shows the result itself', () => {
    const { wrapper, recordAction } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    let id: string | null = null;
    act(() => {
      id = result.current(
        'Silence c211',
        { name: 'Silence', hosts: ['c211'], reason: 'fans', send: () => '3f2a1b2c' },
        undefined,
        () => null
      );
    });
    expect(id).toBe('3f2a1b2c');
    expect(recordAction).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('gives null and the message to onRefused on a refusal', () => {
    const { wrapper, recordAction } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    const onRefused = vi.fn();
    let job: string | null = '';
    act(() => {
      job = result.current(
        'Resume c211',
        {
          name: 'Resume',
          hosts: ['c211'],
          reason: '',
          send: () => {
            throw new Error('Already in a running job, wait for its end: c211');
          },
        },
        onRefused
      );
    });
    expect(job).toBeNull();
    expect(onRefused).toHaveBeenCalledWith('Already in a running job, wait for its end: c211');
    // The caller says it where it asked: no toast besides.
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // A refused action is not an action sent: nothing in the journal.
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('toasts why when no caller takes the refusal', () => {
    const { wrapper, recordAction } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    act(() => {
      result.current('Resume c211', {
        name: 'Resume',
        hosts: ['c211'],
        reason: '',
        send: () => {
          throw new Error('Already in a running job, wait for its end: c211');
        },
      });
    });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Resume c211: refused', {
      description: 'Already in a running job, wait for its end: c211',
    });
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('writes the journal entry of what it sent', async () => {
    const { wrapper, recordAction } = spied();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    // Awaited: a warning would come with the journal's answer.
    await act(async () => {
      result.current('Drain c001', {
        name: 'Drain',
        hosts: ['c001'],
        reason: 'disk swap',
        send: (a) => a.drain(['c001'], 'disk swap', 'jdoe'),
      });
    });
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c001'], action: 'Drain', text: 'disk swap' },
      'jdoe'
    );
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('gives the job id at once, and warns when the journal refuses, after its toast', async () => {
    const { wrapper, refuse } = journalHeld();
    const { result } = renderHook(() => useRunAction(), { wrapper });
    const job = result.current('Start maintenance c211', {
      name: 'Start maintenance',
      hosts: ['c211'],
      reason: 'fan',
      send: () => '4f2a1c',
    });
    expect(job).toBe('4f2a1c');
    expect(toast.success).toHaveBeenCalledWith('Start maintenance c211', expect.anything());
    await act(async () => {});
    expect(toast.warning).not.toHaveBeenCalled();
    await act(async () => refuse(new Error('The journal is full')));
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not written to the journal', {
      description: 'The journal is full',
    });
    // The warning comes after the success toast.
    expect(vi.mocked(toast.warning).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(toast.success).mock.invocationCallOrder[0]!
    );
  });

  it('warns of the journal even once the component has gone', async () => {
    const { wrapper, refuse } = journalHeld();
    const { result, unmount } = renderHook(() => useRunAction(), { wrapper });
    result.current('Drain c001', {
      name: 'Drain',
      hosts: ['c001'],
      reason: 'disk swap',
      send: () => '4f2a1c',
    });
    unmount();
    await act(async () => refuse(new Error('The journal is full')));
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not written to the journal', {
      description: 'The journal is full',
    });
  });
});
