import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { DirectorProvider } from '../../app/directorContext';
import { RoleProvider } from '../../app/RoleProvider';
import { useRole, type Role } from '../../app/role';
import { Shell } from '../../app/Shell';
import { DEFAULT_CONFIG } from '../../config';
import type { Snapshot } from '../../data/model';
import { namesText } from '../../data/nodeset';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { toastsOf } from '../../test-toast';
import { BatchRunner } from './BatchRunner';
import { BATCH_GAP_MS, batchesOf, racksOf, type PowerChangeKey } from './guards';
import { NOT_SENT_ROLE, useBatches, type SentAction } from './useBatches';
import { useNodeAction } from './useNodeAction';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);

/** The time goes by, a second at a time: the page draws what it learns in each. */
const play = (ms: number) => {
  for (let left = ms; left > 0; left -= 1000) {
    act(() => void vi.advanceTimersByTime(Math.min(1000, left)));
  }
};

/**
 * The batches as the Shell holds them, for a role that starts as `role` and can change: what
 * `useNodeAction` sends, and what `useBatches` says of it. The packs and the store are spied on.
 */
function mount(role: Role) {
  const source = createSimulatorSource();
  const power = vi.spyOn(source.act, 'power');
  const maintStart = vi.spyOn(source.act, 'maintStart');
  const recordAction = vi.spyOn(source.store, 'recordAction');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <DirectorProvider director={source.director}>
        <RoleProvider>
          <BatchRunner>{children}</BatchRunner>
        </RoleProvider>
      </DirectorProvider>
    </DataSourceProvider>
  );
  const { result, unmount } = renderHook(
    () => ({ send: useNodeAction(), batches: useBatches(), role: useRole() }),
    { wrapper }
  );
  act(() => result.current.role.setRole!(role));
  const trySend = (...args: Parameters<typeof result.current.send>): SentAction | null => {
    let sent: SentAction | null = null;
    act(() => {
      sent = result.current.send(...args);
    });
    return sent;
  };
  const send = (...args: Parameters<typeof result.current.send>): SentAction => {
    const sent = trySend(...args);
    expect(sent).not.toBeNull();
    return sent!;
  };
  /** The batches `hosts` go in. */
  const batchesFor = (key: PowerChangeKey, hosts: string[]) =>
    batchesOf(key, hosts, racksOf(source.getSnapshot().hosts));
  /** The action as the result reads it now. */
  const now = (id: string) => result.current.batches.get(id)!;
  const setRole = (next: Role) => act(() => result.current.role.setRole!(next));
  return {
    source,
    power,
    maintStart,
    recordAction,
    batchesFor,
    send,
    trySend,
    now,
    setRole,
    unmount,
  };
}

describe('useBatches', () => {
  it('sends batches 10 s apart, spread over the racks', () => {
    const { source, power, batchesFor, send, now } = mount('admin');
    const [one, two, three] = batchesFor('powerReset', names(101));
    // Picked in any order: the batches are the same.
    const sent = send('powerReset', names(101).reverse(), 'cooling check');
    const at = source.getSnapshot().now;

    expect(power).toHaveBeenCalledExactlyOnceWith(one, 'reset', 'jdoe');
    expect(sent.sentAt).toBe(at);
    expect(sent.batches!.map((b) => [b.hosts, b.due])).toEqual([
      [one, at],
      [two, at + BATCH_GAP_MS],
      [three, at + 2 * BATCH_GAP_MS],
    ]);
    expect(sent.batches![0]).toMatchObject({ sentAt: at, job: sent.id, refused: null });
    expect(sent.batches![1]).toMatchObject({ sentAt: null, job: null, refused: null });

    play(BATCH_GAP_MS - 1);
    expect(power).toHaveBeenCalledTimes(1);
    play(1);
    expect(power).toHaveBeenCalledTimes(2);
    expect(power).toHaveBeenLastCalledWith(two, 'reset', 'jdoe');
    play(BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(3);
    expect(power).toHaveBeenLastCalledWith(three, 'reset', 'jdoe');
    play(10 * BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(3);

    // The result follows each batch: its job, on the world clock.
    const done = now(sent.id);
    expect(done.jobs).toHaveLength(3);
    expect(done.batches!.map((b) => b.job)).toEqual(done.jobs);
    expect(done.batches!.every((b) => b.sentAt !== null && b.refused === null)).toBe(true);
    expect(done.batches![2]!.sentAt).toBeGreaterThanOrEqual(at + 2 * BATCH_GAP_MS);
  });

  it('the first batch writes one entry for every host, in 3 batches; the others none', () => {
    const { recordAction, batchesFor, send } = mount('admin');
    const batches = batchesFor('powerReset', names(101));
    send('powerReset', names(101), 'cooling check');
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: batches.flat(), action: 'Power reset', text: 'cooling check', batches: 3 },
      'jdoe'
    );
    play(2 * BATCH_GAP_MS);
    expect(recordAction).toHaveBeenCalledTimes(1);
    // The toast that stays counts the batches: only the last one, which takes it away, has its own.
    expect(vi.mocked(toast.success).mock.calls.map(([title]) => title)).toEqual([
      `Power reset ${batches[2]![0]}, batch 3 of 3`,
    ]);
  });

  it.each<Role>(['operator', 'viewer'])(
    'a role lost stops the rest, with "Not sent: your role changed." (%s)',
    (role) => {
      const { power, send, now, setRole } = mount('admin');
      const sent = send('powerOff', names(401), 'cooling check');
      setRole(role);
      play(60_000);
      expect(power).toHaveBeenCalledTimes(1);
      const left = now(sent.id).batches!;
      expect(left[0]).toMatchObject({ job: sent.id, refused: null });
      for (const batch of left.slice(1)) {
        expect(batch).toMatchObject({ sentAt: null, job: null, refused: NOT_SENT_ROLE });
      }
      expect(NOT_SENT_ROLE).toBe('Not sent: your role changed.');
      expect(toastsOf(toast.error)).toEqual([
        ['Power off 201 nodes: not sent', 'c[201-401] Your role changed.'],
      ]);
    }
  );

  it('a role lost before the last batch writes "Power reset not sent" on the hosts never sent', () => {
    const { power, recordAction, batchesFor, send, setRole } = mount('admin');
    send('powerReset', names(101), 'cooling check');
    play(BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(2);
    setRole('operator');
    play(BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      {
        hosts: batchesFor('powerReset', names(101))[2],
        action: 'Power reset not sent',
        text: 'the role changed',
      },
      'jdoe'
    );
  });

  it('hosts never sent that the journal refuses to name: a toast warns', async () => {
    const { recordAction, send, setRole } = mount('admin');
    send('powerReset', names(51), 'cooling check');
    setRole('operator');
    recordAction.mockRejectedValueOnce(new Error('The journal is full'));
    play(BATCH_GAP_MS);
    expect(recordAction).toHaveBeenCalledTimes(2);
    await act(async () => {});
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not written to the journal', {
      description: 'The journal is full',
    });
  });

  it('a batch the pack refuses is not sent, the journal says so, and the rest go on', () => {
    const { power, recordAction, batchesFor, send, now } = mount('admin');
    const batches = batchesFor('powerOn', names(101));
    const sent = send('powerOn', names(101), 'rack back');
    power.mockImplementationOnce(() => {
      throw new Error('Already in a running job, wait for its end: c010');
    });
    play(BATCH_GAP_MS);
    expect(now(sent.id).batches![1]).toMatchObject({
      job: null,
      sentAt: null,
      refused: 'Already in a running job, wait for its end: c010',
    });
    expect(recordAction).toHaveBeenLastCalledWith(
      {
        hosts: batches[1],
        action: 'Power on not sent',
        text: 'Already in a running job, wait for its end: c010',
      },
      'jdoe'
    );
    // The dialog that sent it may be closed by now: a toast says which batch.
    expect(toastsOf(toast.error)).toEqual([
      [
        'Power on 50 nodes, batch 2 of 3: refused',
        `${namesText(batches[1]!)} Already in a running job, wait for its end: c010`,
      ],
    ]);
    play(BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(3);
    expect(now(sent.id).batches![2]!.job).not.toBeNull();
  });

  it('a first batch the pack refuses sends nothing more and writes nothing', () => {
    const { power, recordAction, trySend } = mount('admin');
    power.mockImplementationOnce(() => {
      throw new Error('Already in a running job, wait for its end: c001');
    });
    const onRefused = vi.fn();
    expect(trySend('powerReset', names(101), 'cooling check', { onRefused })).toBeNull();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(
      'Already in a running job, wait for its end: c001'
    );
    // The caller says it: no toast besides.
    expect(toast.error).not.toHaveBeenCalled();
    play(3 * BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(1);
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('a first batch refused with no caller to say it: the toast names the whole action', () => {
    const { power, trySend } = mount('admin');
    power.mockImplementationOnce(() => {
      throw new Error('Already in a running job, wait for its end: c001');
    });
    expect(trySend('powerReset', names(101), 'cooling check')).toBeNull();
    expect(toastsOf(toast.error)).toEqual([
      [
        'Power reset 101 nodes: refused',
        'c[001-101] Already in a running job, wait for its end: c001',
      ],
    ]);
  });

  it('the batches left stop when the runner goes, as a Log out does, and the journal says so', () => {
    const { power, recordAction, batchesFor, send, unmount } = mount('admin');
    send('powerReset', names(101), 'cooling check');
    unmount();
    play(3 * BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(1);
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      {
        hosts: batchesFor('powerReset', names(101)).slice(1).flat(),
        action: 'Power reset not sent',
        text: 'logged out',
      },
      'jdoe'
    );
  });

  it('a take-out whose drain still runs when the runner goes: maintenance is not sent, and the journal says so', () => {
    const { source, maintStart, recordAction, send, unmount } = mount('admin');
    source.subscribe(() => {});
    send('takeOut', names(2), 'cooling check');
    unmount();
    play(3 * BATCH_GAP_MS);
    expect(maintStart).not.toHaveBeenCalled();
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      { hosts: names(2), action: 'Start maintenance not sent', text: 'logged out' },
      'jdoe'
    );
  });

  it('a runner that goes with nothing left to send writes nothing more', () => {
    const { recordAction, send, unmount } = mount('admin');
    send('powerReset', names(51), 'cooling check');
    play(BATCH_GAP_MS);
    unmount();
    expect(recordAction).toHaveBeenCalledTimes(1);
  });

  describe('the Director replaces the cluster', () => {
    type Director = ReturnType<typeof createSimulatorSource>['director'];
    // A new cluster is told from the last by when it started, so the clock moves between the two: too
    // little for a drain to end.
    const MOMENT = 100;
    /** The runner in a page that reads the cluster: with no reader, the simulator stops. */
    const mountRead = () => {
      const mounted = mount('admin');
      mounted.source.subscribe(() => {});
      return mounted;
    };

    it.each<[string, (director: Director) => void]>([
      ['a reset', (director) => director.reset()],
      ['a step back', (director) => director.previous()],
      ['another size', (director) => director.setSize('small')],
    ])('%s drops the batches still to send, and says nothing', (_, replace) => {
      const { source, power, recordAction, send, now } = mountRead();
      const { director } = source;
      const offIn = (snapshot: Snapshot) =>
        snapshot.hosts.filter((h) => h.power === 'off').map((h) => h.name);
      const already = offIn(source.getSnapshot());
      act(() => {
        director.select('rack');
        director.next();
      });
      const sent = send('powerOff', names(401), 'cooling check');
      vi.mocked(toast.success).mockClear();
      play(MOMENT);
      act(() => replace(director));
      play(3 * BATCH_GAP_MS);

      expect(power).toHaveBeenCalledTimes(1);
      // A node is off from the start: the new cluster has no other, but the ones its size leaves out.
      const off = offIn(source.getSnapshot());
      expect(off.filter((name) => !already.includes(name))).toEqual([]);
      // Its id can be the one of another job in the new cluster.
      expect(now(sent.id)).toBeUndefined();
      // Nobody refused anything: the first batch's entry is the only one.
      expect(recordAction).toHaveBeenCalledTimes(1);
      expect(toast.success).not.toHaveBeenCalled();
      // The toast that stayed goes with them.
      expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith(`batches-${sent.id}`);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('a reset drops the Start maintenance of a take-out, whatever takes its id', () => {
      const { source, maintStart, send, now } = mountRead();
      const takeOut = send('takeOut', names(2), 'cooling check');
      play(MOMENT);
      act(() => source.director.reset());
      // The new cluster numbers its jobs as the old one did.
      const drain = send('drain', names(2), 'kernel update');
      expect(drain.id).toBe(takeOut.id);
      // A take-out of the new cluster has the runner read the jobs again: it follows its own alone.
      const next = names(4).slice(2);
      send('takeOut', next, 'fan swap');
      play(3 * BATCH_GAP_MS);

      const job = source.getSnapshot().actions.find((j) => j.id === drain.id);
      expect(job).toMatchObject({ action: 'drain', state: 'success' });
      expect(maintStart).toHaveBeenCalledExactlyOnceWith(next, 'fan swap', 'jdoe');
      // What it holds under that id is the drain.
      expect(now(takeOut.id)).toMatchObject({ key: 'drain', maintenance: null });
    });

    it('a new action after a reset goes in batches as any other', () => {
      const { source, power, batchesFor, send, now } = mountRead();
      send('powerOff', names(401), 'cooling check');
      play(MOMENT);
      act(() => source.director.reset());
      const sent = send('powerReset', names(51), 'cooling check');
      play(3 * BATCH_GAP_MS);
      expect(power).toHaveBeenCalledTimes(3);
      expect(power).toHaveBeenLastCalledWith(
        batchesFor('powerReset', names(51))[1],
        'reset',
        'jdoe'
      );
      expect(now(sent.id).batches!.every((b) => b.job !== null)).toBe(true);
    });
  });
});

describe('the Shell holds the batches', () => {
  function PowerPage() {
    const send = useNodeAction();
    return (
      <button type="button" onClick={() => send('powerReset', names(101), 'cooling check')}>
        Reset 101
      </button>
    );
  }

  it('a page change does not stop them', async () => {
    const source = createSimulatorSource();
    const power = vi.spyOn(source.act, 'power');
    const router = createMemoryRouter(
      [
        {
          element: <Shell />,
          children: [
            { path: 'power', element: <PowerPage /> },
            { path: 'other', element: <p>Elsewhere</p> },
          ],
        },
      ],
      { initialEntries: ['/power'] }
    );
    render(
      <DataSourceProvider source={source}>
        <App router={router} loaded={{ config: DEFAULT_CONFIG, warning: null }} />
      </DataSourceProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /jdoe/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Admin/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Reset 101' }));
    expect(power).toHaveBeenCalledTimes(1);
    await act(() => router.navigate('/other'));
    expect(screen.queryByRole('button', { name: 'Reset 101' })).toBeNull();
    expect(screen.getByText('Elsewhere')).toBeInTheDocument();

    play(2 * BATCH_GAP_MS);
    expect(power).toHaveBeenCalledTimes(3);
    expect(power.mock.lastCall![0]).toHaveLength(1);
  });
});
