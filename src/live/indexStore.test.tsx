// The live source with BBUI's own store: the board, the hosts' records and the writes, from the
// requests to the snapshot. What each piece does alone is in store.test.ts and records.test.ts.
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { LoginRefused } from '../app/session';
import { LIVE_DEFAULTS } from '../config';
import type { HostDetail, JournalQuery } from '../data/model';
import { outagesOf } from '../data/outages';
import { DataSourceProvider } from '../data/source';
import { useJournal } from '../pages/operations/useJournal';
import { useReportFirstSeen } from '../pages/operations/useReportFirstSeen';
import { useThread } from '../pages/operations/useThread';
import { Unconfirmed } from '../store/errors';
import { browserClock } from './clock';
import { READ_ONLY } from './store';
import {
  ALERTS,
  down,
  hang,
  HOSTS,
  json,
  liveSite,
  opened,
  SUMMARIES,
  type Answer,
} from './fixtures/site';
import {
  API,
  BOARD,
  FIRST_SEEN,
  JOURNAL,
  NOTES,
  recordOf,
  RECORDS,
  standInStore,
  THREAD,
  type StandInStore,
} from './fixtures/store';

const START = Date.parse('2026-12-23T10:00:00Z');
const SECOND = 1_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ALICE = { user: 'alice', role: 'operator' } as const;
const QUERY: JournalQuery = {
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since: 0,
  offset: 0,
  limit: 25,
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const play = (ms: number) => act(async () => void (await pass(ms)));

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Site = ReturnType<typeof opened>;
const siteOn = (store: StandInStore) => liveSite(LIVE_DEFAULTS, browserClock, store);

/** A site that jdoe has looked at for a second. */
async function openedBy(
  role: Role = 'operator',
  first: Record<string, Answer> = {},
  store = standInStore()
): Promise<Site> {
  const site = siteOn(store);
  site.become({ user: 'jdoe', role });
  const page = opened(first, site);
  await pass(SECOND);
  return page;
}
/** Around a hook that a page of this site calls. */
const pageOf =
  ({ source }: Site, role: Role) =>
  ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, null)}>
        {children}
      </RoleContext>
    </DataSourceProvider>
  );
const times = ({ asked }: Pick<Site, 'asked'>, path: string) =>
  asked.filter((one) => one === path).length;
/** What the source says of a host its list has. */
function detailOf({ source }: Site, name: string): HostDetail {
  const read = source.hostDetail(name);
  if (read?.status !== 'ready') throw new Error(`${name} is not ready`);
  return read;
}
const notesOf = (site: Site, name: string) => detailOf(site, name).store.notes.map((n) => n.text);
/** The host of each claim the snapshot has, and who holds it. */
const holders = ({ snapshot }: Site) =>
  [...snapshot().board.claimByHost].map(([host, { by }]) => [host, by]);

/** Holds the answers to a path, each made when its question came. `release` gives them all. */
function hold({ answers }: Site, path: string) {
  const held: (() => void)[] = [];
  answers[path] = (_query, signal, given) => {
    const answer = given!();
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error));
      held.push(() => resolve(answer));
    });
  };
  return {
    held,
    async release() {
      for (const give of held.splice(0)) give();
      await pass(0);
    },
  };
}

it('sends no action on the site, and has plans where the server runs them', () => {
  const can = {
    actions: false,
    silences: false,
    plans: false,
    routing: false,
    silenceLinks: false,
    testProbe: false,
  };
  expect(liveSite().source.can).toEqual(can);
  const planned = liveSite(undefined, undefined, undefined, undefined, true);
  expect(planned.source.can).toEqual({ ...can, plans: true });
});

it('runs no probe on the site, which its Supervision may be able to', async () => {
  const site = await openedBy();
  const asked = site.asked.length;
  await expect(
    site.source.testProbe({ host: 'c001', probe: 'check_bmc', args: '' })
  ).rejects.toThrow(READ_ONLY);
  expect(site.asked).toHaveLength(asked);
});

describe('the board', () => {
  it('is read every 10 s while the tab is shown, and stops with it', async () => {
    const site = await openedBy();
    await pass(29 * SECOND);
    expect(times(site, BOARD)).toBe(4);
    site.hide(true);
    await pass(10 * MINUTE);
    expect(times(site, BOARD)).toBe(4);
    site.hide(false);
    await pass(0);
    expect(times(site, BOARD)).toBe(5);
    site.leave();
    await pass(2 * SECOND);
    await pass(HOUR);
    expect(times(site, BOARD)).toBe(5);
  });

  it('is read once at once after a sleep', async () => {
    const site = await openedBy();
    site.asked.length = 0;
    vi.setSystemTime(Date.now() + 2 * HOUR);
    await pass(SECOND);
    expect(times(site, BOARD)).toBe(1);
  });

  it('is none before its first answer, which its read says', async () => {
    const site = await openedBy('operator', { [BOARD]: hang });
    expect(site.snapshot().board).toMatchObject({ revision: 0, claims: [] });
    expect(site.snapshot().reads.board).toEqual({ asOf: null, failure: null });
  });

  it('keeps its last answer when the store goes silent, which the banner names alone', async () => {
    const store = standInStore();
    store.as(ALICE).claim(['c017'], false);
    const site = await openedBy('operator', {}, store);
    expect(holders(site)).toEqual([['c017', 'alice']]);
    expect(site.snapshot().reads.board).toEqual({ asOf: START, failure: null });
    site.answers[BOARD] = down;
    await pass(25 * SECOND);
    expect(site.snapshot().reads.board).toMatchObject({ asOf: START, failure: { kind: 'down' } });
    expect(outagesOf(site.snapshot()).map(({ name }) => name)).toEqual(["BBUI's store"]);
    expect(holders(site)).toEqual([['c017', 'alice']]);
  });

  it('is asked for the midnight of the zone of the page', async () => {
    const site = await openedBy();
    site.source.setTimeZone('Asia/Tokyo');
    await pass(0);
    site.source.setTimeZone('UTC');
    await pass(0);
    const days = site
      .urls()
      .filter((url) => url.startsWith(BOARD))
      .map((url) => new URL(url, 'http://x').searchParams.get('today'));
    expect(days.slice(-2)).toEqual(['2026-12-22T15:00:00.000Z', '2026-12-23T00:00:00.000Z']);
  });

  it('is read again at once when the login block ends, with what was refused meanwhile', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy('operator', {}, store);
    site.session.block('Too many failed logins, try again in 25 seconds', 25);
    site.source.watchHosts(['c017'], 'page');
    await pass(12 * SECOND);
    expect(detailOf(site, 'c017').reads.store).toMatchObject({ asOf: null });
    expect(detailOf(site, 'c017').reads.store.failure).not.toBeNull();
    site.asked.length = 0;
    site.unblock();
    await pass(0);
    expect(times(site, BOARD)).toBe(1);
    expect(notesOf(site, 'c017')).toEqual(['Fan']);
    expect(times(site, recordOf('c017'))).toBe(1);
  });
});

describe('the record of a host', () => {
  it('follows its read, and has its claim from the board', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy('operator', {}, store);
    const unread = { asOf: null, failure: null };
    expect(detailOf(site, 'c017')).toMatchObject({
      store: { notes: [], claim: null, logbook: [] },
      reads: { store: unread },
    });
    const claimed = store.as(ALICE).claim(['c017'], false);
    expect(claimed).toEqual(['c017']);
    const { release } = hold(site, BOARD);
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    // The record has the claim too, which the board has not said yet.
    expect(notesOf(site, 'c017')).toEqual(['Fan']);
    expect(detailOf(site, 'c017').store.claim).toBeNull();
    expect(detailOf(site, 'c017').reads.store).toEqual({ asOf: START + SECOND, failure: null });
    await pass(9 * SECOND);
    await release();
    await pass(SECOND);
    expect(detailOf(site, 'c017').store.claim).toEqual({ by: 'alice', since: START + SECOND });
  });

  it('is read for its page by a viewer too, with no text', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy('viewer', {}, store);
    site.source.watchHosts(['c017'], 'page');
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(MINUTE);
    expect(detailOf(site, 'c017').store.notes).toMatchObject([{ by: 'alice', text: '' }]);
    expect(times(site, RECORDS)).toBe(0);
  });

  it('is not asked of a host that the list does not have', async () => {
    const site = await openedBy();
    site.source.watchHosts(['zz9'], 'page');
    site.source.watchHosts(['c017', 'zz8'], 'maintenance');
    await pass(5 * MINUTE);
    expect(times(site, recordOf('zz9'))).toBe(0);
    expect(times(site, RECORDS)).toBe(1);
  });

  it('is asked of a host that joins the list while its page is open', async () => {
    const site = await openedBy();
    site.source.watchHosts(['n001'], 'page');
    await pass(SECOND);
    site.answers[HOSTS] = () => json({ hosts: [{ host: 'n001', group: 'fn_compute' }] });
    await pass(10 * MINUTE + 10 * SECOND);
    expect(times(site, recordOf('n001'))).toBe(1);
  });

  it('is whole on its page alone: Now has the newest entry, which the page never takes for all', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c212'], 'Fan swapped');
    await pass(1);
    store.as(ALICE).addNote(['c212'], 'Fan back');
    const site = await openedBy('operator', {}, store);
    const leave = site.source.watchHosts(['c212'], 'maintenance');
    await pass(SECOND);
    expect(notesOf(site, 'c212')).toEqual(['Fan back']);
    const { release } = hold(site, recordOf('c212'));
    const before = site.snapshot();
    // As the page does when the reader comes from Now, in one commit.
    leave();
    site.source.watchHosts(['c212'], 'page');
    await pass(0);
    // The page was drawn before: only another snapshot has it look again.
    expect(site.snapshot()).not.toBe(before);
    expect(detailOf(site, 'c212')).toMatchObject({
      store: { notes: [] },
      reads: { store: { asOf: null, failure: null } },
    });
    await release();
    expect(notesOf(site, 'c212')).toEqual(['Fan back', 'Fan swapped']);
  });

  it('is the newest entry again for Now, a second after a page that never had its own', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c212'], 'Fan back');
    const site = await openedBy('operator', { [recordOf('c212')]: hang }, store);
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(SECOND);
    const leave = site.source.watchHosts(['c212'], 'page');
    await pass(2 * SECOND);
    expect(notesOf(site, 'c212')).toEqual([]);
    const before = site.snapshot();
    leave();
    await pass(SECOND);
    expect(site.snapshot()).not.toBe(before);
    expect(notesOf(site, 'c212')).toEqual(['Fan back']);
  });

  it('is read for a page though nobody listens to the snapshot', async () => {
    const site = liveSite();
    site.source.watchHosts(['c017'], 'page');
    await pass(11 * SECOND);
    expect(times(site, BOARD)).toBe(2);
    expect(times(site, recordOf('c017'))).toBe(1);
  });

  it.each([
    ['the tab is hidden', (site: Site) => site.hide(true)],
    [
      'the tab is hidden, even when a login block ends',
      (site: Site) => {
        site.hide(true);
        site.session.block('Too many failed logins, try again in 25 seconds', 25);
        site.unblock();
      },
    ],
  ])('that failed is not tried again once %s', async (_, happens) => {
    const site = await openedBy('operator', { [recordOf('c017')]: down });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    happens(site);
    const before = times(site, recordOf('c017'));
    await pass(5 * MINUTE);
    expect(before).toBe(1);
    expect(times(site, recordOf('c017'))).toBe(before);
  });

  it('is over with the login, and waits for nothing more', async () => {
    const site = await openedBy('operator', { [recordOf('c017')]: down });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.session.refuse();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops with the tab, and begins again with the board', async () => {
    const store = standInStore();
    const site = await openedBy('operator', {}, store);
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.hide(true);
    store.as(ALICE).addNote(['c017'], 'Fan');
    await pass(5 * MINUTE);
    expect(times(site, recordOf('c017'))).toBe(1);
    site.hide(false);
    await pass(SECOND);
    expect(notesOf(site, 'c017')).toEqual(['Fan']);
    expect(times(site, recordOf('c017'))).toBe(2);
  });
});

describe('a write', () => {
  it('is on the screens when it ends, though the last snapshot is of less than a second ago', async () => {
    const site = await openedBy();
    site.source.watchHosts(['c017'], 'page');
    await pass(9 * SECOND);
    const last = site.snapshot();
    const { revision } = last.board;
    expect(Date.now() - last.now).toBeLessThan(SECOND);
    const seen = vi.fn();
    void site.source.store.addNote(['c017'], 'Fan', 'jdoe').then(() => {
      seen(site.snapshot().board.revision, notesOf(site, 'c017'));
    });
    await pass(0);
    expect(seen).toHaveBeenCalledExactlyOnceWith(revision + 1, ['Fan']);
    expect(site.snapshots.at(-1)).toBe(site.snapshot());
  });

  it('is not undone by a board that was on its way when it left', async () => {
    const site = await openedBy();
    const { release } = hold(site, BOARD);
    await pass(9 * SECOND);
    const old = times(site, BOARD);
    delete site.answers[BOARD];
    const writing = site.source.store.claim(['c017'], 'jdoe', false);
    await pass(0);
    await expect(writing).resolves.toEqual(['c017']);
    expect(holders(site)).toEqual([['c017', 'jdoe']]);
    expect(times(site, BOARD)).toBe(old + 1);
    await release();
    await pass(3 * SECOND);
    expect(holders(site)).toEqual([['c017', 'jdoe']]);
  });

  it('does not wait for a journal that hangs, nor do the other sources', async () => {
    const site = await openedBy('operator', { [JOURNAL]: hang });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.source.queryJournal(QUERY).catch(() => {});
    await pass(0);
    const writing = vi.fn();
    void site.source.store.claim(['c017'], 'jdoe', false).then(writing);
    await pass(0);
    expect(writing).toHaveBeenCalledTimes(1);
    expect(holders(site)).toEqual([['c017', 'jdoe']]);
    // Nor does the record of the host, which the board has read again before the write asks for it.
    void site.source.store.addNote(['c017'], 'Fan', 'jdoe').then(writing);
    await pass(0);
    expect(writing).toHaveBeenCalledTimes(2);
    expect(notesOf(site, 'c017')).toEqual(['Fan']);
    site.asked.length = 0;
    await pass(30 * SECOND);
    expect(times(site, ALERTS)).toBe(3);
    // The next board waits behind the journal, which its time limit ends.
    await pass(10 * SECOND);
    expect(times(site, BOARD)).toBeGreaterThan(0);
  });

  it('has the board read again when it is not confirmed, and says so once the screens have it', async () => {
    const site = await openedBy();
    // Saved, and the answer is lost.
    site.answers[NOTES] = (_query, _signal, given) => {
      given!();
      return down(_query, _signal);
    };
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.asked.length = 0;
    const seen = vi.fn();
    site.source.store.addNote(['c017'], 'Fan', 'jdoe').catch((error: unknown) => {
      seen(error instanceof Unconfirmed, notesOf(site, 'c017'));
    });
    await pass(0);
    expect(seen).toHaveBeenCalledExactlyOnceWith(true, ['Fan']);
    expect(site.asked).toEqual([NOTES, BOARD, recordOf('c017')]);
  });

  it('in conflict has the board read again, once, and says so once the screens have it', async () => {
    const store = standInStore();
    store.as({ user: 'jdoe', role: 'operator' }).claim(['c017'], false);
    const site = await openedBy('operator', {}, store);
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    store.as(ALICE).claim(['c017'], true);
    expect(holders(site)).toEqual([['c017', 'jdoe']]);
    site.asked.length = 0;
    const seen = vi.fn();
    site.source.store.release(['c017'], 'jdoe').catch((error: Error) => {
      seen(error.message, holders(site));
    });
    await pass(0);
    expect(seen).toHaveBeenCalledExactlyOnceWith('c017 is assigned to alice, not to jdoe.', [
      ['c017', 'alice'],
    ]);
    const requests = () => site.asked.filter((path) => path.startsWith(API));
    const asked = [`${API}claims/release`, BOARD, recordOf('c017')];
    expect(requests()).toEqual(asked);
    // The next board is the regular one.
    await pass(9 * SECOND);
    expect(requests()).toEqual(asked);
  });

  it('makes no snapshot once the login is refused', async () => {
    const site = await openedBy();
    const { release } = hold(site, NOTES);
    site.source.store.addNote(['c017'], 'Fan', 'jdoe').catch(() => {});
    await pass(SECOND);
    site.session.refuse();
    const kept = site.snapshot();
    await release();
    await pass(10 * SECOND);
    expect(site.snapshot()).toBe(kept);
  });

  it('that ends just after a sleep leaves the hosts as they were until the packs answer', async () => {
    const site = await openedBy();
    const states = () => site.snapshot().hosts.map(({ packs, fed }) => ({ packs, fed }));
    const before = states();
    for (const url of [BOARD, ...Object.values(SUMMARIES)]) site.answers[url] = hang;
    // Half a second from the ticks, so that its wait for the board ends between two of them.
    await pass(500);
    const written = vi.fn();
    void site.source.store.addNote(['c017'], 'Fan', 'jdoe').then(written);
    await pass(4_800);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    await pass(200);
    expect(written).toHaveBeenCalled();
    expect(site.snapshot().now).toBeGreaterThan(START + HOUR);
    expect(states()).toEqual(before);
  });
});

describe('the journal and the threads', () => {
  const ask = ({ source }: Site, signal?: AbortSignal) => [
    source.queryJournal({ ...QUERY, signal }),
    source.queryThread(['c017'], 0, signal),
  ];

  it('are what the store answers an operator', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy('operator', {}, store);
    const answers = Promise.all(ask(site));
    await pass(0);
    const entries = [{ text: 'Fan', hosts: ['c017'], by: 'alice' }];
    expect(await answers).toMatchObject([{ total: 1, entries }, { entries }]);
  });

  it('are refused to a viewer with no request', async () => {
    const site = await openedBy('viewer');
    for (const asked of ask(site)) await expect(asked).rejects.toMatchObject({ kind: 'refused' });
    expect(times(site, JOURNAL) + times(site, THREAD)).toBe(0);
  });

  it.each([
    ['the login is refused', (site: Site) => site.session.refuse(), { name: 'LoginRefused' }],
    [
      'the login becomes a viewer',
      (site: Site) => site.become({ user: 'jdoe', role: 'viewer' }),
      { kind: 'refused' },
    ],
  ])('end when %s meanwhile', async (_, happens, error) => {
    const site = await openedBy('operator', { [JOURNAL]: hang });
    const { signal } = new AbortController();
    const ended = ask(site, signal).map((asked) => expect(asked).rejects.toMatchObject(error));
    await pass(0);
    happens(site);
    await Promise.all(ended);
  });

  it('ask nothing once the login is refused', async () => {
    const site = await openedBy();
    site.session.refuse();
    site.asked.length = 0;
    for (const asked of ask(site)) await expect(asked).rejects.toThrow(LoginRefused);
    expect(site.asked).toEqual([]);
  });

  it('end when their reader leaves: the one sent is cut, the one that waits is not sent', async () => {
    const site = await openedBy('operator', { [JOURNAL]: hang });
    const reader = new AbortController();
    const left = new Error('left');
    const ended = ask(site, reader.signal).map((asked) => expect(asked).rejects.toBe(left));
    await pass(0);
    reader.abort(left);
    await Promise.all(ended);
    await pass(SECOND);
    expect([times(site, JOURNAL), times(site, THREAD)]).toEqual([1, 0]);
    // The queue is free again, and one given up before it is asked sends nothing.
    await expect(site.source.queryThread(['c017'], 0)).resolves.toMatchObject({ entries: [] });
    for (const asked of ask(site, reader.signal)) await expect(asked).rejects.toBe(left);
    expect([times(site, JOURNAL), times(site, THREAD)]).toEqual([1, 1]);
  });

  it('answer the last key typed in the search without waiting for the ones before', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    store.as(ALICE).addNote(['c017'], 'Disk');
    // The first search is a slow one.
    const site = await openedBy('operator', { [JOURNAL]: hang }, store);
    const { result, rerender } = renderHook(({ text }) => useJournal({ ...QUERY, text }), {
      wrapper: pageOf(site, 'operator'),
      initialProps: { text: 'f' },
    });
    await play(0);
    delete site.answers[JOURNAL];
    for (const text of ['fa', 'fan']) rerender({ text });
    await play(0);
    expect(result.current).toMatchObject({
      page: { entries: [{ text: 'Fan' }] },
      loading: false,
      error: null,
    });
    // The first, and the last: the one between never left the queue.
    expect(times(site, JOURNAL)).toBe(2);
  });

  it('are on the page 30 s after a failure, though nobody writes anything', async () => {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy('operator', { [THREAD]: down, [JOURNAL]: down }, store);
    const { result } = renderHook(
      () => ({ thread: useThread(new Map([['c017', 0]])), journal: useJournal(QUERY) }),
      { wrapper: pageOf(site, 'operator') }
    );
    await play(0);
    expect(result.current.thread).toMatchObject({ entries: [], error: expect.any(String) });
    expect(result.current.journal).toMatchObject({ page: null, error: expect.any(String) });
    delete site.answers[THREAD];
    delete site.answers[JOURNAL];
    await play(30 * SECOND);
    const entries = [{ text: 'Fan' }];
    expect(result.current.thread).toMatchObject({ entries, error: null });
    expect(result.current.journal).toMatchObject({ page: { entries }, error: null });
    // The journal waited behind the thread, and failed with it: its own first request is the second.
    await play(5 * MINUTE);
    expect([times(site, THREAD), times(site, JOURNAL)]).toEqual([2, 1]);
  });
});

describe('a role that changes', () => {
  /** What the source has of the texts of the store, all in one. */
  const texts = (site: Site) => {
    const { lastUpdates, back } = site.snapshot().board;
    const said = [...lastUpdates.values(), ...back].map(({ text }) => text);
    return [...said, ...notesOf(site, 'c017')].filter(Boolean);
  };
  async function withNote(role: Role) {
    const store = standInStore();
    store.as(ALICE).addNote(['c017'], 'Fan');
    const site = await openedBy(role, {}, store);
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    return site;
  }

  it('from operator to viewer has no text left a second later, and reads what a viewer may', async () => {
    const site = await withNote('operator');
    expect(texts(site)).toEqual(['Fan', 'Fan']);
    const board = hold(site, BOARD);
    const record = hold(site, recordOf('c017'));
    site.asked.length = 0;
    site.become({ user: 'jdoe', role: 'viewer' });
    await pass(SECOND);
    expect(site.asked.filter((path) => path === BOARD)).toHaveLength(1);
    expect(texts(site)).toEqual([]);
    expect(site.snapshot().reads.board.asOf).toBeNull();
    await board.release();
    await record.release();
    await pass(2 * MINUTE);
    expect(site.snapshot().board.lastUpdates.get('c017')).toMatchObject({
      by: 'alice',
      text: null,
    });
    expect(detailOf(site, 'c017').store.notes).toMatchObject([{ by: 'alice', text: '' }]);
    expect(texts(site)).toEqual([]);
  });

  it('asks nothing in a hidden tab, and forgets what it had until the tab is back', async () => {
    const site = await withNote('operator');
    site.hide(true);
    site.asked.length = 0;
    site.become({ user: 'jdoe', role: 'viewer' });
    await pass(5 * SECOND);
    expect(times(site, BOARD)).toBe(0);
    expect(texts(site)).toEqual([]);
    site.hide(false);
    await pass(SECOND);
    expect(times(site, BOARD)).toBe(1);
    expect(texts(site)).toEqual([]);
  });

  it('from viewer to operator reads the texts, though the revision is the same', async () => {
    const site = await withNote('viewer');
    expect(texts(site)).toEqual([]);
    site.become({ user: 'jdoe', role: 'operator' });
    await pass(2 * SECOND);
    expect(texts(site)).toEqual(['Fan', 'Fan']);
  });
});

describe('the first-seen report', () => {
  /** What the Shell does on this site. */
  const report = (site: Site, role: Role) =>
    renderHook(() => useReportFirstSeen(), { wrapper: pageOf(site, role) });

  it('of two pages moves the revision once, and they do not answer each other', async () => {
    const store = standInStore();
    const sites = [await openedBy('operator', {}, store), await openedBy('operator', {}, store)];
    const before = store.revision();
    for (const site of sites) report(site, 'operator');
    await play(MINUTE);
    expect(store.revision()).toBe(before + 1);
    for (const site of sites) {
      expect(site.snapshot().board.firstSeen.size).toBeGreaterThan(0);
      // At first, then for the revision it moved.
      expect(times(site, FIRST_SEEN)).toBe(2);
      site.asked.length = 0;
    }
    await play(5 * MINUTE);
    for (const site of sites) expect(times(site, FIRST_SEEN)).toBe(0);
  });

  it('from a hidden tab keeps the times for days, and brings no ended key back', async () => {
    const store = standInStore();
    const site = await openedBy('operator', {}, store);
    report(site, 'operator');
    await play(MINUTE);
    const [ended, ...lasting] = [...site.snapshot().board.firstSeen];
    expect(lasting.length).toBeGreaterThan(0);
    site.hide(true);
    // Another page sees one of them end.
    store.as(ALICE).reportFirstSeen(Date.now(), [], [{ key: ended![0], at: Date.now() }], false);
    await play(26 * HOUR);
    const { first_seen } = await store.as(ALICE).board(START);
    expect(first_seen).toEqual(
      Object.fromEntries(lasting.map(([key, at]) => [key, new Date(at).toISOString()]))
    );
  }, 60_000);

  it('takes the keys that ended to the store', async () => {
    const site = await openedBy('operator');
    const { store } = site.source;
    const seen = () => site.snapshot().board.firstSeen.has('c017|k');
    await store.reportFirstSeen(Date.now() - MINUTE, ['c017|k']);
    await play(MINUTE);
    expect(seen()).toBe(true);
    await store.reportFirstSeen(Date.now(), [], [{ key: 'c017|k', at: Date.now() }]);
    await play(MINUTE);
    expect(seen()).toBe(false);
  });

  it('is never sent for a viewer', async () => {
    const site = await openedBy('viewer');
    report(site, 'viewer');
    await play(11 * MINUTE);
    await site.source.store.reportFirstSeen(Date.now(), ['c017|k']);
    expect(times(site, FIRST_SEEN)).toBe(0);
  });
});
