import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { JournalEntry, JournalThread } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { useThread } from './useThread';

function withSource(source: DataSource, role: Role = 'operator') {
  return ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        {children}
      </RoleContext>
    </DataSourceProvider>
  );
}

const entry = (id: string): JournalEntry => ({
  id,
  kind: 'note',
  hosts: ['c017'],
  action: null,
  text: id,
  part: null,
  serial: null,
  ticket: null,
  batches: null,
  by: 'jdoe',
  at: 0,
});
const threadOf = (...ids: string[]): JournalThread => ({ entries: ids.map(entry), more: false });

describe('useThread', () => {
  it("asks again when the board's revision moves", async () => {
    const real = createSimulatorSource();
    const queryThread = vi.fn(real.queryThread);
    const source = { ...real, queryThread } as DataSource;
    const { result } = renderHook(() => useThread(['c017'], 0), {
      wrapper: withSource(source),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(queryThread).toHaveBeenCalledExactlyOnceWith(['c017'], 0);
    const before = result.current!.entries.length;
    act(() => {
      source.store.addNote(['c017'], 'a note that moves the revision', 'jdoe');
    });
    await waitFor(() => expect(result.current!.entries).toHaveLength(before + 1));
    expect(result.current!.entries.at(-1)!.text).toBe('a note that moves the revision');
    expect(queryThread).toHaveBeenCalledTimes(2);
  });

  it('never asks for a viewer, who reads no thread', () => {
    const real = createSimulatorSource();
    const queryThread = vi.fn(real.queryThread);
    const source = { ...real, queryThread } as DataSource;
    const { result } = renderHook(() => useThread(['c017'], 0), {
      wrapper: withSource(source, 'viewer'),
    });
    expect(result.current).toBeNull();
    act(() => {
      source.store.addNote(['c017'], 'a note that moves the revision', 'jdoe');
    });
    expect(result.current).toBeNull();
    expect(queryThread).not.toHaveBeenCalled();
  });

  it('asks for an operator on a source that only reads', async () => {
    const { result } = renderHook(() => useThread(['c017'], 0), {
      wrapper: withSource({ ...createSimulatorSource(), can: CAN_NOTHING }),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
  });

  it('drops an answer to the nodes it asked for before, and reads nothing for the new ones until theirs comes', async () => {
    const real = createSimulatorSource();
    const answers = new Map<string, (t: JournalThread) => void>();
    const queryThread = vi.fn(
      (hosts: string[]) =>
        new Promise<JournalThread>((resolve) => answers.set(hosts.join(), resolve))
    );
    const source = { ...real, queryThread } as DataSource;
    const { result, rerender } = renderHook(({ hosts }) => useThread(hosts, 0), {
      wrapper: withSource(source),
      initialProps: { hosts: ['c017'] },
    });
    // c017's answer is late: the panel moved to c145 before it came.
    rerender({ hosts: ['c145'] });
    await act(async () => answers.get('c145')!(threadOf('new')));
    await act(async () => answers.get('c017')!(threadOf('late')));
    expect(result.current?.entries.map((e) => e.text)).toEqual(['new']);
    // Another item's panel: c145's thread is not shown for it while its own is read.
    rerender({ hosts: ['c330'] });
    expect(result.current).toBeNull();
    await act(async () => answers.get('c330')!(threadOf('c330')));
    expect(result.current?.entries.map((e) => e.text)).toEqual(['c330']);
  });

  it('says why the store refused', async () => {
    const real = createSimulatorSource();
    const queryThread = vi.fn(() => Promise.reject(new Error('operators only')));
    const source = { ...real, queryThread } as DataSource;
    const { result } = renderHook(() => useThread(['c017'], 0), {
      wrapper: withSource(source),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({ entries: [], more: false, error: 'operators only' });
  });
});
