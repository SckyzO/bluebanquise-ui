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
});
