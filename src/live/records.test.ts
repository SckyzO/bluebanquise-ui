import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRefused } from '../app/session';
import { ReadError } from '../data/readError';
import type { BbuiHostRecord, BbuiRecords } from '../data/wire';
import { browserClock } from './clock';
import type { Http } from './http';
import { RETRY_MS } from './poller';
import { createRecords } from './records';
import { createLiveStore, REREAD_MS } from './store';
import { createWrites } from './writes';

const START = Date.parse('2026-12-24T10:00:00Z');
const MINUTE = 60_000;
const NOTE_AT = '2026-12-24T09:00:00Z';
const REPAIR_AT = '2026-12-24T08:00:00Z';
const UNREAD = { notes: [], logbook: [], read: { asOf: null, failure: null } };
const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};
const down = () => new ReadError('down', 'BBUI does not answer.');

/** The whole record of a host: a note and a repair. A viewer has their authors and times alone. */
const recordOf = (host: string, text: string | null = 'Fan'): BbuiHostRecord => ({
  host,
  notes: [
    { id: `n-${host}`, hosts: host, text, redacted: null, author: 'jdoe', created_at: NOTE_AT },
  ],
  claim: { user: 'asmith', since: NOTE_AT },
  logbook: [
    {
      id: `l-${host}`,
      text,
      part: text && 'fan',
      serial: text && 'S1',
      ticket: null,
      redacted: null,
      author: 'asmith',
      created_at: REPAIR_AT,
    },
  ],
});
/** The newest note of each of these. */
const newestOf = (hosts: string[], text = 'Fan'): BbuiRecords => ({
  records: hosts.map((host) => ({
    id: `n-${host}`,
    kind: 'note',
    hosts: host,
    text,
    redacted: null,
    author: 'jdoe',
    created_at: NOTE_AT,
  })),
});
const namesOf = (count: number) =>
  Array.from({ length: count }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);

type Question<T> = {
  /** The host, or the hosts of the list. */
  of: string;
  soon: boolean;
  signal: AbortSignal;
  answer(body: T): Promise<void>;
  fail(error: Error): Promise<void>;
};

/** Records over a store that answers when the test says so. */
function setup({ operates = true } = {}) {
  const role = { operates, gone: [] as string[] };
  function asked<T>(to: Question<T>[], of: string, signal: AbortSignal, soon = false) {
    return new Promise<T>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error));
      to.push({
        of,
        soon,
        signal,
        answer: (body) => (resolve(body), pass(0)),
        fail: (error) => (reject(error), pass(0)),
      });
    });
  }
  const pages: Question<BbuiHostRecord>[] = [];
  const lists: Question<BbuiRecords>[] = [];
  const changed = vi.fn();
  const records = createRecords({
    store: {
      host: (name, signal, soon) => asked(pages, name, signal, soon),
      records: (hosts, signal, soon) => asked(lists, hosts.join(' '), signal, soon),
    },
    clock: browserClock,
    now: () => Date.now(),
    mayOperate: () => role.operates,
    hasHost: (host) => !role.gone.includes(host),
    changed,
  });
  /** `boardRead`, and whether it has resolved. */
  async function boardRead(revision: number, soon?: boolean) {
    const ended = vi.fn();
    void records.boardRead(revision, soon).then(ended);
    await pass(0);
    return ended;
  }
  return { records, role, pages, lists, changed, boardRead };
}

/** The same, once the board has answered. */
async function running(options?: { operates?: boolean }) {
  const all = setup(options);
  await all.boardRead(1);
  return all;
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a host watched for its page', () => {
  it('is read once, and again when the revision moves', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    await pass(0);
    expect(pages.map(({ of, soon }) => [of, soon])).toEqual([['c001', false]]);
    await pages[0]!.answer(recordOf('c001'));
    await boardRead(1);
    await pass(10 * MINUTE);
    expect(pages).toHaveLength(1);
    await boardRead(2);
    expect(pages).toHaveLength(2);
    expect(lists).toEqual([]);
  });

  it('waits for the first board, whose revision dates what is read', async () => {
    const { records, pages, boardRead } = setup();
    records.watch(['c001'], 'page');
    await pass(MINUTE);
    expect(pages).toEqual([]);
    await boardRead(1);
    expect(pages).toHaveLength(1);
  });

  it('has its notes and its logbook, and no claim: the board gives it', async () => {
    const { records, pages, changed } = await running();
    records.watch(['c001'], 'page');
    await pass(1_000);
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
    expect(changed).not.toHaveBeenCalled();
    await pages[0]!.answer(recordOf('c001'));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(records.detail('c001', 'page')).toEqual({
      notes: [
        {
          id: 'n-c001',
          hosts: ['c001'],
          text: 'Fan',
          removed: null,
          by: 'jdoe',
          at: Date.parse(NOTE_AT),
        },
      ],
      logbook: [
        {
          id: 'l-c001',
          text: 'Fan',
          part: 'fan',
          serial: 'S1',
          ticket: null,
          removed: null,
          by: 'asmith',
          at: Date.parse(REPAIR_AT),
        },
      ],
      read: { asOf: START + 1_000, failure: null },
    });
  });

  it('keeps what it had while it is read again', async () => {
    const { records, pages, boardRead } = await running();
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    const before = records.detail('c001', 'page');
    await boardRead(2);
    expect(records.detail('c001', 'page')).toBe(before);
    await pages[1]!.answer(recordOf('c001', 'Disk'));
    expect(records.detail('c001', 'page').notes).toMatchObject([{ text: 'Disk' }]);
  });

  it('has its whole record or none, however long Now has had its newest entry', async () => {
    const { records, pages, lists } = await running();
    const leaveNow = records.watch(['c001'], 'maintenance');
    await pass(0);
    await lists[0]!.answer(newestOf(['c001']));
    expect(records.detail('c001', 'maintenance').notes).toHaveLength(1);
    leaveNow();
    records.watch(['c001'], 'page');
    await pass(MINUTE);
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
    expect(records.detail('c001', 'maintenance').notes).toHaveLength(1);
    await pages[0]!.answer(recordOf('c001'));
    expect(records.detail('c001', 'page').logbook).toHaveLength(1);
    // Now reads it too.
    expect(records.detail('c001', 'maintenance')).toMatchObject({
      logbook: [{ id: 'l-c001' }],
      read: { asOf: START + MINUTE },
    });
  });

  it('is read for a viewer, with no text', async () => {
    const { records, pages } = await running({ operates: false });
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001', null));
    expect(records.detail('c001', 'page')).toMatchObject({
      notes: [{ text: '', by: 'jdoe' }],
      logbook: [{ text: '' }],
      read: { asOf: START },
    });
  });

  it('is given up when the page goes, and is still there when it comes back', async () => {
    const { records, pages } = await running();
    const leave = records.watch(['c001'], 'page');
    await pass(0);
    leave();
    await pass(0);
    expect(pages[0]!.signal.aborted).toBe(true);
    const leaveAgain = records.watch(['c001'], 'page');
    await pass(0);
    expect(pages).toHaveLength(2);
    await pages[1]!.answer(recordOf('c001'));
    leaveAgain();
    await pass(MINUTE);
    records.watch(['c001'], 'page');
    await pass(0);
    expect(pages).toHaveLength(2);
    expect(records.detail('c001', 'page').notes).toHaveLength(1);
  });

  it('is not read while the site does not have it, alone nor in the list', async () => {
    const { records, role, pages, lists, boardRead } = await running();
    role.gone = ['c001'];
    records.watch(['c001'], 'page');
    records.watch(['c001', 'c002'], 'maintenance');
    await pass(0);
    expect(pages).toEqual([]);
    expect(lists.map(({ of }) => of)).toEqual(['c002']);
    role.gone = [];
    await boardRead(2);
    expect(pages.map(({ of }) => of)).toEqual(['c001']);
    expect(lists.at(-1)!.of).toBe('c001 c002');
  });

  it('is forgotten 5 minutes after the page has gone', async () => {
    const { records, pages } = await running();
    const leave = records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    leave();
    await pass(5 * MINUTE);
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
    records.watch(['c001'], 'page');
    await pass(0);
    expect(pages).toHaveLength(2);
  });

  it('is forgotten as well while Now still has the host, with its failure', async () => {
    const { records, pages, lists, boardRead } = await running();
    const leaves = [records.watch(['c001'], 'page'), records.watch(['c002'], 'page')];
    records.watch(['c001', 'c002'], 'maintenance');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    await pages[1]!.fail(down());
    await lists[0]!.answer(newestOf(['c001', 'c002']));
    await boardRead(2);
    await lists[1]!.answer(newestOf(['c001', 'c002']));
    for (const leave of leaves) leave();
    await pass(5 * MINUTE - 1);
    expect(records.detail('c001', 'page').notes).toHaveLength(1);
    await pass(1);
    const all = () => ['c001', 'c002'].map((host) => records.detail(host, 'page'));
    expect(all()).toEqual([UNREAD, UNREAD]);
    records.watch(['c001', 'c002'], 'page');
    await pass(0);
    expect(all()).toEqual([UNREAD, UNREAD]);
    expect(pages.slice(-2).map(({ of }) => of)).toEqual(['c001', 'c002']);
    expect(records.detail('c001', 'maintenance').notes).toHaveLength(1);
  });

  it('goes on when a page lets go of it and takes it again at once', async () => {
    const { records, pages } = await running();
    const leave = records.watch(['c001'], 'page');
    await pass(0);
    leave();
    records.watch(['c001'], 'page');
    await pass(0);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.signal.aborted).toBe(false);
  });
});

describe('the hosts in maintenance', () => {
  it('make one read, and none while the set and the revision stay', async () => {
    const { records, pages, lists, boardRead } = await running();
    const names = namesOf(100);
    const leave = records.watch(names, 'maintenance');
    await pass(0);
    expect(lists.map(({ of }) => of)).toEqual([names.join(' ')]);
    await lists[0]!.answer(newestOf(names));
    await boardRead(1);
    records.watch([...names].reverse(), 'maintenance');
    leave();
    await pass(10 * MINUTE);
    expect(lists).toHaveLength(1);
    await boardRead(2);
    expect(lists).toHaveLength(2);
    expect(pages).toEqual([]);
  });

  it('are the first hundred by name: the others are not read', async () => {
    const { records, lists } = await running();
    const names = namesOf(101);
    records.watch([...names].reverse(), 'maintenance');
    await pass(0);
    expect(lists.map(({ of }) => of)).toEqual([names.slice(0, 100).join(' ')]);
    await lists[0]!.answer(newestOf(names.slice(0, 100)));
    expect(records.detail('n100', 'maintenance').read.asOf).toBe(START);
    expect(records.detail('n101', 'maintenance')).toEqual(UNREAD);
  });

  it('have nothing, and were read, when the answer does not name them', async () => {
    const { records, lists } = await running();
    records.watch(['c001', 'c002', 'c003'], 'maintenance');
    await pass(0);
    await lists[0]!.answer({
      records: [
        { ...newestOf(['c001']).records[0]!, hosts: 'c[001-002]' },
        { ...newestOf(['c004']).records[0]! },
      ],
    });
    expect(records.detail('c002', 'maintenance').notes).toMatchObject([{ id: 'n-c001' }]);
    expect(records.detail('c003', 'maintenance')).toEqual({
      notes: [],
      logbook: [],
      read: { asOf: START, failure: null },
    });
    expect(records.detail('c004', 'maintenance')).toEqual(UNREAD);
  });

  it('have a repair in their logbook', async () => {
    const { records, lists } = await running();
    records.watch(['c001'], 'maintenance');
    await pass(0);
    const [record] = newestOf(['c001']).records;
    await lists[0]!.answer({ records: [{ ...record!, id: 'l-1', kind: 'logbook' }] });
    expect(records.detail('c001', 'maintenance')).toMatchObject({
      notes: [],
      logbook: [{ id: 'l-1', text: 'Fan', by: 'jdoe', part: null, serial: null, ticket: null }],
    });
  });

  it.each(['note', 'logbook'] as const)(
    'have a %s whose text was removed: something was written all the same',
    async (kind) => {
      const { records, lists } = await running();
      records.watch(['c001'], 'maintenance');
      await pass(0);
      const [record] = newestOf(['c001']).records;
      const redacted = { by: 'alice', at: REPAIR_AT, reason: 'it held a password' };
      await lists[0]!.answer({ records: [{ ...record!, kind, text: null, redacted }] });
      const { notes, logbook } = records.detail('c001', 'maintenance');
      expect([...notes, ...logbook]).toMatchObject([
        {
          text: '',
          by: 'jdoe',
          removed: { by: 'alice', at: Date.parse(REPAIR_AT), reason: 'it held a password' },
        },
      ]);
    }
  );

  it('are all read again for one more, which is unread until then', async () => {
    const { records, lists } = await running();
    const leave = records.watch(['c001', 'c002'], 'maintenance');
    await pass(0);
    await lists[0]!.answer(newestOf(['c001', 'c002']));
    const before = records.detail('c001', 'maintenance');
    leave();
    const leaveThree = records.watch(['c001', 'c002', 'c003'], 'maintenance');
    await pass(0);
    expect(lists.map(({ of }) => of)).toEqual(['c001 c002', 'c001 c002 c003']);
    expect(records.detail('c001', 'maintenance')).toBe(before);
    expect(records.detail('c003', 'maintenance')).toEqual(UNREAD);
    await lists[1]!.answer(newestOf(['c001', 'c002', 'c003']));
    expect(records.detail('c003', 'maintenance').notes).toHaveLength(1);
    // One less asks nothing.
    leaveThree();
    records.watch(['c002', 'c003'], 'maintenance');
    await pass(0);
    expect(lists).toHaveLength(2);
  });

  it('are asked anew when one more comes while they are read, or wait after a failure', async () => {
    const { records, lists } = await running();
    records.watch(['c001'], 'maintenance');
    await pass(0);
    records.watch(['c002'], 'maintenance');
    await pass(0);
    expect(lists.map(({ of, signal }) => [of, signal.aborted])).toEqual([
      ['c001', true],
      ['c001 c002', false],
    ]);
    await lists[1]!.fail(down());
    records.watch(['c003'], 'maintenance');
    await pass(0);
    expect(lists.map(({ of }) => of)).toEqual(['c001', 'c001 c002', 'c001 c002 c003']);
  });

  it('are not read for a viewer', async () => {
    const { records, lists } = await running({ operates: false });
    records.watch(['c001'], 'maintenance');
    await pass(MINUTE);
    expect(lists).toEqual([]);
    expect(records.detail('c001', 'maintenance')).toEqual(UNREAD);
  });

  it('are given up when Now goes', async () => {
    const { records, lists } = await running();
    const leave = records.watch(['c001'], 'maintenance');
    await pass(0);
    leave();
    await pass(MINUTE);
    expect(lists).toHaveLength(1);
    expect(lists[0]!.signal.aborted).toBe(true);
  });
});

it('reads no record of a host in error', async () => {
  const { records, pages, lists } = await running();
  records.watch(['c001'], 'error');
  await pass(MINUTE);
  expect([...pages, ...lists]).toEqual([]);
});

it('gives the same object until something of the host changes', async () => {
  const { records, pages, lists, boardRead } = await running();
  records.watch(['c001', 'c002'], 'page');
  records.watch(['c001', 'c002'], 'maintenance');
  await pass(0);
  const all = () =>
    ['c001', 'c002'].flatMap((host) => [
      records.detail(host, 'page'),
      records.detail(host, 'maintenance'),
    ]);
  const isSame = (before: unknown[]) => all().map((one, i) => one === before[i]);
  let before = all();
  expect(isSame(before)).toEqual([true, true, true, true]);
  await pages[0]!.answer(recordOf('c001'));
  expect(isSame(before)).toEqual([false, false, true, true]);
  before = all();
  await pass(MINUTE);
  expect(isSame(before)).toEqual([true, true, true, true]);
  await lists[0]!.answer(newestOf(['c001', 'c002']));
  expect(isSame(before)).toEqual([true, false, true, false]);
  before = all();
  await boardRead(2);
  await pages[2]!.fail(down());
  expect(isSame(before)).toEqual([false, true, true, true]);
});

describe('boardRead', () => {
  it('resolves once the records it asked for have ended, answered or not', async () => {
    const { records, pages, lists, boardRead } = setup();
    records.watch(['c001'], 'page');
    records.watch(['c002'], 'maintenance');
    const ended = await boardRead(1);
    await pages[0]!.answer(recordOf('c001'));
    expect(ended).not.toHaveBeenCalled();
    await lists[0]!.fail(down());
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('resolves at once with nothing to read', async () => {
    const { records, pages, boardRead } = await running();
    expect(await boardRead(2)).toHaveBeenCalledTimes(1);
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    expect(await boardRead(2)).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a host that a page asks for later', async () => {
    const { records, pages, boardRead } = setup();
    records.watch(['c001'], 'page');
    const ended = await boardRead(1, true);
    records.watch(['c002'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    expect(pages).toHaveLength(2);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('drops a read in flight when the revision moves, and waits for the next', async () => {
    const { records, pages, boardRead } = setup();
    records.watch(['c001'], 'page');
    const first = await boardRead(1);
    const second = await boardRead(2);
    expect(pages.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    await pages[0]!.answer(recordOf('c001', 'Old'));
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
    expect([first, second].flatMap(({ mock }) => mock.calls)).toEqual([]);
    await pages[1]!.answer(recordOf('c001'));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('after a write goes around the queue, and takes a read that may wait in it', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c002'], 'maintenance');
    await pass(0);
    await boardRead(1, true);
    const asked = [...pages, ...lists].map(({ of, soon, signal }) => [of, soon, signal.aborted]);
    expect(asked).toEqual([
      ['c001', false, true],
      ['c001', true, false],
      ['c002', false, true],
      ['c002', true, false],
    ]);
  });

  it('for two writes at once sends the requests of one', async () => {
    const { records, pages, boardRead } = await running();
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    const first = await boardRead(2, true);
    const second = await boardRead(2, true);
    const regular = await boardRead(2);
    expect(pages.map(({ soon }) => soon)).toEqual([false, true]);
    await pages[1]!.answer(recordOf('c001'));
    for (const ended of [first, second, regular]) expect(ended).toHaveBeenCalledTimes(1);
  });

  it('keeps a write out of the queue when another board or another host comes', async () => {
    const { records, pages, lists, boardRead } = setup();
    records.watch(['c001'], 'page');
    records.watch(['c001'], 'maintenance');
    const ended = await boardRead(1, true);
    await boardRead(2);
    records.watch(['c002'], 'maintenance');
    await pass(0);
    expect(pages.map(({ soon }) => soon)).toEqual([true, true]);
    expect(lists.map(({ soon }) => soon)).toEqual([true, true, true]);
    await pages[1]!.answer(recordOf('c001'));
    await lists[2]!.answer(newestOf(['c001', 'c002']));
    expect(ended).toHaveBeenCalledTimes(1);
    await boardRead(3);
    expect([pages.at(-1)!.soon, lists.at(-1)!.soon]).toEqual([false, false]);
  });

  it('is not held by a list whose hosts were read by their pages', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c001'], 'maintenance');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    expect(await boardRead(1, true)).toHaveBeenCalledTimes(1);
    expect(lists.map(({ signal }) => signal.aborted)).toEqual([true]);
  });

  it('is not held by a host that its page has left', async () => {
    const { records, boardRead } = setup();
    const leave = records.watch(['c001'], 'page');
    const ended = await boardRead(1);
    leave();
    await pass(0);
    expect(ended).toHaveBeenCalledTimes(1);
  });
});

describe('a failure', () => {
  it('is told, and tried again after 30 s, not at each board', async () => {
    const { records, pages, changed, boardRead } = await running();
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.fail(down());
    expect(changed).toHaveBeenCalledTimes(1);
    expect(records.detail('c001', 'page')).toMatchObject({
      notes: [],
      read: { asOf: null, failure: { kind: 'down', count: 1, since: START } },
    });
    expect(await boardRead(1)).toHaveBeenCalledTimes(1);
    await pass(RETRY_MS - 1);
    expect(pages).toHaveLength(1);
    await pass(1);
    expect(pages.map(({ soon }) => soon)).toEqual([false, false]);
    await pages[1]!.fail(down());
    expect(records.detail('c001', 'page').read.failure).toMatchObject({ count: 2, since: START });
    await pass(RETRY_MS);
    await pages[2]!.answer(recordOf('c001'));
    expect(records.detail('c001', 'page').read).toEqual({
      asOf: START + 2 * RETRY_MS,
      failure: null,
    });
    await pass(10 * RETRY_MS);
    expect(pages).toHaveLength(3);
  });

  it('is not waited out when the revision moves', async () => {
    const { records, pages, boardRead } = await running();
    records.watch(['c001'], 'page');
    await pass(0);
    await pages[0]!.fail(down());
    await boardRead(2);
    await pass(RETRY_MS);
    expect(pages.map(({ signal }) => signal.aborted)).toEqual([false, false]);
    await pages[1]!.answer(recordOf('c001'));
    await pass(RETRY_MS);
    expect(pages).toHaveLength(2);
  });

  it('of the list is none of a host whose page has just been read', async () => {
    const { records, pages, lists } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c001', 'c002'], 'maintenance');
    await pass(0);
    await lists[0]!.fail(down());
    expect(records.detail('c001', 'maintenance').read.failure).not.toBeNull();
    await pages[0]!.answer(recordOf('c001'));
    expect(records.detail('c001', 'maintenance').read).toEqual({ asOf: START, failure: null });
    expect(records.detail('c002', 'maintenance').read.failure).not.toBeNull();
  });

  it('of the list is one of each host asked, which keeps what it had', async () => {
    const { records, lists, boardRead } = await running();
    const names = namesOf(101);
    const leave = records.watch(['n001', 'n101'], 'maintenance');
    await pass(0);
    await lists[0]!.answer(newestOf(['n001', 'n101']));
    leave();
    records.watch(names, 'maintenance');
    await boardRead(2);
    await lists.at(-1)!.fail(down());
    const failure = { kind: 'down', count: 1 };
    expect(records.detail('n001', 'maintenance')).toMatchObject({
      notes: [{ id: 'n-n001' }],
      read: { asOf: START, failure },
    });
    expect(records.detail('n002', 'maintenance').read).toMatchObject({ asOf: null, failure });
    // Not asked.
    expect(records.detail('n101', 'maintenance').read.failure).toBeNull();
    await pass(RETRY_MS);
    await lists.at(-1)!.answer(newestOf(['n001']));
    expect(records.detail('n001', 'maintenance').read.failure).toBeNull();
  });

  it('of the list goes with its hosts, the reads stopped or not', async () => {
    const { records, lists, boardRead } = await running();
    for (const isStopped of [false, true]) {
      const leave = records.watch(['c001'], 'maintenance');
      await pass(0);
      await lists.at(-1)!.fail(down());
      if (isStopped) records.stop();
      leave();
      await pass(MINUTE);
      const leaveOther = records.watch(['c002'], 'maintenance');
      await boardRead(1);
      expect(records.detail('c002', 'maintenance')).toEqual(UNREAD);
      leaveOther();
      await pass(0);
    }
  });

  it('of the list goes once its hosts were read by their pages', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c001'], 'maintenance');
    await pass(0);
    await lists[0]!.fail(down());
    await pages[0]!.answer(recordOf('c001'));
    await boardRead(1);
    await pass(MINUTE);
    expect(lists).toHaveLength(1);
    records.watch(['c002'], 'maintenance');
    await pass(0);
    expect(records.detail('c002', 'maintenance')).toEqual(UNREAD);
  });

  it('of the list dates from its last answer, though the boards since asked nothing', async () => {
    const { records, lists, boardRead } = await running();
    records.watch(['c001'], 'maintenance');
    await pass(0);
    await lists[0]!.answer(newestOf(['c001']));
    await pass(10_000);
    await boardRead(1);
    await pass(10_000);
    await boardRead(2);
    await lists[1]!.fail(down());
    expect(records.detail('c001', 'maintenance').read.failure).toMatchObject({ since: START });
  });

  it('is tried again at once for a write, around the queue', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c002'], 'maintenance');
    await pass(0);
    await pages[0]!.fail(down());
    await lists[0]!.fail(down());
    const ended = await boardRead(1, true);
    expect([pages, lists].map((to) => to.map(({ soon }) => soon))).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(ended).not.toHaveBeenCalled();
    await pages[1]!.answer(recordOf('c001'));
    await lists[1]!.answer(newestOf(['c002']));
    expect(ended).toHaveBeenCalledTimes(1);
    await pass(RETRY_MS);
    expect([pages, lists].map(({ length }) => length)).toEqual([2, 2]);
  });

  it('that is a refused login ends the reads', async () => {
    const { records, pages, changed, boardRead } = setup();
    records.watch(['c001'], 'page');
    const ended = await boardRead(1);
    await pages[0]!.fail(new LoginRefused('no'));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(await boardRead(2)).toHaveBeenCalledTimes(1);
    await pass(10 * RETRY_MS);
    expect(pages).toHaveLength(1);
    expect(changed).not.toHaveBeenCalled();
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
  });
});

describe('stop', () => {
  it('ends the reads in flight and the tries, which are no failure, until the next board', async () => {
    const { records, pages, lists, changed, boardRead } = setup();
    records.watch(['c001', 'c002'], 'page');
    records.watch(['c001'], 'maintenance');
    const ended = await boardRead(1);
    await pages[0]!.answer(recordOf('c001'));
    await lists[0]!.fail(down());
    changed.mockClear();
    records.stop();
    await pass(10 * RETRY_MS);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(pages[1]!.signal.aborted).toBe(true);
    expect([pages, lists].map(({ length }) => length)).toEqual([2, 1]);
    expect(changed).not.toHaveBeenCalled();
    expect(records.detail('c001', 'page').notes).toHaveLength(1);
    expect(records.detail('c002', 'page')).toEqual(UNREAD);
    records.watch(['c003'], 'page');
    await pass(0);
    expect(pages).toHaveLength(2);
    await boardRead(1);
    expect(pages.slice(2).map(({ of }) => of)).toEqual(['c002', 'c003']);
  });
});

describe('drop', () => {
  it('forgets every record, and a viewer reads again those of its page alone', async () => {
    const { records, role, pages, lists, boardRead } = await running();
    records.watch(['c001', 'c002'], 'page');
    records.watch(['c001', 'c002'], 'maintenance');
    await pass(0);
    await pages[0]!.answer(recordOf('c001'));
    await lists[0]!.answer(newestOf(['c001', 'c002']));
    role.operates = false;
    records.drop();
    await pages[1]!.answer(recordOf('c002'));
    for (const depth of ['page', 'maintenance'] as const) {
      for (const host of ['c001', 'c002']) expect(records.detail(host, depth)).toEqual(UNREAD);
    }
    await boardRead(1);
    expect(pages.slice(2).map(({ of }) => of)).toEqual(['c001', 'c002']);
    expect(lists).toHaveLength(1);
  });

  it('forgets the failures too', async () => {
    const { records, pages, lists, boardRead } = await running();
    records.watch(['c001'], 'page');
    records.watch(['c001'], 'maintenance');
    await pass(0);
    await pages[0]!.fail(down());
    await lists[0]!.fail(down());
    records.drop();
    await boardRead(1);
    expect(records.detail('c001', 'page')).toEqual(UNREAD);
    expect(records.detail('c001', 'maintenance')).toEqual(UNREAD);
  });
});

it('has a write wait for the record of its host, behind no journal that hangs', async () => {
  const sent: string[] = [];
  const answers: Record<string, unknown> = {
    board: { revision: 1, claims: [], plans: [], me: { user: 'jdoe', last_visit: null } },
    notes: { id: 'n-c001' },
    'hosts/c001': recordOf('c001', 'Before'),
  };
  const board = (revision: number) => ({
    ...(answers.board as object),
    revision,
    last_updates: [],
    back: [],
    since_last_visit: { notes: 0, maintenances: 0 },
    first_seen: {},
  });
  answers.board = board(1);
  const send: Http['send'] = (path) => {
    const [name] = path.split('?') as [string];
    sent.push(name);
    if (!(name in answers)) return new Promise(() => {});
    const status = name === 'notes' ? 201 : 200;
    const text = JSON.stringify(answers[name]);
    return Promise.resolve({ status, etag: null, text: () => Promise.resolve(text) });
  };
  const revision = () => store.board.part().data!.revision;
  const store = createLiveStore({
    http: { send, writes: createWrites({ send, clock: browserClock }) },
    clock: browserClock,
    now: () => Date.now(),
    changed: () => void records.boardRead(revision()),
    dependents: () => records.boardRead(revision(), true),
    publish: () => {},
  });
  const records = createRecords({
    store,
    clock: browserClock,
    now: () => Date.now(),
    mayOperate: () => true,
    hasHost: () => true,
    changed: () => {},
  });
  records.watch(['c001'], 'page');
  store.board.start();
  await pass(0);
  expect(records.detail('c001', 'page').notes).toMatchObject([{ text: 'Before' }]);
  void store.thread(['c001'], START, new AbortController().signal).catch(() => {});
  await pass(0);
  sent.length = 0;
  answers.board = board(2);
  answers['hosts/c001'] = recordOf('c001', 'After');
  const saved = vi.fn();
  void store.actions.addNote(['c001'], 'After', 'jdoe').then(saved);
  await pass(REREAD_MS - 1);
  expect(saved).toHaveBeenCalledTimes(1);
  expect(records.detail('c001', 'page').notes).toMatchObject([{ text: 'After' }]);
  // Once: what `changed` asks for has not left when the write takes its place.
  expect(sent).toEqual(['notes', 'board', 'hosts/c001']);
});
