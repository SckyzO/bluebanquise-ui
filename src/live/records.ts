// What BBUI's store keeps of the hosts that pages watch: the whole record of the host of a page, the
// newest note or logbook entry of each host in maintenance. The claims come from the board alone.
import { LoginRefused } from '../app/session';
import type { HostStore, ReadFailure, ReadState } from '../data/model';
import { fromBbuiHost } from '../data/normalize/bbui';
import { MAINTENANCE_MAX } from '../data/production';
import type { BbuiRecords } from '../data/wire';
import type { Clock } from './clock';
import { createTally, RETRY_MS, type Tally } from './poller';
import type { createLiveStore } from './store';

/**
 * How long the records of a host that nobody watches any more are kept: a reader comes back. The
 * whole record goes by its page alone.
 */
const KEPT_MS = 300_000;

type Entries = Pick<HostStore, 'notes' | 'logbook'>;
/** What the store keeps of a host. While `asOf` is null it was not read: it may have entries. */
type HostRecord = Entries & { read: ReadState };

/** An answer about one host, at the revision of the board it was asked for. */
type Held = Entries & { at: number; revision: number };

/** What is asked of the store, or waits to be asked again after a failure. */
type Question = {
  hosts: ReadonlySet<string>;
  revision: number;
  /** Whether it goes around the queue of the reads. */
  soon: boolean;
  /** null once it has failed. */
  request: AbortController | null;
};

/** One request that is repeated: the record of one host, or the list. */
type Line = {
  /** Its failures. The answers are with the hosts. */
  tally: Tally<true>;
  /** null when nothing is left to ask. */
  question: Question | null;
  cancelRetry(): void;
  /** When the try after the last failure was due, on the browser's clock. */
  dueAt: number;
  /** Those who wait for it to end. */
  waiting: (() => void)[];
};

type Entry = {
  line: Line;
  /** Its whole record. */
  whole: Held | null;
  /** The last answer about it, a whole record or its newest entry: enough for Now. */
  newest: Held | null;
  /** Since when nobody watches it, on the browser's clock. */
  leftAt: number | null;
  /** Since when no page does, though Now may. */
  pageLeftAt: number | null;
  /** What `detail` gave last at each depth, and what it was made of. */
  given: Partial<
    Record<
      'page' | 'maintenance',
      { held: Held | null; failure: ReadFailure | null; record: HostRecord }
    >
  >;
};

const NOTHING: HostRecord = { notes: [], logbook: [], read: { asOf: null, failure: null } };

/** The newest entry of each host that the answer names. */
function newestByHost({ records }: BbuiRecords): Map<string, Entries> {
  const repairs = new Set(records.filter((r) => r.kind === 'logbook').map(({ id }) => id));
  const byHost = new Map<string, Entries>();
  // Read as notes, which have a node set.
  const { notes } = fromBbuiHost({ host: '', notes: records, claim: null, logbook: [] });
  for (const note of notes) {
    const { id, text, removed, by, at, hosts } = note;
    // The list does not give the part, the serial and the ticket, and Now does not show them.
    const entries = repairs.has(id)
      ? {
          notes: [],
          logbook: [{ id, text, removed, by, at, part: null, serial: null, ticket: null }],
        }
      : { notes: [note], logbook: [] };
    for (const host of hosts) byHost.set(host, entries);
  }
  return byHost;
}

/**
 * Reads each record again when the revision of the board moves: nothing else can change it. A host
 * watched for its page has a request of its own, those in maintenance one for them all. Nothing is
 * asked before the first board: its revision says what a record is of.
 */
export function createRecords({
  store,
  clock,
  now,
  mayOperate,
  hasHost,
  changed,
}: {
  store: Pick<ReturnType<typeof createLiveStore>, 'host' | 'records'>;
  /** The browser's own, which holds the waits. */
  clock: Clock;
  /** The site's time, which dates the answers and the failures. */
  now(): number;
  /** Whether the login may ask for the list: a viewer reads the record of a page alone. */
  mayOperate(): boolean;
  /** Whether the site has this host: the store refuses to say anything of another. */
  hasHost(host: string): boolean;
  /** Called after each answer and each failure. */
  changed(): void;
}): {
  /** Reads the records of these hosts until the returned function is called; none for `error`. */
  watch(names: readonly string[], depth: 'page' | 'services' | 'maintenance' | 'error'): () => void;
  /**
   * For a page, the whole record or none: Now may have the newest entry alone. The same object until
   * the next answer about the host, or the next failure.
   */
  detail(host: string, depth: 'page' | 'maintenance'): HostRecord;
  /**
   * Whether the whole record of each host of a page is of the last board, or has failed. Those of a
   * board that is not read are not asked for.
   */
  pagesAreRead(): boolean;
  /**
   * To call at each answer of the board: reads what is not of this revision, and begins again after
   * `stop` or `drop`. Resolves when that has ended, answered or not. `soon`: a write waits for it,
   * so it goes around the queue.
   */
  boardRead(revision: number, soon?: boolean): Promise<void>;
  /** Ends the reads in flight, which is not a failure, until the next board. */
  stop(): void;
  /** Stops, and forgets every record: the role has changed, and what it may read with it. */
  drop(): void;
} {
  const watches = new Set<{ names: readonly string[]; depth: 'page' | 'maintenance' }>();
  const entries = new Map<string, Entry>();
  /** The hosts of the list, sorted. */
  let listed: ReadonlySet<string> = new Set();
  let state: 'stopped' | 'running' | 'over' = 'stopped';
  /** That of the last board; null before the first. */
  let revision: number | null = null;

  const newLine = (): Line => ({
    tally: createTally<true>({ clock, now }),
    question: null,
    cancelRetry: () => {},
    dueAt: 0,
    waiting: [],
  });
  const list = newLine();

  function entryOf(host: string): Entry {
    let entry = entries.get(host);
    if (entry === undefined) {
      entry = {
        line: newLine(),
        whole: null,
        newest: null,
        leftAt: null,
        pageLeftAt: null,
        given: {},
      };
      entries.set(host, entry);
    }
    return entry;
  }

  // Either way: the browser's clock can be set back.
  const isLost = (leftAt: number | null) =>
    leftAt !== null && Math.abs(clock.now() - leftAt) >= KEPT_MS;
  /** What `leftAt` is from now on. */
  const leftSince = (leftAt: number | null, isWatched: boolean) =>
    isWatched ? null : (leftAt ?? clock.now());

  function settle(line: Line) {
    for (const resolve of line.waiting) resolve();
    line.waiting = [];
  }

  /** Whether an answer is on its way. */
  const isOut = ({ question }: Line) => question !== null && question.request !== null;

  /** Ends the question of the moment, whose answer says nothing any more. */
  function withdraw(line: Line) {
    line.cancelRetry();
    line.question?.request?.abort();
    line.question = null;
  }

  function giveUp(line: Line) {
    withdraw(line);
    settle(line);
  }

  /** Ends the list when it has nothing to ask. Its failure was of hosts that need it no more. */
  function endList() {
    giveUp(list);
    // Without one, its last answer still dates the next.
    if (list.tally.part().failure !== null) list.tally.forget();
  }

  function stopAll() {
    for (const { line } of entries.values()) giveUp(line);
    giveUp(list);
  }

  /** `take` keeps what `read` gives. */
  async function ask<T>(
    line: Line,
    question: Question & { request: AbortController },
    read: (signal: AbortSignal, soon: boolean) => Promise<T>,
    take: (answer: T, held: Pick<Held, 'at' | 'revision'>) => void
  ): Promise<void> {
    withdraw(line);
    line.question = question;
    const { request, soon } = question;
    const leftAt = clock.now();
    try {
      const answer = await read(request.signal, soon);
      if (request.signal.aborted) return;
      take(answer, { at: now(), revision: question.revision });
      line.tally.answered(true);
      line.question = null;
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof LoginRefused) {
        state = 'over';
        stopAll();
        return;
      }
      line.tally.failed(error, { leftAt, dueAt: line.dueAt });
      line.question = { ...question, request: null };
      line.dueAt = clock.now() + RETRY_MS;
      line.cancelRetry = clock.after(RETRY_MS, () => {
        line.question = null;
        look();
      });
    }
    settle(line);
    changed();
  }

  /**
   * What to ask on this line, null for nothing. `soon`: a write waits, and must not wait in the
   * queue behind a read that hangs, so what may be there is asked again around it. So is what has
   * failed, whose next try would come too late.
   */
  function toAsk({ question }: Line, hosts: ReadonlySet<string>, soon: boolean) {
    const at = revision!;
    const out = question?.request ? question : null;
    const asked = soon && !out?.soon ? null : question;
    const covers = asked?.revision === at && [...hosts].every((host) => asked.hosts.has(host));
    if (covers) return null;
    // A write may still wait for the one that this replaces.
    const isSoon = soon || out?.soon === true;
    return { hosts, revision: at, soon: isSoon, request: new AbortController() };
  }

  function askPage(host: string, soon: boolean) {
    const entry = entryOf(host);
    if (entry.whole?.revision === revision) return;
    const question = toAsk(entry.line, new Set([host]), soon);
    if (question === null) return;
    void ask(
      entry.line,
      question,
      (signal, soon) => store.host(host, signal, soon),
      (wire, held) => {
        const { notes, logbook } = fromBbuiHost(wire);
        entry.whole = { notes, logbook, ...held };
        entry.newest = entry.whole;
      }
    );
  }

  function askList(soon: boolean) {
    // All of them: a failure is told of each host asked.
    const own = [...listed].map(entryOf);
    if (own.every(({ newest }) => newest?.revision === revision)) {
      // Their pages may have read them while it was out.
      endList();
      return;
    }
    const question = toAsk(list, listed, soon);
    if (question === null) return;
    const { hosts } = question;
    void ask(
      list,
      question,
      (signal, soon) => store.records([...hosts], signal, soon),
      (wire, held) => {
        const byHost = newestByHost(wire);
        // One that is not named was read too, and has nothing.
        for (const host of hosts) {
          const { notes, logbook } = byHost.get(host) ?? NOTHING;
          entryOf(host).newest = { notes, logbook, ...held };
        }
      }
    );
  }

  /** Whether a write waits for the next look. */
  let wantsSoon = false;
  /** Asks for what is missing, and gives up what nobody watches any more. */
  function look() {
    const soon = wantsSoon;
    wantsSoon = false;
    const namesAt = (at: 'page' | 'maintenance') =>
      new Set(
        [...watches].flatMap(({ names, depth }) => (depth === at ? names.filter(hasHost) : []))
      );
    const pages = namesAt('page');
    const inMaintenance = mayOperate() ? [...namesAt('maintenance')].sort() : [];
    listed = new Set(inMaintenance.slice(0, MAINTENANCE_MAX));
    for (const [host, entry] of entries) {
      if (isLost(entry.leftAt)) entries.delete(host);
      if (isLost(entry.pageLeftAt)) {
        entry.whole = null;
        entry.line.tally.forget();
      }
      const hasPage = pages.has(host);
      entry.leftAt = leftSince(entry.leftAt, hasPage || listed.has(host));
      entry.pageLeftAt = leftSince(entry.pageLeftAt, hasPage);
      if (!hasPage) giveUp(entry.line);
    }
    // Stopped or not: the next hosts are others.
    if (listed.size === 0) endList();
    if (state !== 'running') return;
    for (const host of pages) askPage(host, soon);
    askList(soon);
  }

  let looking: Promise<void> | null = null;
  /**
   * Looks once all have spoken: React lets go of a list of hosts before it takes the next one, and a
   * write asks for the records just after the answer of the board has.
   */
  function lookSoon(): Promise<void> {
    looking ??= Promise.resolve().then(() => {
      looking = null;
      look();
    });
    return looking;
  }

  return {
    watch(names, depth) {
      if (depth === 'error' || depth === 'services') return () => {};
      const one = { names, depth };
      watches.add(one);
      void lookSoon();
      return () => {
        if (watches.delete(one)) void lookSoon();
      };
    },
    detail(host, depth) {
      const entry = entries.get(host);
      if (entry === undefined || isLost(entry.leftAt)) return NOTHING;
      if (depth === 'page' && isLost(entry.pageLeftAt)) return NOTHING;
      const held = depth === 'page' ? entry.whole : entry.newest;
      const line = depth === 'page' ? entry.line : listed.has(host) ? list : null;
      // Read at this revision, by one way or the other, it lacks nothing.
      const failure =
        held !== null && held.revision === revision ? null : (line?.tally.part().failure ?? null);
      const last = entry.given[depth];
      if (last?.held === held && last.failure === failure) return last.record;
      const { notes, logbook } = held ?? NOTHING;
      const record = { notes, logbook, read: { asOf: held?.at ?? null, failure } };
      entry.given[depth] = { held, failure, record };
      return record;
    },
    pagesAreRead() {
      if (state !== 'running') return true;
      const names = [...watches].flatMap(({ names, depth }) => (depth === 'page' ? names : []));
      return names.filter(hasHost).every((host) => {
        const entry = entries.get(host);
        if (entry === undefined) return false;
        const { whole, line } = entry;
        const hasFailed = line.question?.revision === revision && line.question.request === null;
        return whole?.revision === revision || hasFailed;
      });
    },
    async boardRead(at, soon = false) {
      if (state === 'over') return;
      state = 'running';
      revision = at;
      // The last word holds: of one answer, the board speaks first, then the writes that waited for it.
      wantsSoon = soon;
      await lookSoon();
      const out = [...entries.values()]
        .map(({ line }) => line)
        .concat(list)
        .filter(isOut);
      await Promise.all(out.map((line) => new Promise<void>((end) => line.waiting.push(end))));
    },
    stop() {
      if (state === 'running') state = 'stopped';
      stopAll();
    },
    drop() {
      if (state === 'running') state = 'stopped';
      stopAll();
      entries.clear();
      list.tally.forget();
    },
  };
}
