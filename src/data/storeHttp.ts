// BBUI's store over HTTP: the operations of src/store/operations.ts on the API of wire.ts ("BBUI
// store, API v1"). It reads no clock, logs nothing, and keeps only the last board and its tag.
import { StoreError, type RefusalKind } from '../store/errors';
import type { StoreOperations } from '../store/operations';
import { expand, fold } from './nodeset';
import { FIRST_SEEN_MAX_KEYS, isFirstSeenKey } from './validate';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalEntry,
  BbuiJournalPage,
  BbuiLogbookEntry,
  BbuiNote,
  BbuiRecords,
  BbuiThread,
} from './wire';

/** Sends a request. `path` is relative to `api/v1/`: the caller adds the base, the login and a time limit. */
export type Send = (
  path: string,
  init: { method: string; headers: Record<string, string>; body?: string }
) => Promise<{ status: number; etag: string | null; text(): Promise<string> }>;

type Answer = Awaited<ReturnType<Send>>;

const KINDS: Partial<Record<number, RefusalKind>> = {
  400: 'invalid',
  403: 'forbidden',
  404: 'unknown',
  409: 'conflict',
};

// A body is 1 MiB at most: the keys of a first-seen report stop short of it.
const MAX_KEYS_BYTES = 1_000_000;

// A time that no ISO string can write goes as it is: the server refuses it, after the level.
function time(at: number): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? String(at) : date.toISOString();
}

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

function keysToSend(keys: string[]): string[] {
  const sent: string[] = [];
  let bytes = 0;
  for (const key of keys) {
    if (!isFirstSeenKey(key)) continue;
    // As the body writes it, with its comma.
    bytes += bytesOf(JSON.stringify(key)) + 1;
    if (sent.length === FIRST_SEEN_MAX_KEYS || bytes > MAX_KEYS_BYTES) break;
    sent.push(key);
  }
  return sent;
}

/** What a call that did not succeed rejects with. */
async function failureOf(answer: Answer): Promise<Error> {
  // Outside the try: a connection cut here is its own error.
  const text = await answer.text();
  let sentence: unknown;
  try {
    sentence = (JSON.parse(text) as { error?: unknown } | null)?.error;
  } catch {
    // Not the server's JSON: the login's page, or a proxy's.
  }
  if (typeof sentence !== 'string') return new Error(`BBUI answered ${answer.status}`);
  const kind = KINDS[answer.status];
  return kind ? new StoreError(kind, sentence) : new Error(sentence);
}

/** The JSON of an answer that has one. */
async function bodyOf<T>(answer: Answer): Promise<T> {
  if (answer.status !== 200 && answer.status !== 201) throw await failureOf(answer);
  const text = await answer.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`BBUI answered ${answer.status}`);
  }
}

export function createStoreHttp(send: Send): StoreOperations {
  let last: { today: string; etag: string; board: BbuiBoard } | null = null;

  const get = (path: string, headers: Record<string, string> = {}) =>
    send(path, { method: 'GET', headers });

  const sendJson = (method: 'POST' | 'PUT', path: string, body?: unknown) =>
    send(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });

  async function read<T>(path: string): Promise<T> {
    return bodyOf<T>(await get(path));
  }

  /** A read that sends what it looks for: a node set may be longer than an address. */
  async function search<T>(path: string, body: unknown): Promise<T> {
    return bodyOf<T>(await sendJson('POST', path, body));
  }

  /** A write that writes an entry: gives its id. */
  async function add(path: string, body: unknown): Promise<string> {
    const answer = await sendJson('POST', path, body);
    return (await bodyOf<BbuiNote | BbuiLogbookEntry | BbuiJournalEntry>(answer)).id;
  }

  /** A write that is answered nothing. */
  async function done(method: 'POST' | 'PUT', path: string, body: unknown): Promise<void> {
    const answer = await sendJson(method, path, body);
    if (answer.status !== 204) throw await failureOf(answer);
  }

  const hostPath = (name: string) => `hosts/${encodeURIComponent(name)}`;

  return {
    host: (name) => read<BbuiHostRecord>(hostPath(name)),

    async board(today) {
      const day = time(today);
      const held = last?.today === day ? last : null;
      const headers: Record<string, string> = held ? { 'If-None-Match': held.etag } : {};
      const answer = await get(`board?${new URLSearchParams({ today: day })}`, headers);
      if (held && answer.status === 304) return held.board;
      const board = await bodyOf<BbuiBoard>(answer);
      last = answer.etag === null ? null : { today: day, etag: answer.etag, board };
      return board;
    },

    journal: (q) =>
      // Left out when undefined: a filter that is null or empty filters nothing.
      search<BbuiJournalPage>('journal/search', {
        q: q.text || undefined,
        chip: q.chip || undefined,
        hosts: fold(q.hosts) || undefined,
        by: q.by || undefined,
        plan: q.plan || undefined,
        since: time(q.since),
        offset: q.offset,
        limit: q.limit,
      }),

    thread: (hosts, since) =>
      search<BbuiThread>('thread/search', { hosts: fold(hosts), since: time(since) }),

    records: (hosts) => search<BbuiRecords>('records/search', { hosts: fold(hosts) }),

    addNote: (hosts, text) => add('notes', { hosts: fold(hosts), text }),

    addLogbookEntry: (host, entry) => add(`${hostPath(host)}/logbook`, entry),

    recordAction({ hosts, action, text, outSince, batches }) {
      return add('journal', {
        hosts: fold(hosts),
        action,
        text,
        // Left out when undefined.
        out_since: typeof outSince === 'number' ? time(outSince) : outSince,
        // JSON writes null for what is no number, which says there are no batches.
        batches: batches === undefined || Number.isFinite(batches) ? batches : String(batches),
      });
    },

    async claim(hosts, takeOver) {
      const answer = await sendJson('PUT', 'claims', { hosts: fold(hosts), take_over: takeOver });
      const taken = await bodyOf<BbuiBoard['claims'][number] | null>(answer);
      return taken === null ? [] : expand(taken.hosts);
    },

    release: (hosts) => done('POST', 'claims/release', { hosts: fold(hosts) }),

    async markRead() {
      const answer = await sendJson('PUT', 'me/last-visit');
      const visit = (await bodyOf<{ last_visit?: unknown } | null>(answer))?.last_visit;
      const at = typeof visit === 'string' ? Date.parse(visit) : NaN;
      if (Number.isNaN(at)) throw new Error(`BBUI answered ${answer.status}`);
      return at;
    },

    reportFirstSeen: (at, keys) =>
      done('PUT', 'first-seen', { at: time(at), keys: keysToSend(keys) }),
  };
}
