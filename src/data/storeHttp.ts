// BBUI's store over HTTP: the operations of src/store/operations.ts on the API of wire.ts ("BBUI
// store, API v1"). It reads no clock, logs nothing, and keeps only the last board and its tag.
import { StoreError, Unconfirmed, type RefusalKind } from '../store/errors';
import type { Awaitable, PlanOperations, StoreOperations } from '../store/operations';
import { expand, fold } from './nodeset';
import { FIRST_SEEN_MAX_KEYS, isFirstSeenKey } from './validate';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalPage,
  BbuiRecords,
  BbuiStatus,
  BbuiThread,
} from './wire';

/** Sends a request. `path` is relative to `api/v1/`: the caller adds the base, the login and a time limit. */
export type Send = (
  path: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }
) => Promise<{ status: number; etag: string | null; text(): Promise<string> }>;

type Reads = 'host' | 'board' | 'journal' | 'thread' | 'records';
type Abortable<F> = F extends (...args: infer A) => Awaitable<infer T>
  ? (...args: [...A, signal?: AbortSignal]) => Promise<T>
  : never;

/** The store's operations, whose reads can be given up: their `signal` goes to `Send`. */
export type StoreHttp = Omit<StoreOperations, Reads> &
  PlanOperations & {
    [K in Reads]: Abortable<StoreOperations[K]>;
  } & {
    /** Of BBUI itself, and not of its store. */
    status(signal?: AbortSignal): Promise<BbuiStatus>;
  };

type Answer = Awaited<ReturnType<Send>>;

const KINDS: Partial<Record<number, RefusalKind>> = {
  400: 'invalid',
  403: 'forbidden',
  404: 'unknown',
  409: 'conflict',
};

// With the kinds of the store, the statuses that count as BBUI's refusal of a write. BBUI has others,
// 401 and 405, left out on purpose: a gateway may answer them, in JSON too. So may it answer 429, but
// only in place of passing the write on.
const OTHER_REFUSALS = [413, 415, 429, 503];

// A body is 1 MiB at most: the keys of one first-seen report stop short of it.
const MAX_KEYS_BYTES = 1_000_000;

// A time that no ISO string can write goes as it is: the server refuses it, after the level.
function time(at: number): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? String(at) : date.toISOString();
}

// JSON writes null for a number that is none, which says it was left out: it goes as a text, which
// the server refuses.
const number = (value: number) => (Number.isFinite(value) ? value : String(value));

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/** An ended key as the body writes it. */
type WireEnded = { key: string; at: string };

/**
 * The reports that hold all these keys, each within what the server takes: one at least, as an empty
 * set is told too. A key that does not fit is left out.
 */
function reportsOf(keys: readonly string[], ended: readonly WireEnded[]) {
  let report = { keys: [] as string[], ended: [] as WireEnded[] };
  const reports = [report];
  let bytes = 0;
  /** The report with room for one more in `list`. */
  function roomFor(list: keyof typeof report, one: string | WireEnded) {
    // As the body writes it, with its comma.
    const size = bytesOf(JSON.stringify(one)) + 1;
    if (report[list].length === FIRST_SEEN_MAX_KEYS || bytes + size > MAX_KEYS_BYTES) {
      report = { keys: [], ended: [] };
      reports.push(report);
      bytes = 0;
    }
    bytes += size;
    return report;
  }
  for (const key of keys) {
    if (isFirstSeenKey(key)) roomFor('keys', key).keys.push(key);
  }
  // One that is shown has not ended: the store knows it only when the same report says both.
  const shown = new Set(keys);
  for (const one of ended) {
    if (isFirstSeenKey(one.key) && !shown.has(one.key)) roomFor('ended', one).ended.push(one);
  }
  return reports;
}

/** An answer that is neither the success expected nor a refusal of the store. */
export class BadAnswer extends Error {
  constructor(
    readonly status: number,
    /** What BBUI says is wrong; null when it says nothing, or when something else answered. */
    readonly sentence: string | null = null
  ) {
    super(sentence ?? `BBUI answered ${status}`);
  }
}

type Failure = {
  error: Error;
  /** BBUI's own refusal of a write: nothing was saved. */
  isRefusal: boolean;
};

/** What an answer that is no success says. */
function failureOf(status: number, text: string): Failure {
  let said: { error?: unknown; unconfirmed?: unknown } | null | undefined;
  try {
    said = JSON.parse(text) as { error?: unknown; unconfirmed?: unknown } | null;
  } catch {
    // Not the server's JSON: the login's page, or a proxy's.
  }
  const sentence = said?.error;
  if (typeof sentence !== 'string') return { error: new BadAnswer(status), isRefusal: false };
  const kind = KINDS[status];
  return {
    error: kind ? new StoreError(kind, sentence) : new BadAnswer(status, sentence),
    isRefusal:
      (kind !== undefined || OTHER_REFUSALS.includes(status)) && said?.unconfirmed !== true,
  };
}

/** The JSON of a success. */
async function jsonOf(answer: Answer): Promise<unknown> {
  const text = await answer.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new BadAnswer(answer.status);
  }
}

/** The JSON a read is answered. */
async function bodyOf<T>(answer: Answer): Promise<T> {
  if (answer.status !== 200) throw failureOf(answer.status, await answer.text()).error;
  return (await jsonOf(answer)) as T;
}

/** The JSON object a write is answered, whose fields are still to check. */
async function fieldsOf(answer: Answer): Promise<Record<string, unknown>> {
  return ((await jsonOf(answer)) ?? {}) as Record<string, unknown>;
}

/** Whether the login was refused. The class is the session's, which Node does not load. */
const isLoginRefused = (error: unknown) => error instanceof Error && error.name === 'LoginRefused';

export function createStoreHttp(send: Send): StoreHttp {
  let last: { today: string; etag: string; board: BbuiBoard } | null = null;

  const get = (path: string, signal?: AbortSignal, headers: Record<string, string> = {}) =>
    send(path, { method: 'GET', headers, ...(signal && { signal }) });

  const withJson = (method: 'POST' | 'PUT', body: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

  /** A read that sends what it looks for: a node set may be longer than an address. */
  async function search<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    return bodyOf<T>(await send(path, { ...withJson('POST', body), ...(signal && { signal }) }));
  }

  /**
   * A write, whose success is `status` and gives what `read` finds in it. Only BBUI's own refusal
   * says that nothing was saved: once the write is sent, whatever else goes wrong is `Unconfirmed`,
   * an answer that `read` throws on included.
   */
  async function write<T>(
    method: 'POST' | 'PUT',
    path: string,
    body: unknown,
    status: number,
    read: (answer: Answer) => T | Promise<T>
  ): Promise<T> {
    const init = withJson(method, body);
    let failure: Failure;
    try {
      const answer = await send(path, init);
      if (answer.status === status) return await read(answer);
      failure = failureOf(answer.status, await answer.text());
    } catch (error) {
      throw isLoginRefused(error) ? error : new Unconfirmed(error);
    }
    throw failure.isRefusal ? failure.error : new Unconfirmed(failure.error);
  }

  /** A write that writes an entry: gives its id. */
  const add = (path: string, body: unknown) =>
    write('POST', path, body, 201, async (answer) => {
      const { id } = await fieldsOf(answer);
      if (typeof id !== 'string') throw new BadAnswer(answer.status);
      return id;
    });

  /** A write on what has this id, which is answered with it. */
  const change = (id: string, path: string, body?: unknown) =>
    write('POST', path, body, 200, async (answer) => {
      if ((await fieldsOf(answer)).id !== id) throw new BadAnswer(answer.status);
    });

  /** A write that is answered nothing. */
  const done = (method: 'POST' | 'PUT', path: string, body: unknown) =>
    write(method, path, body, 204, () => undefined);

  const hostPath = (name: string) => `hosts/${encodeURIComponent(name)}`;
  const planPath = (id: string, verb: string) => `plans/${encodeURIComponent(id)}/${verb}`;

  return {
    host: async (name, signal) => bodyOf<BbuiHostRecord>(await get(hostPath(name), signal)),

    status: async (signal) => bodyOf<BbuiStatus>(await get('status', signal)),

    async board(today, signal) {
      const day = time(today);
      const held = last?.today === day ? last : null;
      const headers: Record<string, string> = held ? { 'If-None-Match': held.etag } : {};
      const answer = await get(`board?${new URLSearchParams({ today: day })}`, signal, headers);
      if (held && answer.status === 304) return held.board;
      const board = await bodyOf<BbuiBoard>(answer);
      last = answer.etag === null ? null : { today: day, etag: answer.etag, board };
      return board;
    },

    journal(q, signal) {
      // Left out when undefined: a filter that is null or empty filters nothing.
      const body = {
        q: q.text || undefined,
        chip: q.chip || undefined,
        hosts: fold(q.hosts) || undefined,
        by: q.by || undefined,
        plan: q.plan || undefined,
        since: time(q.since),
        offset: number(q.offset),
        limit: number(q.limit),
      };
      return search<BbuiJournalPage>('journal/search', body, signal);
    },

    thread: (hosts, since, signal) =>
      search<BbuiThread>('thread/search', { hosts: fold(hosts), since: time(since) }, signal),

    records: (hosts, signal) =>
      search<BbuiRecords>('records/search', { hosts: fold(hosts) }, signal),

    addNote: (hosts, text) => add('notes', { hosts: fold(hosts), text }),

    addLogbookEntry: (host, entry) => add(`${hostPath(host)}/logbook`, entry),

    recordAction({ hosts, action, text, outSince, batches }) {
      return add('journal', {
        hosts: fold(hosts),
        action,
        text,
        // Left out when undefined.
        out_since: typeof outSince === 'number' ? time(outSince) : outSince,
        batches: batches === undefined ? undefined : number(batches),
      });
    },

    removeText: (id, reason) => change(id, `entries/${encodeURIComponent(id)}/redact`, { reason }),

    claim: (hosts, takeOver) =>
      write('PUT', 'claims', { hosts: fold(hosts), take_over: takeOver }, 200, async (answer) => {
        const taken = (await jsonOf(answer)) as { hosts?: unknown } | null;
        if (taken === null) return [];
        if (typeof taken.hosts !== 'string') throw new BadAnswer(answer.status);
        return expand(taken.hosts);
      }),

    release: (hosts) => done('POST', 'claims/release', { hosts: fold(hosts) }),

    markRead: () =>
      write('PUT', 'me/last-visit', undefined, 200, async (answer) => {
        const { last_visit: visit } = await fieldsOf(answer);
        const at = typeof visit === 'string' ? Date.parse(visit) : NaN;
        if (Number.isNaN(at)) throw new BadAnswer(answer.status);
        return at;
      }),

    async reportFirstSeen(at, keys, ended = [], heldOnly = false) {
      const over = ended.map((one) => ({ key: one.key, at: time(one.at) }));
      // In turn, not at once: the store takes one write at a time. One that fails ends them, as the
      // next report sends the whole set again.
      for (const report of reportsOf(keys, over)) {
        await done('PUT', 'first-seen', { at: time(at), ...report, held_only: heldOnly });
      }
    },

    plan: ({ kind, hosts, reason, drainAt, startsAt, endsAt, assignee }) =>
      add('plans', {
        kind,
        hosts: fold(hosts),
        reason,
        drain_at: time(drainAt),
        starts_at: time(startsAt),
        ends_at: time(endsAt),
        assignee,
      }),

    cancelPlan: (id, reason) => change(id, planPath(id, 'cancel'), { reason }),

    endPlan: (id, reason) => change(id, planPath(id, 'end'), { reason }),

    startPlan: (id) => change(id, planPath(id, 'start')),
  };
}
