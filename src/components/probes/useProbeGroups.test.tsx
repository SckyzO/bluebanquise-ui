import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { ProbeGroup } from '../../data/model';
import { ReadError } from '../../data/readError';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { Director } from '../../sim/director';
import { useProbeGroups } from './useProbeGroups';

const group = (name: string): ProbeGroup => ({
  name,
  kind: 'custom',
  hosts: [],
  probes: [],
  driftCheck: null,
  onFail: null,
  sshUser: null,
});

/** A source whose answers come when the test says, in the order the test says. */
function heldAnswers() {
  const asked: { answer: (g: ProbeGroup[]) => void; refuse: (e: unknown) => void }[] = [];
  const queryProbeGroups = vi.fn(
    () => new Promise<ProbeGroup[]>((answer, refuse) => asked.push({ answer, refuse }))
  );
  return { asked, queryProbeGroups, source: { queryProbeGroups } as unknown as DataSource };
}

function heldSource() {
  const { source, ...held } = heldAnswers();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
  return { ...held, wrapper };
}

const names = (groups: ProbeGroup[] | null) => groups?.map((g) => g.name) ?? null;

describe('useProbeGroups', () => {
  it('asks once, and keeps the answer across renders and a time out of use', async () => {
    const { asked, queryProbeGroups, wrapper } = heldSource();
    const { result, rerender } = renderHook(({ on }) => useProbeGroups(on), {
      wrapper,
      initialProps: { on: true },
    });
    expect(result.current).toMatchObject({ groups: null, error: null });
    await act(async () => asked[0].answer([group('b'), group('a')]));
    expect(names(result.current.groups)).toEqual(['b', 'a']);
    rerender({ on: true });
    // Out of use it gives nothing; in use again, what it had.
    rerender({ on: false });
    expect(result.current.groups).toBeNull();
    rerender({ on: true });
    expect(names(result.current.groups)).toEqual(['b', 'a']);
    expect(queryProbeGroups).toHaveBeenCalledTimes(1);
  });

  it('asks nothing until enabled', () => {
    const { queryProbeGroups, wrapper } = heldSource();
    const { result, rerender } = renderHook(({ on }) => useProbeGroups(on), {
      wrapper,
      initialProps: { on: false },
    });
    expect(result.current).toMatchObject({ groups: null, error: null });
    expect(queryProbeGroups).not.toHaveBeenCalled();
    rerender({ on: true });
    expect(queryProbeGroups).toHaveBeenCalledTimes(1);
  });

  it('gives the error, which retry clears as it asks again', async () => {
    const { asked, queryProbeGroups, wrapper } = heldSource();
    const { result } = renderHook(() => useProbeGroups(true), { wrapper });
    await act(async () => asked[0].refuse(new Error('operators only')));
    expect(result.current).toMatchObject({
      groups: null,
      error: { message: 'operators only', kind: null },
    });
    act(() => result.current.retry());
    expect(result.current).toMatchObject({ groups: null, error: null });
    expect(queryProbeGroups).toHaveBeenCalledTimes(2);
    await act(async () => asked[1].answer([group('a')]));
    expect(names(result.current.groups)).toEqual(['a']);
  });

  it('says the groups could not be read when the refusal is not an Error', async () => {
    const { asked, wrapper } = heldSource();
    const { result } = renderHook(() => useProbeGroups(true), { wrapper });
    await act(async () => asked[0].refuse('boom'));
    expect(result.current.error).toEqual({
      message: 'Supervision gave no answer that BBUI can read.',
      kind: null,
    });
  });

  it('gives the kind of a read that failed', async () => {
    const { asked, wrapper } = heldSource();
    const { result } = renderHook(() => useProbeGroups(true), { wrapper });
    await act(async () => asked[0].refuse(new ReadError('absent', 'Not there.')));
    expect(result.current.error).toEqual({ message: 'Not there.', kind: 'absent' });
  });

  it('drops the answer to the request a retry replaced', async () => {
    const { asked, wrapper } = heldSource();
    const { result } = renderHook(() => useProbeGroups(true), { wrapper });
    act(() => result.current.retry());
    await act(async () => asked[1].answer([group('new')]));
    await act(async () => asked[0].answer([group('late')]));
    expect(names(result.current.groups)).toEqual(['new']);
  });

  it('drops an answer that comes while it is out of use, and asks again', async () => {
    const { asked, queryProbeGroups, wrapper } = heldSource();
    const { result, rerender } = renderHook(({ on }) => useProbeGroups(on), {
      wrapper,
      initialProps: { on: true },
    });
    rerender({ on: false });
    await act(async () => asked[0].answer([group('late')]));
    rerender({ on: true });
    expect(result.current.groups).toBeNull();
    expect(queryProbeGroups).toHaveBeenCalledTimes(2);
  });

  it('asks a new source, and forgets what the one before it answered', async () => {
    const before = heldAnswers();
    const after = heldAnswers();
    let source = before.source;
    const { result, rerender } = renderHook(() => useProbeGroups(true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <DataSourceProvider source={source}>{children}</DataSourceProvider>
      ),
    });
    await act(async () => before.asked[0].answer([group('old')]));
    source = after.source;
    rerender();
    expect(result.current.groups).toBeNull();
    expect(after.queryProbeGroups).toHaveBeenCalledTimes(1);
    await act(async () => after.asked[0].answer([group('new')]));
    expect(names(result.current.groups)).toEqual(['new']);
  });

  it('asks again for a new cluster of the demo, whose groups are others', async () => {
    const { asked, source } = heldAnswers();
    let run = 1;
    let changed = () => {};
    const director = {
      subscribe: (listener: () => void) => {
        changed = listener;
        return () => {};
      },
      runStart: () => run,
    } as unknown as Director;
    const { result } = renderHook(() => useProbeGroups(true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <DirectorProvider director={director}>
          <DataSourceProvider source={source}>{children}</DataSourceProvider>
        </DirectorProvider>
      ),
    });
    await act(async () => asked[0].answer([group('old')]));
    act(() => {
      run = 2;
      changed();
    });
    expect(result.current.groups).toBeNull();
    await act(async () => asked[1].answer([group('new')]));
    expect(names(result.current.groups)).toEqual(['new']);
  });
});
