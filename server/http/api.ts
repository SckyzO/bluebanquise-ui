// The routes of BBUI's API, v1: what each asks of the store, and its answer. The login, the level
// and the audit line's print are the handler's (live.ts).
import { JOURNAL_CHIPS, type JournalChip } from '../../src/data/journalKinds';
import type { JournalQuery } from '../../src/data/model';
import { expand, expandBounded, fold, NodesetError } from '../../src/data/nodeset';
import type { PlanInput, PlanKind } from '../../src/data/plans';
import type { ActionRecord } from '../../src/data/runAction';
import {
  FIRST_SEEN_KEY_BYTES,
  FIRST_SEEN_KEY_MAX,
  FIRST_SEEN_MAX_KEYS,
  isFirstSeenKey,
} from '../../src/data/validate';
import type { BbuiLogbookEntry, BbuiNote } from '../../src/data/wire';
import { iso, planToWire } from '../../src/store/board';
import { ENTRY_ID, type StoreEntry } from '../../src/store/entries';
import { StoreError, type RefusalKind } from '../../src/store/errors';
import type { EndedKey } from '../../src/store/firstSeen';
import { dueStep, PLAN_ID, type StorePlan } from '../../src/store/plans';
import { entryToWire } from '../../src/store/reads';
import type { AuditFields } from '../auth/audit';
import type { Level } from '../auth/users';
import { CommitUnknown, Outage, type Database } from '../db/database';
import type { WorkerRow } from '../db/repository';
import { NoInventory, type Inventory } from '../store/inventory';
import { NoWorker, type Caller, type ServerStore } from '../store/store';
import { isHeld } from '../worker/lease';
import type { Worker } from '../worker/worker';
import { BadBody } from './body';
import { opaqueTags } from './pages';

export type ApiRequest = {
  who: Caller;
  /** Without its question mark. */
  query: string;
  ifNoneMatch: string | undefined;
  /** Reads the JSON of the body. Rejects with a `BadBody`. */
  body(): Promise<unknown>;
};

export type ApiAnswer = {
  status: number;
  /** Absent for an answer that has none. */
  body?: unknown;
  headers?: Record<string, string>;
  /** What a write did, or lost. Never a text: an id and a length. */
  audit?: Pick<AuditFields, 'action' | 'hosts' | 'result' | 'message'>;
  /** What is left to do before the answer goes, once the audit line is printed. */
  after?: () => Promise<void>;
};

type Run = (request: ApiRequest) => Promise<ApiAnswer>;

/** The path is a route, whose method is not the one asked, or may be run. */
export type ApiMatch = { allow: string } | (Access & { run: Run });

type Access = {
  level: Level | null;
  /** A POST that writes nothing: its body is what it looks for. */
  reads?: boolean;
};

type Deps = {
  store: ServerStore;
  inventory: Inventory;
  lastVisit(user: string): Promise<number | null>;
  /** What `/status` answers, but for the worker. */
  status: { version: string; schema: number; engine: Database['engine'] };
  /** null on a site with no service account. */
  worker: Pick<Worker, 'state' | 'wake'> | null;
  /** The times without a worker that end at `at` or later. */
  gapsSince(at: number): Promise<readonly unknown[]>;
  /** The lease of the worker, as the servers of the database share it. */
  workerRow(): Promise<WorkerRow>;
  now(): number;
};

type Method = 'GET' | 'POST' | 'PUT';
/** `name` is the host or the id of the path, empty for a path with none. */
type Route = Access & { run(request: ApiRequest, name: string): Promise<ApiAnswer> };

const PREFIX = '/api/v1';
/** A path with a host, an entry's id or a plan's in it, `<name>` in the routes. */
const NAMED_PATH = /^\/(hosts|entries|plans)\/([^/]+)(\/[^/]+)?$/;

const PAGE = 50;
const MAX_PAGE = 200;

const invalid = (message: string) => new StoreError('invalid', message);

// ─── What a request says ─────────────────────────────────────────────────────────

/** The name in a path, or null when it cannot be one. */
function nameOf(segment: string): string | null {
  try {
    const name = decodeURIComponent(segment);
    return /[/\p{Cc}]/u.test(name) ? null : name;
  } catch {
    return null;
  }
}

// With its zone: without one, it would be read in the server's.
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

/** Whether the day exists: `Date.parse` reads 30 February as 2 March. */
function isDay(day: string): boolean {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(midnight) && iso(midnight).startsWith(day);
}

function timeOf(text: string, name: string): number {
  const at = TIME.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(at) || !isDay(text.slice(0, 10))) {
    throw invalid(`"${name}" is not a time in ISO 8601, as 2026-12-24T09:30:00Z.`);
  }
  return at;
}

/** The most brackets in one element of a body's node set. `fold` writes one at most. */
const MAX_BRACKETS = 16;

/** The most characters of its names, all together: what a body could hold with each one written. */
const MAX_NAMES_CHARS = 1_000_000;

/**
 * `expand` for a body, which may hold 1 MiB. Its limits are those of one element, and a request must
 * not fill the memory: each bracket copies the names of its element, and long names add up from one
 * element to the next.
 */
function expandBody(text: string): string[] {
  let brackets = 0;
  let isInside = false;
  for (const ch of text) {
    if (ch === '[') {
      isInside = true;
      brackets++;
      if (brackets > MAX_BRACKETS) {
        throw new NodesetError(`An element of a node set has at most ${MAX_BRACKETS} brackets`);
      }
    } else if (ch === ']') {
      isInside = false;
    } else if (ch === ',' && !isInside) {
      brackets = 0;
    }
  }
  const names = expand(text);
  // Before anything reads a name: until then V8 only links the parts of a long one, and a body of
  // 1 MiB holds 30 MB at most. Read, its names take 110 MB.
  if (names.reduce((sum, name) => sum + name.length, 0) > MAX_NAMES_CHARS) {
    throw new NodesetError(
      `The names of a node set are at most ${MAX_NAMES_CHARS} characters in all`
    );
  }
  return names;
}

/** The nodes of a set, none for an empty one: whether that is enough is the store's to say. */
function nodesOf(text: string, read = expandBody): string[] {
  if (text.trim() === '') return [];
  let hosts: string[];
  try {
    hosts = read(text);
  } catch (error) {
    if (error instanceof NodesetError) throw invalid(error.message);
    throw error;
  }
  // PostgreSQL takes no null character, even to look for it.
  if (hosts.some((host) => /\p{Cc}/u.test(host))) {
    throw invalid('A node name cannot hold a control character.');
  }
  return hosts;
}

/** The parameters of a query. */
function paramsOf(query: string) {
  const params = new URLSearchParams(query);
  /** null for one that is absent or empty. */
  const get = (name: string) => params.get(name) || null;
  return {
    get,
    /** One that must be there. */
    need(name: string): string {
      const text = params.get(name);
      if (text === null) throw missing(name);
      return text;
    },
    /** null for one that is absent or empty, NaN for one that is not made of digits. */
    number(name: string): number | null {
      const text = get(name);
      if (text === null) return null;
      return /^\d+$/.test(text) ? Number(text) : NaN;
    },
  };
}

const missing = (name: string) => invalid(`"${name}" is missing.`);

type Fields = Record<string, unknown>;

async function fieldsOf(request: ApiRequest): Promise<Fields> {
  const body = await request.body();
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('The body must be a JSON object.');
  }
  return body as Fields;
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isStringOrNull = (value: unknown): value is string | null =>
  value === null || isString(value);
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

function field<T>(
  fields: Fields,
  name: string,
  is: (value: unknown) => value is T,
  kind: string
): T {
  const value = fields[name];
  if (value === undefined) throw missing(name);
  if (!is(value)) throw invalid(`"${name}" must be ${kind}.`);
  return value;
}

const textIn = (fields: Fields, name: string) => field(fields, name, isString, 'a string');

/** A text that may be null, or left out. */
function optionalText(fields: Fields, name: string): string | null {
  if (fields[name] === undefined) return null;
  return field(fields, name, isStringOrNull, 'a string or null');
}

/** A number that may be null, or left out. */
function optionalNumber(fields: Fields, name: string): number | null {
  const value = fields[name] ?? null;
  if (value !== null && typeof value !== 'number') {
    throw invalid(`"${name}" must be a number or null.`);
  }
  return value;
}

/** The action of a body, field by field: nothing else of it reaches the store. */
function actionOf(fields: Fields): ActionRecord {
  const record: ActionRecord = {
    hosts: nodesOf(textIn(fields, 'hosts')),
    action: textIn(fields, 'action'),
    text: textIn(fields, 'text'),
  };
  if (fields.out_since !== undefined) {
    const outSince = optionalText(fields, 'out_since');
    record.outSince = outSince === null ? null : timeOf(outSince, 'out_since');
  }
  const batches = optionalNumber(fields, 'batches');
  if (batches !== null) record.batches = batches;
  return record;
}

const PLAN_KINDS: readonly unknown[] = ['maintenance', 'drain', 'update'] satisfies PlanKind[];
const isPlanKind = (value: unknown): value is PlanKind => PLAN_KINDS.includes(value);

/** The plan of a body, field by field, as `actionOf`. */
function planOf(fields: Fields): PlanInput {
  const timeIn = (name: string) => timeOf(textIn(fields, name), name);
  return {
    kind: field(fields, 'kind', isPlanKind, 'maintenance, drain or update'),
    hosts: nodesOf(textIn(fields, 'hosts')),
    reason: textIn(fields, 'reason'),
    drainAt: timeIn('drain_at'),
    startsAt: timeIn('starts_at'),
    endsAt: timeIn('ends_at'),
    assignee: textIn(fields, 'assignee'),
  };
}

function needKeys(keys: string[]): void {
  if (keys.length > FIRST_SEEN_MAX_KEYS) {
    throw invalid(`A report has at most ${FIRST_SEEN_MAX_KEYS} keys: this one has ${keys.length}.`);
  }
  if (!keys.every(isFirstSeenKey)) {
    throw invalid(
      `A key is at most ${FIRST_SEEN_KEY_MAX} characters and ${FIRST_SEEN_KEY_BYTES} bytes in UTF-8.`
    );
  }
}

function keysOf(fields: Fields): string[] {
  const keys = field(fields, 'keys', isStrings, 'a list of strings');
  needKeys(keys);
  return keys;
}

type WireEnded = { key: string; at: string };
const isEndedList = (value: unknown): value is WireEnded[] =>
  Array.isArray(value) &&
  value.every((one: Partial<WireEnded> | null) => isString(one?.key) && isString(one.at));

/** The keys that ended. A page opened before BBUI was upgraded says nothing of them. */
function endedOf(fields: Fields): EndedKey[] {
  if (fields.ended === undefined) return [];
  const ended = field(fields, 'ended', isEndedList, 'a list of {"key", "at"}, two strings');
  needKeys(ended.map(({ key }) => key));
  return ended.map(({ key, at }) => ({ key, at: timeOf(at, 'at') }));
}

/** The filters of a request, by name: null for one that filters nothing. */
type Filters = {
  text(name: string): string | null;
  number(name: string): number | null;
};

/** What to look for in the journal, the same in an address and in a body. */
function journalQuery({ text, number }: Filters, read?: typeof expandBody): JournalQuery {
  const integer = (name: string, fallback: number, min: number, max: number, range: string) => {
    const value = number(name) ?? fallback;
    if (Number.isInteger(value) && value >= min && value <= max) return value;
    throw invalid(`"${name}" is a whole number${range}.`);
  };
  const chip = text('chip');
  if (chip !== null && !JOURNAL_CHIPS.includes(chip as JournalChip)) {
    throw invalid(`The chip is one of ${JOURNAL_CHIPS.join(', ')}.`);
  }
  const since = text('since');
  return {
    text: text('q') ?? '',
    chip: chip as JournalChip | null,
    hosts: nodesOf(text('hosts') ?? '', read),
    by: text('by'),
    plan: text('plan'),
    since: since === null ? 0 : timeOf(since, 'since'),
    offset: integer('offset', 0, 0, Number.MAX_SAFE_INTEGER, ', 0 or more'),
    limit: integer('limit', PAGE, 1, MAX_PAGE, ` from 1 to ${MAX_PAGE}`),
  };
}

// ─── What it is answered ─────────────────────────────────────────────────────────

const STATUS: Record<RefusalKind, number> = {
  invalid: 400,
  forbidden: 403,
  unknown: 404,
  conflict: 409,
};

/** The longest sentence of a refusal: it may quote what was sent, which a body makes long. */
const MAX_SENTENCE = 4096;

/** The answer to what a route rejected with, or null for a bug. */
function refusalOf(error: unknown): ApiAnswer | null {
  const say = (status: number, message: string) => {
    const isLong = message.length > MAX_SENTENCE;
    return { status, body: { error: isLong ? `${message.slice(0, MAX_SENTENCE)}…` : message } };
  };
  if (error instanceof StoreError) return say(STATUS[error.kind], error.message);
  if (error instanceof BadBody) {
    const answer = say(error.status, error.message);
    // What is left of the body may be long: the connection closes rather than wait for its end.
    return error.status === 413 ? { ...answer, headers: { Connection: 'close' } } : answer;
  }
  if (error instanceof NoInventory || error instanceof NoWorker) return say(503, error.message);
  if (error instanceof Outage) {
    return say(503, "BBUI's database does not answer. Try again later.");
  }
  if (error instanceof CommitUnknown) {
    const sentence = 'The database did not confirm the write. Check before you try again.';
    // The one 503 after which the write may be there: a program must not take it for a no.
    return { status: 503, body: { error: sentence, unconfirmed: true } };
  }
  return null;
}

// Characters as the checks count them, not UTF-16 units.
function lengthOf(text: string): string {
  const { length } = [...text];
  return `${length} character${length === 1 ? '' : 's'}`;
}

function noteOf(entry: StoreEntry): BbuiNote {
  const { id, hosts, text, redacted, author, created_at } = entryToWire(entry);
  return { id, hosts, text, redacted, author, created_at };
}

function logbookOf(entry: StoreEntry): BbuiLogbookEntry {
  const { id, text, redacted, part, serial, ticket, author, created_at } = entryToWire(entry);
  return { id, text, redacted, part, serial, ticket, author, created_at };
}

const GAPS_SHOWN_MS = 7 * 24 * 3_600_000;

/** Whether `If-None-Match` has the tag. Apache's mod_deflate gives it back with `-gzip` at its end. */
const hasTag = (header: string | undefined, etag: string): boolean =>
  opaqueTags(header).some((tag) => tag.replace(/-gzip"$/, '"') === etag);

export function createApi(deps: Deps): {
  /** What answers `rel`, the path under the base, or null when it is no route. */
  match(method: string, rel: string): ApiMatch | null;
} {
  const { store, inventory, lastVisit, status, worker, now } = deps;
  /**
   * The hosts of a line about a write that was lost. The store checks them as it writes, so these
   * may be anything that was typed: only the names the cluster has are given, the others counted.
   */
  async function namedOf(who: Caller, sent: readonly string[]) {
    const names = [...new Set(sent)];
    if (names.length === 0) return { hosts: '', others: '' };
    const count = (n: number) => `, ${n} name${n === 1 ? '' : 's'} not`;
    let known: (host: string) => boolean;
    try {
      known = await inventory.knows(names, who.authorization);
    } catch (error) {
      if (!(error instanceof NoInventory)) throw error;
      return { hosts: '', others: `${count(names.length)} checked` };
    }
    const kept = names.filter(known);
    const left = names.length - kept.length;
    return { hosts: fold(kept), others: left === 0 ? '' : `${count(left)} in the inventory` };
  }

  /**
   * A write of `who` and its audit line, on `hosts` or on those it says it wrote, with no line when
   * its message is null: it wrote nothing. A write the database lost has a line too, which starts
   * with `about`; one that a check refused has none.
   */
  async function audited(
    who: Caller,
    action: string,
    hosts: readonly string[],
    write: () => Promise<{ answer: ApiAnswer; hosts?: readonly string[]; message: string | null }>,
    about = ''
  ): Promise<ApiAnswer> {
    try {
      const { answer, hosts: written = hosts, message } = await write();
      if (message === null) return answer;
      return { ...answer, audit: { action, hosts: fold([...written]), result: 'ok', message } };
    } catch (error) {
      const refusal = refusalOf(error);
      const isUnsure = error instanceof CommitUnknown;
      if (refusal === null || !(isUnsure || error instanceof Outage)) throw error;
      const reason = isUnsure
        ? 'not confirmed, it may have been saved'
        : 'the database does not answer';
      const named = await namedOf(who, hosts);
      const message = about + reason + named.others;
      return { ...refusal, audit: { action, hosts: named.hosts, result: 'failed', message } };
    }
  }

  /** Writes an entry on `hosts`, and gives it as `toBody` makes it. */
  const adding = (
    who: Caller,
    action: string,
    hosts: readonly string[],
    add: () => Promise<StoreEntry>,
    toBody: (entry: StoreEntry) => unknown
  ) =>
    audited(who, action, hosts, async () => {
      const entry = await add();
      const message = `${entry.id}, ${lengthOf(entry.text)}`;
      return { answer: { status: 201, body: toBody(entry) }, message };
    });

  async function me({ who: { user, role } }: ApiRequest): Promise<ApiAnswer> {
    let visit: number | null;
    try {
      visit = await lastVisit(user);
    } catch {
      // The pages need the user and the level, not the database. The repository has logged why.
      return { status: 200, body: { user, role } };
    }
    return { status: 200, body: { user, role, last_visit: visit === null ? null : iso(visit) } };
  }

  async function board({ who, query, ifNoneMatch }: ApiRequest): Promise<ApiAnswer> {
    const today = timeOf(paramsOf(query).need('today'), 'today');
    // Before the board is read: its windows slide with the clock, and a tag newer than its board
    // would make the page keep it a minute too long.
    const minute = Math.floor(now() / 60_000);
    const tag = (revision: number) =>
      `"${revision}-${iso(today)}-${encodeURIComponent(who.user)}-${who.role}-${minute}"`;
    if (ifNoneMatch !== undefined) {
      const current = tag(await store.revision());
      if (hasTag(ifNoneMatch, current)) return { status: 304, headers: { ETag: current } };
    }
    const body = await store.board(who, today);
    return { status: 200, body, headers: { ETag: tag(body.revision) } };
  }

  // For scripts: an address holds a short node set only.
  async function journal({ who, query }: ApiRequest): Promise<ApiAnswer> {
    const { get, number } = paramsOf(query);
    const asked = journalQuery({ text: get, number }, expandBounded);
    return { status: 200, body: await store.journal(who, asked) };
  }

  async function searchJournal(request: ApiRequest): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const asked = journalQuery({
      text: (name) => optionalText(fields, name) || null,
      number: (name) => optionalNumber(fields, name),
    });
    return { status: 200, body: await store.journal(request.who, asked) };
  }

  async function searchThread(request: ApiRequest): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const hosts = nodesOf(textIn(fields, 'hosts'));
    const since = timeOf(textIn(fields, 'since'), 'since');
    return { status: 200, body: await store.thread(request.who, hosts, since) };
  }

  async function searchRecords(request: ApiRequest): Promise<ApiAnswer> {
    const hosts = nodesOf(textIn(await fieldsOf(request), 'hosts'));
    return { status: 200, body: await store.records(request.who, hosts) };
  }

  async function addNote(request: ApiRequest): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const hosts = nodesOf(textIn(fields, 'hosts'));
    const text = textIn(fields, 'text');
    return adding(
      request.who,
      'note.add',
      hosts,
      () => store.addNote(request.who, hosts, text),
      noteOf
    );
  }

  async function addLogbookEntry(request: ApiRequest, host: string): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const entry = {
      text: textIn(fields, 'text'),
      part: optionalText(fields, 'part'),
      serial: optionalText(fields, 'serial'),
      ticket: optionalText(fields, 'ticket'),
    };
    const add = () => store.addLogbookEntry(request.who, host, entry);
    return adding(request.who, 'logbook.add', [host], add, logbookOf);
  }

  async function recordAction(request: ApiRequest): Promise<ApiAnswer> {
    const record = actionOf(await fieldsOf(request));
    const add = () => store.recordAction(request.who, record);
    return adding(request.who, 'journal.add', record.hosts, add, entryToWire);
  }

  async function removeText(request: ApiRequest, id: string): Promise<ApiAnswer> {
    const reason = textIn(await fieldsOf(request), 'reason');
    const remove = async () => {
      const entry = await store.removeText(request.who, id, reason);
      const body = entry.kind === 'note' ? noteOf(entry) : logbookOf(entry);
      const message = `${entry.id}, ${lengthOf(entry.removed?.reason ?? '')}`;
      const answer = { status: 200, body, after: () => store.forgetRemoved() };
      return { answer, hosts: entry.hosts, message };
    };
    // A path may hold anything that was typed.
    return audited(request.who, 'entry.redact', [], remove, ENTRY_ID.test(id) ? `${id}, ` : '');
  }

  async function claim(request: ApiRequest): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const hosts = nodesOf(textIn(fields, 'hosts'));
    const takeOver = field(fields, 'take_over', isBoolean, 'true or false');
    const action = takeOver ? 'claim.take-over' : 'claim.take';
    return audited(request.who, action, hosts, async () => {
      const taken = await store.claim(request.who, hosts, takeOver);
      // Nothing was left to take.
      if (taken === null) return { answer: { status: 200, body: null }, message: null };
      const { id, by, since } = taken;
      const body = { id, hosts: fold(taken.hosts), user: by, since: iso(since) };
      return { answer: { status: 200, body }, hosts: taken.hosts, message: id };
    });
  }

  async function release(request: ApiRequest): Promise<ApiAnswer> {
    const hosts = nodesOf(textIn(await fieldsOf(request), 'hosts'));
    return audited(request.who, 'claim.release', hosts, async () => ({
      answer: { status: 204 },
      hosts: await store.release(request.who, hosts),
      message: '',
    }));
  }

  /** Gives the plan. What is due now is done now: the worker's next tick may be 10 s away. */
  function planned(status: number, plan: StorePlan): ApiAnswer {
    const answer = { status, body: planToWire(plan, true) };
    const isDue = plan.returning || dueStep(plan, now()) !== null;
    return worker !== null && isDue ? { ...answer, after: async () => worker.wake() } : answer;
  }

  async function addPlan(request: ApiRequest): Promise<ApiAnswer> {
    const input = planOf(await fieldsOf(request));
    return audited(request.who, 'plan.add', input.hosts, async () => {
      const plan = await store.plan(request.who, input);
      const message = `${plan.id}, ${lengthOf(plan.reason)}`;
      return { answer: planned(201, plan), hosts: plan.hosts, message };
    });
  }

  /** A change to the plan `id`, whose line has the length of the reason when it takes one. */
  const changing = (
    who: Caller,
    action: string,
    id: string,
    change: () => Promise<StorePlan>,
    reason?: string
  ) =>
    audited(
      who,
      action,
      [],
      async () => {
        const plan = await change();
        const length = reason === undefined ? '' : `, ${lengthOf(reason.trim())}`;
        return { answer: planned(200, plan), hosts: plan.hosts, message: plan.id + length };
      },
      // A path may hold anything that was typed.
      PLAN_ID.test(id) ? `${id}, ` : ''
    );

  async function cancelPlan(request: ApiRequest, id: string): Promise<ApiAnswer> {
    const reason = textIn(await fieldsOf(request), 'reason');
    const cancel = () => store.cancelPlan(request.who, id, reason);
    return changing(request.who, 'plan.cancel', id, cancel, reason);
  }

  async function endPlan(request: ApiRequest, id: string): Promise<ApiAnswer> {
    const reason = textIn(await fieldsOf(request), 'reason');
    const end = () => store.endPlan(request.who, id, reason);
    return changing(request.who, 'plan.end', id, end, reason);
  }

  const startPlan = ({ who }: ApiRequest, id: string) =>
    changing(who, 'plan.start', id, () => store.startPlan(who, id));

  const markRead = ({ who }: ApiRequest) =>
    audited(who, 'visit.mark', [], async () => ({
      answer: { status: 200, body: { last_visit: iso(await store.markRead(who)) } },
      message: '',
    }));

  // No audit line: every open page reports.
  async function reportFirstSeen(request: ApiRequest): Promise<ApiAnswer> {
    const fields = await fieldsOf(request);
    const at = timeOf(textIn(fields, 'at'), 'at');
    const heldOnly =
      fields.held_only !== undefined && field(fields, 'held_only', isBoolean, 'true or false');
    await store.reportFirstSeen(request.who, at, keysOf(fields), endedOf(fields), heldOnly);
    return { status: 204 };
  }

  /**
   * What the database says of the worker, on this server or on another. null when it does not
   * answer: the rest of the status says what it can.
   */
  async function readWorker(): Promise<{ gaps: number; running: boolean } | null> {
    try {
      const [gaps, row] = await Promise.all([
        deps.gapsSince(now() - GAPS_SHOWN_MS),
        deps.workerRow(),
      ]);
      return { gaps: gaps.length, running: isHeld(row, now()) };
    } catch (error) {
      if (error instanceof Outage) return null;
      throw error;
    }
  }

  async function workerStatus() {
    if (worker === null) return null;
    const { leader, lastTick, fault } = worker.state();
    const read = await readWorker();
    return {
      running: read?.running ?? null,
      leader,
      last_tick: lastTick === null ? null : iso(lastTick),
      gaps_7d: read?.gaps ?? null,
      fault: fault?.why ?? null,
      fault_since: fault === null ? null : iso(fault.since),
    };
  }

  const open = (run: Route['run']): Route => ({ level: null, run });
  const operator = (run: Route['run']): Route => ({ level: 'operator', run });
  const admin = (run: Route['run']): Route => ({ level: 'admin', run });
  const search = (run: Route['run']): Route => ({ level: 'operator', reads: true, run });
  const routes = new Map<string, Partial<Record<Method, Route>>>([
    ['/me', { GET: open(me) }],
    [
      '/status',
      {
        GET: open(async () => ({ status: 200, body: { ...status, worker: await workerStatus() } })),
      },
    ],
    ['/board', { GET: open(board) }],
    [
      '/hosts/<name>',
      {
        GET: open(async ({ who }, host) => ({ status: 200, body: await store.host(who, host) })),
      },
    ],
    ['/journal', { GET: operator(journal), POST: operator(recordAction) }],
    ['/journal/search', { POST: search(searchJournal) }],
    ['/thread/search', { POST: search(searchThread) }],
    ['/records/search', { POST: search(searchRecords) }],
    ['/notes', { POST: operator(addNote) }],
    ['/hosts/<name>/logbook', { POST: operator(addLogbookEntry) }],
    ['/entries/<name>/redact', { POST: admin(removeText) }],
    ['/claims', { PUT: operator(claim) }],
    ['/claims/release', { POST: operator(release) }],
    ['/me/last-visit', { PUT: open(markRead) }],
    ['/first-seen', { PUT: operator(reportFirstSeen) }],
    ['/plans', { POST: operator(addPlan) }],
    ['/plans/<name>/cancel', { POST: operator(cancelPlan) }],
    ['/plans/<name>/end', { POST: operator(endPlan) }],
    ['/plans/<name>/start', { POST: operator(startPlan) }],
  ]);

  return {
    match(method, rel) {
      if (!rel.startsWith(PREFIX)) return null;
      const path = rel.slice(PREFIX.length);
      const [, list, segment, rest = ''] = NAMED_PATH.exec(path) ?? [];
      const name = segment === undefined ? '' : nameOf(segment);
      if (name === null) return null;
      const methods = routes.get(segment === undefined ? path : `/${list}/<name>${rest}`);
      if (methods === undefined) return null;
      const route = methods[(method === 'HEAD' ? 'GET' : method) as Method];
      if (route === undefined) {
        const allowed = Object.keys(methods).flatMap((m) => (m === 'GET' ? ['GET', 'HEAD'] : [m]));
        return { allow: allowed.join(', ') };
      }
      const run: Run = async (request) => {
        try {
          return await route.run(request, name);
        } catch (error) {
          const refusal = refusalOf(error);
          if (refusal === null) throw error;
          return refusal;
        }
      };
      return { level: route.level, reads: route.reads, run };
    },
  };
}
