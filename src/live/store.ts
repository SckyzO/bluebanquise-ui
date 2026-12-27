// BBUI's own store on a live site: the board, read again and again, the other reads, and the
// writes, each of which ends once the screens have what it changed.
import { startOfDay } from '../data/day';
import type { Board, FailureKind, JournalPage, JournalQuery, JournalThread } from '../data/model';
import {
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiThread,
} from '../data/normalize/bbui';
import { STORE_NAME } from '../data/noData';
import { ReadError } from '../data/readError';
import type { StoreActions } from '../data/source';
import { BadAnswer, createStoreHttp, type HeldBoard } from '../data/storeHttp';
import type { BbuiBoard, BbuiHostRecord, BbuiRecords } from '../data/wire';
import { StoreError, Unconfirmed, type RefusalKind } from '../store/errors';
import type { Awaitable } from '../store/operations';
import { listAt, readable } from './checks';
import type { Clock } from './clock';
import { createGate } from './gate';
import { kindOf, READ_TIMEOUT_MS, type Http } from './http';
import { createPoller, type Poller } from './poller';

/** What an action that a live site does not have yet rejects with. */
export const READ_ONLY = 'BBUI only reads this site';

export const BOARD_PERIOD_MS = 10_000;
/** How long a write may take. Past it, it may still go through: it is not confirmed. */
export const WRITE_TIMEOUT_MS = 20_000;
/** How long a write waits, once answered, for the screens to have what it changed. */
export const REREAD_MS = 5_000;

const REFUSALS: Record<RefusalKind, FailureKind> = {
  invalid: 'rejected',
  forbidden: 'refused',
  unknown: 'absent',
  // No read is answered so.
  conflict: 'down',
};

const unreadable = () =>
  new ReadError('unreadable', `${STORE_NAME} answered something BBUI cannot read.`);

/**
 * The failure of a read, in the kinds of `Http.json`. A refused login, a read given up and a fault
 * of the code pass as they are.
 */
function failureOf(error: unknown): unknown {
  if (error instanceof StoreError) return new ReadError(REFUSALS[error.kind], error.message);
  if (!(error instanceof BadAnswer)) return error;
  const { status, sentence } = error;
  if (status < 300) return unreadable();
  // BBUI checks no login for now: it is there, and the session's banner says until when.
  const isBlocked = status === 429 && sentence !== null;
  const message = sentence ?? `${STORE_NAME} answered HTTP ${status}.`;
  return new ReadError(isBlocked ? 'unreadable' : kindOf(status), message);
}

/**
 * The failure of the board. Every role may read it, so a refusal is a fault of BBUI: as
 * `unreadable`, the banner tells it.
 */
function boardFailureOf(error: unknown): unknown {
  const failure = failureOf(error);
  if (!(failure instanceof ReadError)) return failure;
  const isSilence = failure.kind === 'down' && !(error instanceof StoreError);
  return isSilence ? failure : new ReadError('unreadable', failure.message);
}

/** `make` of an answer that has this list; an `unreadable` failure when it is not the wire's. */
function reader<W, T>(list: string, make: (wire: W) => T): (wire: W) => T {
  let made: T;
  const isRead = readable<W>(listAt(list), (wire) => {
    made = make(wire);
  });
  return (wire) => {
    if (!isRead(wire)) throw unreadable();
    return made;
  };
}

/** `make`, once per answer: a 304 gives the last one again. */
function oncePer<W, T>(make: (wire: W) => T): (wire: W) => T {
  let last: { wire: W; made: T } | null = null;
  return (wire) => {
    if (last?.wire !== wire) last = { wire, made: make(wire) };
    return last.made;
  };
}

const refuseWrite = () => Promise.reject(new Error(READ_ONLY));

export function createLiveStore({
  http,
  clock,
  now,
  changed,
  dependents,
  publish,
}: {
  http: Pick<Http, 'send'>;
  /** The browser's own: it holds the waits. */
  clock: Clock;
  /** The site's time: it dates the board, and says which day it is. */
  now(): number;
  /** Called after each answer and each failure of the board. */
  changed(): void;
  /** Reads what depends on the board, out of the queue. Called after a write, within its 5 s. */
  dependents(): Promise<void>;
  /** Makes a snapshot of what has come, now. */
  publish(): void;
}): {
  board: Poller<Board>;
  /** The zone whose midnight begins the board's today; `undefined` is the browser's own. */
  setTimeZone(zone: string | undefined): void;
  journal(q: JournalQuery, signal: AbortSignal): Promise<JournalPage>;
  thread(hosts: string[], since: number, signal: AbortSignal): Promise<JournalThread>;
  /** `soon`: after a write, so it does not wait in the queue of the reads. */
  records(hosts: string[], signal: AbortSignal, soon?: boolean): Promise<BbuiRecords>;
  host(name: string, signal: AbortSignal, soon?: boolean): Promise<BbuiHostRecord>;
  /** The writes. `user` is ignored: the server takes the login. The plans' calls reject. */
  actions: StoreActions;
} {
  const held: HeldBoard = { last: null };
  const readsWithin = (limitMs: number) =>
    createStoreHttp(async (path, init) => {
      try {
        return await http.send(path, init, limitMs);
      } catch (error) {
        // `send` has a plain error for no answer, and only for that.
        const isSilence = error instanceof Error && error.name === 'Error';
        if (!isSilence || init.signal?.aborted) throw error;
        throw new ReadError('down', error.message);
      }
    }, held);
  const inTurn = readsWithin(READ_TIMEOUT_MS);
  const afterWrite = readsWithin(REREAD_MS);
  const writes = createStoreHttp((path, init) => http.send(path, init, WRITE_TIMEOUT_MS));

  // One connection for them all. What follows a write goes around it: a journal that hangs would
  // use up its 5 s.
  const turn = createGate(1, { together: true });

  async function read<T>(
    signal: AbortSignal,
    ask: (store: typeof inTurn) => Promise<T>,
    { soon = false, first = false, failure = failureOf } = {}
  ): Promise<T> {
    // Within its turn: the queue reads the kind of a failure.
    const asked = async () => {
      try {
        return await ask(soon ? afterWrite : inTurn);
      } catch (error) {
        throw failure(error);
      }
    };
    return soon ? asked() : turn(signal, asked, { first });
  }

  const boardOf = oncePer(reader<BbuiBoard, Board>('claims', fromBbuiBoard));
  const journalOf = reader('entries', fromBbuiJournal);
  const threadOf = reader('entries', fromBbuiThread);
  // Given as they are, once tried: who reads them must not meet the fault.
  const hostOf = reader<BbuiHostRecord, BbuiHostRecord>('notes', (wire) => {
    fromBbuiHost(wire);
    return wire;
  });
  const recordsOf = reader<BbuiRecords, BbuiRecords>('records', (wire) => {
    fromBbuiHost({ host: '', notes: wire.records, claim: null, logbook: [] });
    return wire;
  });

  let timeZone: string | undefined;
  /** Whether the read that `reread` starts, within its call, goes around the queue. */
  let isSoon = false;
  const board = createPoller<Board>({
    read: (signal) =>
      read(
        signal,
        // The day when it leaves, not when it begins to wait.
        async (store) => boardOf(await store.board(startOfDay(now(), timeZone), signal)),
        { soon: isSoon, first: true, failure: boardFailureOf }
      ),
    periodMs: BOARD_PERIOD_MS,
    clock,
    now,
    changed,
  });

  /** Resolves when the board has been read again, or has failed; at once when it is stopped. */
  function rereadBoard(): Promise<void> {
    isSoon = true;
    const ended = board.reread();
    isSoon = false;
    return ended;
  }

  /** Resolves once the screens have what a write changed, or after 5 s. It never rejects. */
  function shown(): Promise<void> {
    return new Promise((resolve) => {
      let isOver = false;
      function end() {
        if (isOver) return;
        isOver = true;
        cancel();
        try {
          publish();
        } finally {
          // A page that fails to draw the snapshot does not undo the write.
          resolve();
        }
      }
      const cancel = clock.after(REREAD_MS, end);
      void rereadBoard()
        // Too late, they are read as after any other board.
        .then(() => (isOver ? undefined : dependents()))
        .catch((error: unknown) => console.error(error))
        .then(end);
    });
  }

  async function write<T>(send: () => Awaitable<T>): Promise<T> {
    let given: T;
    try {
      given = await send();
    } catch (error) {
      // It may be there: the screens say.
      if (error instanceof Unconfirmed) await shown();
      throw error;
    }
    await shown();
    return given;
  }

  return {
    board,
    setTimeZone(zone) {
      if (zone === timeZone) return;
      timeZone = zone;
      // The one in flight has the midnight of the zone before. A write may wait for it: the next one
      // must not go back in the queue.
      void rereadBoard();
    },
    journal: (q, signal) =>
      read(signal, async (store) => journalOf(await store.journal(q, signal))),
    thread: (hosts, since, signal) =>
      read(signal, async (store) => threadOf(await store.thread(hosts, since, signal))),
    records: (hosts, signal, soon) =>
      read(signal, async (store) => recordsOf(await store.records(hosts, signal)), { soon }),
    host: (name, signal, soon) =>
      read(signal, async (store) => hostOf(await store.host(name, signal)), { soon }),
    actions: {
      addNote: (hosts, text) => write(() => writes.addNote(hosts, text)),
      recordAction: (record) => write(() => writes.recordAction(record)),
      claim: (hosts, _user, takeOver) => write(() => writes.claim(hosts, takeOver)),
      release: (hosts) => write(() => writes.release(hosts)),
      markRead: () => write(() => writes.markRead()),
      // The screens show these signals already: the next board brings their times.
      reportFirstSeen: async (at, keys) => writes.reportFirstSeen(at, keys),
      addLogbookEntry: (host, entry) => write(() => writes.addLogbookEntry(host, entry)),
      plan: refuseWrite,
      cancelPlan: refuseWrite,
      endPlan: refuseWrite,
      linkSilence: refuseWrite,
    },
  };
}
