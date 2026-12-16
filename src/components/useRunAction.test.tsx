import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext } from '../app/role';
import { useRunAction } from './useRunAction';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

const operator = ({ children }: { children: ReactNode }) => (
  <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
    {children}
  </RoleContext>
);

describe('useRunAction', () => {
  it('gives the job id', () => {
    const { result } = renderHook(() => useRunAction(), { wrapper: operator });
    const onRefused = vi.fn();
    let job: string | null = null;
    act(() => {
      job = result.current('Probe now c211', () => '4f2a1c', onRefused);
    });
    expect(job).toBe('4f2a1c');
    expect(toast.success).toHaveBeenCalledWith('Probe now c211', expect.anything());
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('gives null and the message to onRefused on a refusal', () => {
    const { result } = renderHook(() => useRunAction(), { wrapper: operator });
    const onRefused = vi.fn();
    let job: string | null = '';
    act(() => {
      job = result.current(
        'Resume c211',
        () => {
          throw new Error('Already in a running job, wait for its end: c211');
        },
        onRefused
      );
    });
    expect(job).toBeNull();
    expect(onRefused).toHaveBeenCalledWith('Already in a running job, wait for its end: c211');
    // The toast still says why, as for any refusal.
    expect(toast.error).toHaveBeenCalledWith('Resume c211: refused', {
      description: 'Already in a running job, wait for its end: c211',
    });
    expect(toast.success).not.toHaveBeenCalled();
  });
});
