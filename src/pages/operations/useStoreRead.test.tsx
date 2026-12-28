// What an issue's thread and the journal share: when they ask the store, and what stays on screen
// when it fails. What each one asks is in useThread.test.tsx and useJournal.test.tsx.
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../../app/session';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { JournalEntry, JournalQuery, Snapshot } from '../../data/model';
import { ReadError } from '../../data/readError';
import { DataSourceProvider, type Abandonable, type DataSource } from '../../data/source';
import { StoreError } from '../../store/errors';
import { useJournal } from './useJournal';
import { useThread } from './useThread';

const SECOND = 1_000;
const entry = (id: string): JournalEntry => ({
  id,
  kind: 'note',
  hosts: ['c017'],
  action: null,
  text: id,
  removed: null,
  part: null,
  serial: null,
  ticket: null,
  batches: null,
  by: 'jdoe',
  at: 5,
});
const silent = () => new ReadError('down', 'BBUI does not answer.');

/** What the screen has: the entries by their id, and why there is none. */
type Seen = { ids: string[] | null; error: string | null };
type Ask = (signal?: AbortSignal) => Promise<string[]>;
/** What a test does to the page: another question, or a write in the store. */
type Page = {
  seen(): Seen;
  question(question: number): Promise<void>;
  write(): Promise<void>;
  unmount(): void;
};

function useThreadSeen(question: number): Seen {
  const thread = useThread(new Map([['c017', question]]));
  return { ids: thread && thread.entries.map((e) => e.id), error: thread?.error ?? null };
}
function useJournalSeen(question: number): Seen {
  const { page, error } = useJournal({
    text: `question ${question}`,
    chip: null,
    hosts: [],
    by: null,
    plan: null,
    since: 0,
    offset: 0,
    limit: 25,
  });
  return { ids: page && page.entries.map((e) => e.id), error };
}

const HOOKS = [
  {
    name: 'a thread',
    useSeen: useThreadSeen,
    reads: (ask: Ask) => ({
      async queryThread(_hosts: string[], _since: number, signal?: AbortSignal) {
        return { entries: (await ask(signal)).map(entry), more: false };
      },
    }),
  },
  {
    name: 'the journal',
    useSeen: useJournalSeen,
    reads: (ask: Ask) => ({
      async queryJournal({ signal }: JournalQuery & Abandonable) {
        const entries = (await ask(signal)).map(entry);
        return { entries, total: entries.length, authors: [] };
      },
    }),
  },
];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe.each(HOOKS)('$name', ({ useSeen, reads }) => {
  /** The hook on a source that has a revision and what `ask` answers, its question being 1. */
  async function open(ask: Ask, { strict = false } = {}) {
    let snapshot = { board: { revision: 1 } } as Snapshot;
    const listeners = new Set<() => void>();
    const source = {
      can: CAN_NOTHING,
      getSnapshot: () => snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      ...reads(ask),
    } as unknown as DataSource;
    const role = roleValue({ user: 'jdoe', role: 'operator' }, CAN_NOTHING, null);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataSourceProvider source={source}>
        <RoleContext value={role}>{children}</RoleContext>
      </DataSourceProvider>
    );
    const { result, rerender, unmount } = renderHook(({ question }) => useSeen(question), {
      wrapper,
      // Not a <StrictMode> of the wrapper: React runs the effects twice from the root alone.
      reactStrictMode: strict,
      initialProps: { question: 1 },
    });
    await pass(0);
    return {
      seen: () => result.current,
      unmount,
      async question(question: number) {
        rerender({ question });
        await pass(0);
      },
      /** Someone writes in the store. */
      async write() {
        snapshot = { board: { revision: snapshot.board.revision + 1 } } as Snapshot;
        act(() => {
          for (const listener of listeners) listener();
        });
        await pass(0);
      },
    };
  }

  describe('that fails', () => {
    it('is asked again every 30 s until it answers, and no more after', async () => {
      const ask = vi.fn<Ask>().mockRejectedValue(silent());
      const { seen } = await open(ask);
      expect(seen()).toMatchObject({ error: 'BBUI does not answer.' });
      await pass(30 * SECOND - 1);
      expect(ask).toHaveBeenCalledTimes(1);
      await pass(1);
      expect(ask).toHaveBeenCalledTimes(2);
      expect(seen()).toMatchObject({ error: 'BBUI does not answer.' });
      ask.mockResolvedValue(['fan']);
      await pass(30 * SECOND);
      expect(seen()).toEqual({ ids: ['fan'], error: null });
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(3);
    });

    it('keeps the entries of the same question, says why, and shows the new ones once it answers', async () => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen, write } = await open(ask);
      ask.mockRejectedValue(silent());
      await write();
      expect(ask).toHaveBeenCalledTimes(2);
      expect(seen()).toEqual({ ids: ['fan'], error: 'BBUI does not answer.' });
      await pass(30 * SECOND);
      expect(ask).toHaveBeenCalledTimes(3);
      expect(seen()).toEqual({ ids: ['fan'], error: 'BBUI does not answer.' });
      ask.mockResolvedValue(['fan', 'disk']);
      await pass(30 * SECOND);
      expect(seen()).toEqual({ ids: ['fan', 'disk'], error: null });
    });

    it('says so when what it had was empty: something may be there now', async () => {
      const ask = vi.fn<Ask>().mockResolvedValue([]);
      const { seen, write } = await open(ask);
      expect(seen()).toEqual({ ids: [], error: null });
      ask.mockRejectedValue(silent());
      await write();
      expect(seen()).toMatchObject({ error: 'BBUI does not answer.' });
    });

    it('never keeps the entries of another question, nor asks the one before again', async () => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen, question } = await open(ask);
      ask.mockRejectedValue(silent());
      await question(2);
      expect(seen().ids ?? []).toEqual([]);
      expect(seen().error).toBe('BBUI does not answer.');
      ask.mockResolvedValue(['disk']);
      await question(3);
      expect(seen()).toEqual({ ids: ['disk'], error: null });
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(3);
    });

    it.each([
      ['a refusal', new ReadError('refused', 'Your account cannot read it.')],
      ['a refusal of the store in the page', new StoreError('forbidden', 'operator level needed')],
      ['a refused login', new LoginRefused('BBUI refused the login')],
    ])('with %s is not asked again, and shows no entry', async (_, refusal) => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen, write } = await open(ask);
      ask.mockRejectedValue(refusal);
      await write();
      expect(seen().ids ?? []).toEqual([]);
      expect(seen().error).toBe(refusal.message);
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(2);
    });

    it('with a request the store rejects is not asked again until it moves, and keeps its entries', async () => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen, write } = await open(ask);
      ask.mockRejectedValue(new ReadError('rejected', 'since is not a time'));
      await write();
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(2);
      expect(seen()).toEqual({ ids: ['fan'], error: 'since is not a time' });
      ask.mockResolvedValue(['disk']);
      await write();
      expect(seen()).toEqual({ ids: ['disk'], error: null });
    });

    it('leaves no timer when its page goes', async () => {
      const { unmount } = await open(() => Promise.reject(silent()));
      expect(vi.getTimerCount()).toBe(1);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('is asked once each time in StrictMode too, whose effects run twice', async () => {
      const ask = vi.fn<Ask>().mockRejectedValue(silent());
      await open(ask, { strict: true });
      expect(ask).toHaveBeenCalledTimes(2);
      await pass(30 * SECOND);
      expect(ask).toHaveBeenCalledTimes(3);
    });
  });

  it.each([
    ['another question takes its place', (page: Page) => page.question(2)],
    ['the store has something new', (page: Page) => page.write()],
    ['its page goes', (page: Page) => page.unmount()],
  ])('gives up its request when %s, which is no error', async (_, leave) => {
    const signals: AbortSignal[] = [];
    const ask: Ask = (signal) =>
      new Promise((_resolve, reject) => {
        signals.push(signal!);
        signal!.addEventListener('abort', () => reject(signal!.reason as Error));
      });
    const page = await open(ask);
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    await leave(page);
    expect(signals[0]!.aborted).toBe(true);
    // The one that took its place goes on.
    expect(signals.slice(1).every((signal) => !signal.aborted)).toBe(true);
    expect(page.seen().error).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('in a hidden tab', () => {
    let state: DocumentVisibilityState;
    beforeEach(() => {
      state = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    });
    const show = (next: DocumentVisibilityState) =>
      act(async () => {
        state = next;
        document.dispatchEvent(new Event('visibilitychange'));
      });

    it.each([
      ['the question', (page: Page) => page.question(2)],
      ['the revision', (page: Page) => page.write()],
    ])('asks nothing when %s moves, and once when it shows again', async (_, move) => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const page = await open(ask);
      await show('hidden');
      ask.mockResolvedValue(['disk']);
      await move(page);
      await move(page);
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(1);
      await show('visible');
      expect(ask).toHaveBeenCalledTimes(2);
      expect(page.seen()).toEqual({ ids: ['disk'], error: null });
    });

    it('asks nothing when it shows again with nothing moved', async () => {
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen } = await open(ask);
      await show('hidden');
      await show('visible');
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(seen()).toEqual({ ids: ['fan'], error: null });
    });

    it('does not try a failure again, but once when it shows, then every 30 s', async () => {
      const ask = vi.fn<Ask>().mockRejectedValue(silent());
      const { seen } = await open(ask);
      await show('hidden');
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      await show('visible');
      expect(ask).toHaveBeenCalledTimes(2);
      ask.mockResolvedValue(['fan']);
      await pass(30 * SECOND);
      expect(ask).toHaveBeenCalledTimes(3);
      expect(seen()).toEqual({ ids: ['fan'], error: null });
    });

    it('does not ask again, when it shows, what was refused', async () => {
      const ask = vi.fn<Ask>().mockRejectedValue(new ReadError('refused', 'No.'));
      await open(ask);
      await show('hidden');
      await show('visible');
      expect(ask).toHaveBeenCalledTimes(1);
    });

    it('drops the answer to come, and asks for it again when it shows', async () => {
      const held: ((ids: string[]) => void)[] = [];
      const ask = vi.fn<Ask>(() => new Promise((resolve) => held.push(resolve)));
      const { seen } = await open(ask);
      await show('hidden');
      await show('visible');
      expect(ask).toHaveBeenCalledTimes(2);
      await act(async () => held[1]!(['new']));
      await act(async () => held[0]!(['late']));
      expect(seen()).toEqual({ ids: ['new'], error: null });
    });

    it('asks once it shows when it opened there', async () => {
      state = 'hidden';
      const ask = vi.fn<Ask>().mockResolvedValue(['fan']);
      const { seen } = await open(ask);
      expect(ask).not.toHaveBeenCalled();
      await show('visible');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(seen()).toEqual({ ids: ['fan'], error: null });
    });

    it('leaves nothing behind when its page goes', async () => {
      const ask = vi.fn<Ask>().mockRejectedValue(silent());
      const { unmount } = await open(ask);
      await show('hidden');
      unmount();
      await show('visible');
      await pass(300 * SECOND);
      expect(ask).toHaveBeenCalledTimes(1);
    });
  });
});
