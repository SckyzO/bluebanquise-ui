import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import type { Can } from '../data/source';
import { Unconfirmed } from '../store/errors';
import { heldAnswer } from '../test-answer';
import { useFormWrite, useStoreQueue, useStoreWrite } from './useStoreWrite';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

// The role the test gives, changed by rendering again with another one.
const asRole =
  (role: Role, can: Can = CAN_ALL) =>
  ({ children }: { children: ReactNode }) => (
    <RoleContext value={roleValue({ user: 'jdoe', role }, can, () => {})}>{children}</RoleContext>
  );

/** A write under way: it ends when the test says how. */
function held() {
  const { answer, resolve, reject } = heldAnswer<string>();
  return { write: vi.fn(() => answer), resolve, reject };
}

const NOTE = 'Note added to c017';

describe('useStoreWrite', () => {
  it('toasts what it did and gives true, once the write is through and not before', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const { write, resolve } = held();
    const ended = vi.fn();
    const wrote = result.current(NOTE, write);
    void wrote.then(ended);
    await act(async () => {});
    expect(write).toHaveBeenCalledTimes(1);
    expect(ended).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    resolve('n-1');
    expect(await wrote).toBe(true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(NOTE);
  });

  it('toasts what the write did, when `done` is computed from its result', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const ok = await result.current(
      (taken: string[]) => `You are on ${taken.join(', ')}`,
      () => Promise.resolve(['c002'])
    );
    expect(ok).toBe(true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c002');
  });

  it('warns, not succeeds, when `done` gives a warning: the write went through', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const ok = await result.current(
      (taken: string[]) => (taken.length === 0 ? { warning: 'Already taken' } : 'Taken'),
      () => Promise.resolve<string[]>([])
    );
    expect(ok).toBe(true);
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Already taken');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says nothing when `done` gives null: the screen that wrote says it itself', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const ok = await result.current(
      () => null,
      () => Promise.resolve(['c301'])
    );
    expect(ok).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('toasts the refusal and gives false', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const ok = await result.current(NOTE, () =>
      Promise.reject(new Error('One line only: the reason holds a line break.'))
    );
    expect(ok).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'One line only: the reason holds a line break.',
    });
  });

  it('warns that a write with no clear answer is not confirmed, not "Not saved"', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const lost = new Unconfirmed(new Error('Failed to fetch'));
    expect(await result.current(NOTE, () => Promise.reject(lost))).toBe(false);
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not confirmed', {
      description: lost.message,
    });
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('sends nothing and gives false while a write is under way, then writes again', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const first = held();
    const wrote = result.current(NOTE, first.write);
    const again = vi.fn(() => Promise.resolve('n-2'));
    expect(await result.current('Again', again)).toBe(false);
    expect(again).not.toHaveBeenCalled();
    first.resolve('n-1');
    expect(await wrote).toBe(true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(NOTE);
    expect(await result.current('Again', again)).toBe(true);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('writes again after a refusal', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    expect(await result.current(NOTE, () => Promise.reject(new Error('Too long')))).toBe(false);
    expect(await result.current(NOTE, () => Promise.resolve('n-1'))).toBe(true);
  });

  it('toasts why when the write throws in the call, and writes again after it', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const thrown = () => {
      throw new Error('Unknown host c999.');
    };
    expect(await result.current(NOTE, thrown)).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'Unknown host c999.',
    });
    expect(await result.current(NOTE, () => Promise.resolve('n-1'))).toBe(true);
  });

  it('two components write at once: each has its own gate', async () => {
    const wrapper = asRole('operator');
    const one = renderHook(() => useStoreWrite(), { wrapper });
    const other = renderHook(() => useStoreWrite(), { wrapper });
    const first = held();
    const wrote = one.result.current(NOTE, first.write);
    expect(await other.result.current('Other', () => Promise.resolve('n-2'))).toBe(true);
    first.resolve('n-1');
    expect(await wrote).toBe(true);
  });

  it('lets through what is thrown and is no Error, and writes again after it', async () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const { write, reject } = held();
    const wrote = result.current(NOTE, write);
    reject('a bug');
    await expect(wrote).rejects.toBe('a bug');
    expect(toast.error).not.toHaveBeenCalled();
    expect(await result.current(NOTE, () => Promise.resolve('n-1'))).toBe(true);
  });

  it('a handler made before a downgrade writes nothing', async () => {
    let role: Role = 'operator';
    const { result, rerender } = renderHook(() => useStoreWrite(), {
      wrapper: ({ children }) => asRole(role)({ children }),
    });
    const handler = result.current;
    role = 'viewer';
    rerender();
    const write = vi.fn(() => Promise.resolve('n-1'));
    expect(await handler(NOTE, write)).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(['through', 'refused'])(
    'a role lost while a write is under way still says how it ended: %s',
    async (end) => {
      let role: Role = 'operator';
      const { result, rerender } = renderHook(() => useStoreWrite(), {
        wrapper: ({ children }) => asRole(role)({ children }),
      });
      const { write, resolve, reject } = held();
      const wrote = result.current(NOTE, write);
      role = 'viewer';
      rerender();
      if (end === 'through') resolve('n-1');
      else reject(new Error('operator level needed'));
      expect(await wrote).toBe(end === 'through');
      if (end === 'through') expect(toast.success).toHaveBeenCalledExactlyOnceWith(NOTE);
      else
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
          description: 'operator level needed',
        });
    }
  );

  it('says nothing and gives false once the component has gone', async () => {
    const { result, unmount } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const { write, resolve } = held();
    const done = vi.fn(() => NOTE);
    const wrote = result.current(done, write);
    unmount();
    resolve('n-1');
    expect(await wrote).toBe(false);
    expect(done).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says a refusal even once the component has gone', async () => {
    const { result, unmount } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const { write, reject } = held();
    const wrote = result.current(NOTE, write);
    unmount();
    reject(new Error('The store does not answer'));
    expect(await wrote).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'The store does not answer',
    });
  });

  it('knows its component is there under StrictMode, which runs its effects twice', async () => {
    const { result } = renderHook(() => useStoreWrite(), {
      wrapper: asRole('operator'),
      reactStrictMode: true,
    });
    expect(await result.current(NOTE, () => Promise.resolve('n-1'))).toBe(true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(NOTE);
  });

  it('writes where the source has a store, whatever else it cannot do, and nowhere else', async () => {
    const wrote = async (can: Can) => {
      const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator', can) });
      const write = vi.fn(() => Promise.resolve('n-1'));
      await result.current(NOTE, write);
      return write.mock.calls.length;
    };
    expect(await wrote({ ...CAN_NOTHING, store: true })).toBe(1);
    expect(await wrote({ ...CAN_ALL, store: false })).toBe(0);
  });
});

describe('useStoreQueue', () => {
  /** Three writes sent at once, `a`, `b` and `c`, each ending when the test says how. */
  function three(wrapper = asRole('operator')) {
    const hook = renderHook(() => useStoreQueue(), { wrapper });
    const writes = { a: held(), b: held(), c: held() };
    const ends = (['a', 'b', 'c'] as const).map((key) =>
      hook.result.current(key, `Wrote ${key}`, writes[key].write)
    );
    return { ...hook, writes, ends };
  }

  it('sends the first in the call, and each other once the one before has answered', async () => {
    const { writes, ends } = three();
    expect(writes.a.write).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(writes.b.write).not.toHaveBeenCalled();
    writes.a.resolve('1');
    expect(await ends[0]).toBe(true);
    await act(async () => {});
    expect(writes.b.write).toHaveBeenCalledTimes(1);
    expect(writes.c.write).not.toHaveBeenCalled();
    writes.b.resolve('2');
    writes.c.resolve('3');
    expect(await Promise.all(ends)).toEqual([true, true, true]);
    expect(vi.mocked(toast.success).mock.calls).toEqual([['Wrote a'], ['Wrote b'], ['Wrote c']]);
  });

  it.each([
    ['refused', new Error('Too long')],
    ['no Error', 'a bug'],
  ])('goes on after a write that fails: %s', async (_, why) => {
    const { writes, ends } = three();
    const first = ends[0]!.catch((e: unknown) => e);
    writes.a.reject(why);
    expect(await first).toBe(why instanceof Error ? false : why);
    writes.b.resolve('2');
    expect(await ends[1]).toBe(true);
  });

  it('gives null for a write under way or waiting already, and takes it again after', async () => {
    const { result, writes, ends } = three();
    const again = vi.fn(() => Promise.resolve('n'));
    expect(await result.current('a', 'Again', again)).toBeNull();
    expect(await result.current('c', 'Again', again)).toBeNull();
    for (const { resolve } of Object.values(writes)) resolve('n');
    await Promise.all(ends);
    expect(again).not.toHaveBeenCalled();
    expect(await result.current('a', 'Again', again)).toBe(true);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('checks the role when a write goes, not when it is asked, and says each one it drops', async () => {
    let role: Role = 'operator';
    const { writes, ends, rerender } = three(({ children }) => asRole(role)({ children }));
    role = 'viewer';
    rerender();
    writes.a.resolve('1');
    expect(await Promise.all(ends)).toEqual([true, false, false]);
    expect(writes.b.write).not.toHaveBeenCalled();
    expect(writes.c.write).not.toHaveBeenCalled();
    const dropped = ['Not saved', { description: 'Your account can no longer write in BBUI.' }];
    expect(vi.mocked(toast.error).mock.calls).toEqual([dropped, dropped]);
  });

  it('says nothing of a write asked by a role that cannot write, waiting or not', async () => {
    let role: Role = 'operator';
    const { result, rerender } = renderHook(() => useStoreQueue(), {
      wrapper: ({ children }) => asRole(role)({ children }),
    });
    const first = held();
    const wrote = result.current('a', 'Wrote a', first.write);
    role = 'viewer';
    rerender();
    const late = vi.fn(() => Promise.resolve('n'));
    const waited = result.current('b', 'Wrote b', late);
    first.resolve('1');
    expect(await Promise.all([wrote, waited])).toEqual([true, false]);
    expect(await result.current('c', 'Wrote c', late)).toBe(false);
    expect(late).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('still sends what waits once the component has gone', async () => {
    const { writes, ends, unmount } = three();
    unmount();
    writes.a.resolve('1');
    writes.b.resolve('2');
    writes.c.resolve('3');
    expect(await Promise.all(ends)).toEqual([false, false, false]);
    expect(writes.b.write).toHaveBeenCalledTimes(1);
    expect(writes.c.write).toHaveBeenCalledTimes(1);
  });
});

describe('useFormWrite', () => {
  const form = () =>
    renderHook(() => useFormWrite({ current: null }), { wrapper: asRole('operator') });

  it.each([
    ['its text', NOTE, [[NOTE]], []],
    ['its warning', { warning: 'Already taken' }, [], [['Already taken']]],
    ['nothing for null', null, [], []],
  ])(
    'says a write that went through once its form has gone, and gives false: %s',
    async (_, said, successes, warnings) => {
      const { result, unmount } = form();
      const { write, resolve } = held();
      let wrote!: Promise<boolean>;
      act(() => void (wrote = result.current.storeWrite(() => said, write)));
      unmount();
      resolve('n-1');
      expect(await wrote).toBe(false);
      expect(vi.mocked(toast.success).mock.calls).toEqual(successes);
      expect(vi.mocked(toast.warning).mock.calls).toEqual(warnings);
      expect(toast.error).not.toHaveBeenCalled();
    }
  );
});
