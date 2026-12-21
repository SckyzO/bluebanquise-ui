import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { JournalPage, JournalQuery } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { useJournal } from './useJournal';

const Q: JournalQuery = {
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since: 0,
  offset: 0,
  limit: 25,
};
const pageOf = (total: number): JournalPage => ({ entries: [], total, authors: [] });

function withSource(source: DataSource) {
  return ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
}

describe('useJournal', () => {
  it("asks again when the board's revision moves", async () => {
    const real = createSimulatorSource();
    const queryJournal = vi.fn(real.queryJournal);
    const source = { ...real, queryJournal } as DataSource;
    const { result } = renderHook(() => useJournal(Q), { wrapper: withSource(source) });
    await waitFor(() => expect(result.current.page).not.toBeNull());
    expect(queryJournal).toHaveBeenCalledTimes(1);
    const before = result.current.page!.total;
    act(() => {
      source.store.addNote(['c017'], 'a note that moves the revision', 'jdoe');
    });
    await waitFor(() => expect(result.current.page!.total).toBe(before + 1));
    expect(queryJournal).toHaveBeenCalledTimes(2);
  });

  it('drops an answer to an older query', async () => {
    const real = createSimulatorSource();
    const answers = new Map<string, (p: JournalPage) => void>();
    const queryJournal = vi.fn(
      (q: JournalQuery) => new Promise<JournalPage>((resolve) => answers.set(q.text, resolve))
    );
    const source = { ...real, queryJournal } as DataSource;
    const { result, rerender } = renderHook(({ q }) => useJournal(q), {
      wrapper: withSource(source),
      initialProps: { q: { ...Q, text: 'old' } },
    });
    expect(result.current.loading).toBe(true);
    rerender({ q: { ...Q, text: 'new' } });
    await waitFor(() => expect(answers.has('new')).toBe(true));
    await act(async () => answers.get('new')!(pageOf(2)));
    expect(result.current.page?.total).toBe(2);
    await act(async () => answers.get('old')!(pageOf(99)));
    expect(result.current.page?.total).toBe(2);
    expect(result.current.loading).toBe(false);
  });

  it('gives the message of a refusal', async () => {
    const real = createSimulatorSource();
    const queryJournal = vi.fn(() => Promise.reject(new Error('operators only')));
    const source = { ...real, queryJournal } as DataSource;
    const { result } = renderHook(() => useJournal(Q), { wrapper: withSource(source) });
    await waitFor(() => expect(result.current.error).toBe('operators only'));
    expect(result.current.loading).toBe(false);
  });

  it('sends no request for no query and answers an empty page', () => {
    const real = createSimulatorSource();
    const queryJournal = vi.fn(real.queryJournal);
    const source = { ...real, queryJournal } as DataSource;
    const { result } = renderHook(() => useJournal(null), { wrapper: withSource(source) });
    expect(queryJournal).not.toHaveBeenCalled();
    expect(result.current).toEqual({
      page: { entries: [], total: 0, authors: [] },
      loading: false,
      error: null,
    });
  });

  it('keeps the rows undimmed on a refresh and loads on a filter change', async () => {
    const real = createSimulatorSource();
    const held: ((p: JournalPage) => void)[] = [];
    const queryJournal = vi.fn(() => new Promise<JournalPage>((resolve) => held.push(resolve)));
    const source = { ...real, queryJournal } as DataSource;
    const { result, rerender } = renderHook(({ q }) => useJournal(q), {
      wrapper: withSource(source),
      initialProps: { q: Q },
    });
    await act(async () => held[0](pageOf(1)));
    expect(result.current.loading).toBe(false);
    // The clock moves the window: asked again, rows stay.
    rerender({ q: { ...Q, since: 60_000 } });
    expect(queryJournal).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
    await act(async () => held[1](pageOf(1)));
    // The revision moves: same.
    act(() => {
      source.store.addNote(['c017'], 'moves the revision', 'jdoe');
    });
    await waitFor(() => expect(queryJournal).toHaveBeenCalledTimes(3));
    expect(result.current.loading).toBe(false);
    await act(async () => held[2](pageOf(1)));
    rerender({ q: { ...Q, since: 60_000, chip: 'notes' } });
    expect(result.current.loading).toBe(true);
  });

  it('loads when the chosen window changes, not when the clock slides it', async () => {
    const real = createSimulatorSource();
    const held: ((p: JournalPage) => void)[] = [];
    const queryJournal = vi.fn(() => new Promise<JournalPage>((resolve) => held.push(resolve)));
    const source = { ...real, queryJournal } as DataSource;
    const { result, rerender } = renderHook(({ q, chosen }) => useJournal(q, chosen), {
      wrapper: withSource(source),
      initialProps: { q: { ...Q, since: 1_000 }, chosen: '90d' as string | number },
    });
    await act(async () => held[0](pageOf(1)));
    expect(result.current.loading).toBe(false);
    // The clock slides the 90 days: a refresh.
    rerender({ q: { ...Q, since: 61_000 }, chosen: '90d' });
    expect(queryJournal).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
    await act(async () => held[1](pageOf(1)));
    // Another period: the old window's rows are not this one's.
    rerender({ q: { ...Q, since: 70_000 }, chosen: '7d' });
    expect(result.current.loading).toBe(true);
    await act(async () => held[2](pageOf(1)));
    expect(result.current.loading).toBe(false);
    // The visit leads: a window of its own, though `since` is the same time.
    rerender({ q: { ...Q, since: 70_000 }, chosen: 70_000 });
    expect(result.current.loading).toBe(true);
    await act(async () => held[3](pageOf(1)));
    // The visit goes: back to the period.
    rerender({ q: { ...Q, since: 70_000 }, chosen: '7d' });
    expect(result.current.loading).toBe(true);
  });

  it('still loads on a filter change when a window is chosen', async () => {
    const real = createSimulatorSource();
    const held: ((p: JournalPage) => void)[] = [];
    const queryJournal = vi.fn(() => new Promise<JournalPage>((resolve) => held.push(resolve)));
    const source = { ...real, queryJournal } as DataSource;
    const { result, rerender } = renderHook(({ q }) => useJournal(q, '7d'), {
      wrapper: withSource(source),
      initialProps: { q: Q },
    });
    await act(async () => held[0](pageOf(30)));
    rerender({ q: { ...Q, chip: 'notes' } });
    expect(result.current.loading).toBe(true);
    await act(async () => held[1](pageOf(30)));
    rerender({ q: { ...Q, chip: 'notes', text: 'nvme' } });
    expect(result.current.loading).toBe(true);
    await act(async () => held[2](pageOf(30)));
    rerender({ q: { ...Q, chip: 'notes', text: 'nvme', offset: 25 } });
    expect(result.current.loading).toBe(true);
  });
});
