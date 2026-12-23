import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import type { Can } from '../data/source';
import { useStoreWrite } from './useStoreWrite';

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

describe('useStoreWrite', () => {
  it('toasts what it did and returns true', () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    const write = vi.fn(() => 'n-1');
    let ok = false;
    act(() => {
      ok = result.current('Note added to c017', write);
    });
    expect(ok).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Note added to c017');
  });

  it('toasts what the write did, when `done` is computed from its result', () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    let ok = false;
    act(() => {
      ok = result.current(
        (taken: string[]) => `You are on ${taken.join(', ')}`,
        () => ['c002']
      );
    });
    expect(ok).toBe(true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c002');
  });

  it('warns, not succeeds, when `done` gives a warning: the write went through', () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    let ok = false;
    act(() => {
      ok = result.current(
        (taken: string[]) => (taken.length === 0 ? { warning: 'Already taken' } : 'Taken'),
        () => [] as string[]
      );
    });
    expect(ok).toBe(true);
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Already taken');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says nothing when `done` gives null: the screen that wrote says it itself', () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    let ok = false;
    act(() => {
      ok = result.current(
        () => null,
        () => ['c301']
      );
    });
    expect(ok).toBe(true);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('toasts the refusal and returns false', () => {
    const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator') });
    let ok = true;
    act(() => {
      ok = result.current('Note added to c017', () => {
        throw new Error('One line only: the reason holds a line break.');
      });
    });
    expect(ok).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Not saved', {
      description: 'One line only: the reason holds a line break.',
    });
  });

  it('a handler made before a downgrade writes nothing', () => {
    let role: Role = 'operator';
    const { result, rerender } = renderHook(() => useStoreWrite(), {
      wrapper: ({ children }) => asRole(role)({ children }),
    });
    const handler = result.current;
    role = 'viewer';
    rerender();
    const write = vi.fn(() => 'n-1');
    let ok = true;
    act(() => {
      ok = handler('Note added to c017', write);
    });
    expect(ok).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('writes where the source has a store, whatever else it cannot do, and nowhere else', () => {
    const wrote = (can: Can) => {
      const { result } = renderHook(() => useStoreWrite(), { wrapper: asRole('operator', can) });
      const write = vi.fn(() => 'n-1');
      act(() => void result.current('Note added to c017', write));
      return write.mock.calls.length;
    };
    expect(wrote({ ...CAN_NOTHING, store: true })).toBe(1);
    expect(wrote({ ...CAN_ALL, store: false })).toBe(0);
  });
});
