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

const entry = (id: string, host = 'c017'): JournalEntry => ({
  id,
  kind: 'note',
  hosts: [host],
  action: null,
  text: id,
  removed: null,
  part: null,
  serial: null,
  ticket: null,
  batches: null,
  by: 'jdoe',
  at: 0,
});
const threadOf = (host: string, id: string): JournalThread => ({
  entries: [entry(id, host)],
  more: false,
});
/** A node whose whole thread is asked. */
const whole = (host: string): ReadonlyMap<string, number> => new Map([[host, 0]]);
const C017 = whole('c017');

describe('useThread', () => {
  it("asks again when the board's revision moves", async () => {
    const real = createSimulatorSource();
    const queryThread = vi.fn(real.queryThread);
    const source = { ...real, queryThread } as DataSource;
    const { result } = renderHook(() => useThread(C017), {
      wrapper: withSource(source),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(queryThread).toHaveBeenCalledExactlyOnceWith(['c017'], 0, expect.any(AbortSignal));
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
    const { result } = renderHook(() => useThread(C017), {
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
    const { result } = renderHook(() => useThread(C017), {
      wrapper: withSource({ ...createSimulatorSource(), can: CAN_NOTHING }),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
  });

  it('asks from the earliest time, and keeps what counts for one of the nodes it names', async () => {
    const on = (id: string, at: number, ...hosts: string[]) => ({ ...entry(id), at, hosts });
    const entries = [
      on('the first, from its time', 10, 'c001'),
      on('the second, too early', 15, 'c002'),
      on('both, late enough for the first', 15, 'c001', 'c002'),
      on('the second and one that is not of the issue', 15, 'c002', 'c009'),
      on('the second, from its time', 20, 'c002'),
    ];
    const queryThread = vi.fn(() => Promise.resolve({ entries, more: true }));
    const source = { ...createSimulatorSource(), queryThread } as DataSource;
    const since = new Map([
      ['c001', 10],
      ['c002', 20],
    ]);
    const { result } = renderHook(() => useThread(since), { wrapper: withSource(source) });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(queryThread).toHaveBeenCalledExactlyOnceWith(
      ['c001', 'c002'],
      10,
      expect.any(AbortSignal)
    );
    expect(result.current).toEqual({
      entries: [entries[0], entries[2], entries[4]],
      more: true,
      error: null,
    });
  });

  it('keeps the thread on screen, and asks nothing, while the time of a node moves', async () => {
    const on = (id: string, at: number, host: string) => ({ ...entry(id, host), at });
    const entries = [on('first', 10, 'c001'), on('second', 15, 'c002'), on('third', 30, 'c002')];
    const queryThread = vi.fn(() => Promise.resolve({ entries, more: false }));
    const source = { ...createSimulatorSource(), queryThread } as DataSource;
    const at = (second: number) =>
      new Map([
        ['c001', 10],
        ['c002', second],
      ]);
    const { result, rerender } = renderHook(({ since }) => useThread(since), {
      wrapper: withSource(source),
      initialProps: { since: at(20) },
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.entries.map((e) => e.text)).toEqual(['first', 'third']);
    // Its own failure is read, and began before.
    rerender({ since: at(12) });
    expect(result.current?.entries.map((e) => e.text)).toEqual(['first', 'second', 'third']);
    expect(queryThread).toHaveBeenCalledTimes(1);
  });

  it('drops an answer to the nodes it asked for before, and reads nothing for the new ones until theirs comes', async () => {
    const real = createSimulatorSource();
    const answers = new Map<string, (t: JournalThread) => void>();
    const queryThread = vi.fn(
      (hosts: string[]) =>
        new Promise<JournalThread>((resolve) => answers.set(hosts.join(), resolve))
    );
    const source = { ...real, queryThread } as DataSource;
    const { result, rerender } = renderHook(({ since }) => useThread(since), {
      wrapper: withSource(source),
      initialProps: { since: C017 },
    });
    // c017's answer is late: the panel moved to c145 before it came.
    rerender({ since: whole('c145') });
    await act(async () => answers.get('c145')!(threadOf('c145', 'new')));
    await act(async () => answers.get('c017')!(threadOf('c017', 'late')));
    expect(result.current?.entries.map((e) => e.text)).toEqual(['new']);
    // Another item's panel: c145's thread is not shown for it while its own is read.
    rerender({ since: whole('c330') });
    expect(result.current).toBeNull();
    await act(async () => answers.get('c330')!(threadOf('c330', 'c330')));
    expect(result.current?.entries.map((e) => e.text)).toEqual(['c330']);
  });

  it('says why the store refused', async () => {
    const real = createSimulatorSource();
    const queryThread = vi.fn(() => Promise.reject(new Error('operators only')));
    const source = { ...real, queryThread } as DataSource;
    const { result } = renderHook(() => useThread(C017), {
      wrapper: withSource(source),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({ entries: [], more: false, error: 'operators only' });
  });
});
