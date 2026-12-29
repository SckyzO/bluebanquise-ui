import { expand, fold } from '../../src/data/nodeset';
import type { StoreClaim } from '../../src/store/claims';
import { ENTRY_ID, ENTRY_PREFIX, type StoreEntry } from '../../src/store/entries';
import { Outage, type Database, type Row, type Statements, type Value } from './database';

/**
 * The rows of one statement. SQLite takes 32,766 parameters, but its driver looks for each by name,
 * among them all, and the whole server waits: the threads of 20,000 hosts take 1.4 s in one query,
 * 0.12 s in parts of 1000.
 */
const MAX_ROWS = 1000;

const CLAIM_PREFIX = 'c-';

const ENTRY_COLUMNS =
  'kind, hosts, action, text, part, serial, ticket, out_since, batches, author, created_at';
const READ_COLUMNS = `id, ${ENTRY_COLUMNS}, redacted_by, redacted_at, redacted_reason`;

/** What a page reports of an issue, ms: when it was first seen, and when it was last sent. */
export type FirstSeen = Map<string, { at: number; lastSent: number }>;

/** The server that does the store's own work, null for none, and its last heartbeat, ms. */
export type WorkerRow = { holder: string | null; heartbeatAt: number | null };

/** A time without a worker, ms. */
export type Gap = { from: number; to: number };

/** The rows as the store's rules read them. The entries come newest first. */
export type Reads = {
  /** Goes up by one with each write that changes something. */
  revision(): Promise<number>;
  /** The user's last "Mark as read", ms, or null. */
  lastVisit(user: string): Promise<number | null>;
  /** The entries written at `from` or later, and before `to`. */
  entriesSince(from: number, to?: number): Promise<StoreEntry[]>;
  /** The entries written at `from` or later on one of the hosts, a node set at most. */
  entriesOn(hosts: readonly string[], from?: number): Promise<StoreEntry[]>;
  /** The entry with this id, undefined when there is none. */
  entry(id: string): Promise<StoreEntry | undefined>;
  /** Whether an entry has had its text removed. */
  hasRemovedText(): Promise<boolean>;
  claims(): Promise<StoreClaim[]>;
  firstSeen(): Promise<FirstSeen>;
  worker(): Promise<WorkerRow>;
  /** The gaps that end at `at` or later, oldest first. */
  gapsSince(at: number): Promise<Gap[]>;
};

/** The writes: `Repository.write` alone gives them. */
export type Writes = {
  moveRevision(): Promise<void>;
  /** Marks the board as read by the user at this time. */
  setLastVisit(user: string, at: number): Promise<void>;
  addEntry(entry: Omit<StoreEntry, 'id'>): Promise<StoreEntry>;
  /** Empties the text of an entry there is, and keeps who removed it, when and why. */
  removeText(id: string, removed: NonNullable<StoreEntry['removed']>): Promise<void>;
  addClaim(claim: Omit<StoreClaim, 'id'>): Promise<StoreClaim>;
  /** Takes the hosts out of their claims, and deletes the claims of `ended`, which hold no other. */
  leaveClaims(hosts: readonly string[], ended: readonly StoreClaim[]): Promise<void>;
  /** Adds the keys, first seen at `at`. A key already there keeps its time, and was sent `now`. */
  sendFirstSeen(keys: readonly string[], at: number, now: number): Promise<void>;
  dropFirstSeen(keys: readonly string[]): Promise<void>;
  setWorker(holder: string | null, heartbeatAt: number | null): Promise<void>;
  addGap(gap: Gap): Promise<void>;
};

export type Repository = Reads & {
  /** Rejects when the database does not answer. */
  check(): Promise<void>;
  /** `Database.write`, on the rows: `work` awaits nothing but them. */
  write<T>(work: (rows: Reads & Writes) => Promise<T>): Promise<T>;
  /** `Database.forgetOverwritten`: after a removal, once it is committed. */
  forgetOverwritten(): Promise<void>;
};

/** `$2, $3, $4` for 3 values from the second one on. */
const places = (values: readonly unknown[], first = 1) =>
  values.map((_, index) => `$${index + first}`).join(', ');

/** Runs `statement` on the values, each once, in parts of `MAX_ROWS`. */
async function inParts<V extends string | number>(
  values: readonly V[],
  statement: (part: V[]) => Promise<unknown>
): Promise<void> {
  const once = [...new Set(values)];
  for (let from = 0; from < once.length; from += MAX_ROWS) {
    await statement(once.slice(from, from + MAX_ROWS));
  }
}

type EntryRow = Pick<StoreEntry, 'kind' | 'action' | 'text' | 'part' | 'serial' | 'ticket'> & {
  id: number;
  hosts: string;
  out_since: number | null;
  batches: number | null;
  author: string;
  created_at: number;
  redacted_by: string | null;
  redacted_at: number;
  redacted_reason: string;
};

function toEntry(row: Row): StoreEntry {
  // Field by field: a rest pattern takes twice the time, on the 20,000 rows of a journal.
  const e = row as EntryRow;
  const entry: StoreEntry = {
    id: `${ENTRY_PREFIX[e.kind]}-${e.id}`,
    kind: e.kind,
    hosts: e.hosts === '' ? [] : expand(e.hosts),
    action: e.action,
    text: e.text,
    part: e.part,
    serial: e.serial,
    ticket: e.ticket,
    by: e.author,
    at: e.created_at,
    outSince: e.out_since,
  };
  if (e.batches !== null) entry.batches = e.batches;
  if (e.redacted_by !== null) {
    entry.removed = { by: e.redacted_by, at: e.redacted_at, reason: e.redacted_reason };
  }
  return entry;
}

function reads(query: Statements['query']): Reads {
  return {
    async revision() {
      const [row] = await query('SELECT value FROM revision');
      return row!.value as number;
    },
    async lastVisit(user) {
      const [row] = await query('SELECT last_visit FROM users WHERE name = $1', [user]);
      return (row?.last_visit ?? null) as number | null;
    },
    async entriesSince(from, to = Number.MAX_SAFE_INTEGER) {
      const rows = await query(
        `SELECT ${READ_COLUMNS} FROM entries
         WHERE created_at >= $1 AND created_at < $2
         ORDER BY created_at DESC, id DESC`,
        [from, to]
      );
      return rows.map(toEntry);
    },
    async entriesOn(hosts, from = Number.MIN_SAFE_INTEGER) {
      // No row holds a null character, and PostgreSQL refuses a value with one.
      const askable = hosts.filter((host) => !host.includes('\0'));
      // Several parts may find an entry. One copy stays, the one read last: its text may have been
      // removed since the first.
      const rows = new Map<number, Row>();
      await inParts(askable, async (part) => {
        // MATERIALIZED: without it, PostgreSQL may look for the 1000 hosts again for each entry,
        // which takes seconds, with its statistics up to date or not.
        const found = await query(
          `WITH found AS MATERIALIZED (
             SELECT DISTINCT entry_id FROM entry_hosts WHERE host IN (${places(part, 2)})
           )
           SELECT ${READ_COLUMNS} FROM entries
           WHERE created_at >= $1 AND id IN (SELECT entry_id FROM found)`,
          [from, ...part]
        );
        for (const row of found) rows.set(row.id as number, row);
      });
      return [...rows]
        .sort(
          ([idA, a], [idB, b]) => (b.created_at as number) - (a.created_at as number) || idB - idA
        )
        .map(([, row]) => toEntry(row));
    },
    async entry(id) {
      const number = ENTRY_ID.exec(id)?.[1];
      if (number === undefined) return undefined;
      const [row] = await query(`SELECT ${READ_COLUMNS} FROM entries WHERE id = $1`, [
        Number(number),
      ]);
      const entry = row && toEntry(row);
      // Its number alone is the key: the id asked may have another kind's letter.
      return entry?.id === id ? entry : undefined;
    },
    async hasRemovedText() {
      const rows = await query('SELECT id FROM entries WHERE redacted_by IS NOT NULL LIMIT 1');
      return rows.length > 0;
    },
    async claims() {
      const rows = await query(
        `SELECT id, author, since, host FROM claims JOIN claim_hosts ON claim_id = id
         ORDER BY id, host`
      );
      const claims = new Map<Value, StoreClaim>();
      for (const row of rows) {
        const { id, author, since, host } = row as {
          id: number;
          author: string;
          since: number;
          host: string;
        };
        const claim = claims.get(id);
        if (claim) claim.hosts.push(host);
        else claims.set(id, { id: `${CLAIM_PREFIX}${id}`, hosts: [host], by: author, since });
      }
      return [...claims.values()];
    },
    async firstSeen() {
      const rows = await query('SELECT key, at, last_sent_at FROM first_seen');
      return new Map(
        rows.map((row) => [
          row.key as string,
          { at: row.at as number, lastSent: row.last_sent_at as number },
        ])
      );
    },
    async worker() {
      const [row] = await query('SELECT holder, heartbeat_at FROM worker');
      return {
        holder: row!.holder as string | null,
        heartbeatAt: row!.heartbeat_at as number | null,
      };
    },
    async gapsSince(at) {
      const rows = await query(
        'SELECT started_at, ended_at FROM gaps WHERE ended_at >= $1 ORDER BY id',
        [at]
      );
      return rows.map((row) => ({ from: row.started_at as number, to: row.ended_at as number }));
    },
  };
}

function writes(query: Statements['query']): Writes {
  return {
    async moveRevision() {
      await query('UPDATE revision SET value = value + 1');
    },
    async setLastVisit(user, at) {
      await query(
        `INSERT INTO users (name, last_visit) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET last_visit = excluded.last_visit`,
        [user, at]
      );
    },
    async addEntry(entry) {
      const values = [
        entry.kind,
        fold(entry.hosts),
        entry.action,
        entry.text,
        entry.part,
        entry.serial,
        entry.ticket,
        entry.outSince ?? null,
        entry.batches ?? null,
        entry.by,
        entry.at,
      ];
      const [row] = await query(
        `INSERT INTO entries (${ENTRY_COLUMNS}) VALUES (${places(values)}) RETURNING id`,
        values
      );
      const id = row!.id!;
      await inParts(entry.hosts, (hosts) =>
        query(
          `INSERT INTO entry_hosts (entry_id, host)
           VALUES ${hosts.map((_, index) => `($1, $${index + 2})`).join(', ')}`,
          [id, ...hosts]
        )
      );
      return { ...entry, id: `${ENTRY_PREFIX[entry.kind]}-${id}` };
    },
    async removeText(id, { by, at, reason }) {
      await query(
        `UPDATE entries SET text = '', redacted_by = $1, redacted_at = $2, redacted_reason = $3
         WHERE id = $4`,
        [by, at, reason, Number(ENTRY_ID.exec(id)![1])]
      );
    },
    async addClaim(claim) {
      const [row] = await query('INSERT INTO claims (author, since) VALUES ($1, $2) RETURNING id', [
        claim.by,
        claim.since,
      ]);
      const id = row!.id!;
      await inParts(claim.hosts, (hosts) =>
        query(
          `INSERT INTO claim_hosts (claim_id, host)
           VALUES ${hosts.map((_, index) => `($1, $${index + 2})`).join(', ')}`,
          [id, ...hosts]
        )
      );
      return { ...claim, id: `${CLAIM_PREFIX}${id}` };
    },
    async leaveClaims(hosts, ended) {
      await inParts(hosts, (part) =>
        query(`DELETE FROM claim_hosts WHERE host IN (${places(part)})`, part)
      );
      const ids = ended.map(({ id }) => Number(id.slice(CLAIM_PREFIX.length)));
      await inParts(ids, (part) => query(`DELETE FROM claims WHERE id IN (${places(part)})`, part));
    },
    async sendFirstSeen(keys, at, now) {
      await inParts(keys, (part) =>
        query(
          `INSERT INTO first_seen (at, last_sent_at, key)
           VALUES ${part.map((_, index) => `($1, $2, $${index + 3})`).join(', ')}
           ON CONFLICT (key) DO UPDATE SET last_sent_at = excluded.last_sent_at`,
          [at, now, ...part]
        )
      );
    },
    async dropFirstSeen(keys) {
      await inParts(keys, (part) =>
        query(`DELETE FROM first_seen WHERE key IN (${places(part)})`, part)
      );
    },
    async setWorker(holder, heartbeatAt) {
      await query('UPDATE worker SET holder = $1, heartbeat_at = $2', [holder, heartbeatAt]);
    },
    async addGap({ from, to }) {
      await query('INSERT INTO gaps (started_at, ended_at) VALUES ($1, $2)', [from, to]);
    },
  };
}

/** `log` gets one line when the database stops answering, and one when it answers again. */
export function createRepository(db: Database, log: (line: string) => void): Repository {
  let answers = true;

  /** What `asked` gives. A refusal, or a doubt about a commit, says nothing of the database. */
  async function heard<T>(asked: Promise<T>): Promise<T> {
    let given: T;
    try {
      given = await asked;
    } catch (error) {
      if (error instanceof Outage) {
        if (answers) log(`the database does not answer: ${error.message}`);
        answers = false;
      }
      throw error;
    }
    if (!answers) log('the database answers again');
    answers = true;
    return given;
  }

  const query: Statements['query'] = (sql, params) => heard(db.query(sql, params));
  return {
    ...reads(query),
    async check() {
      // A table of BBUI's: a server that came back without them would answer a bare SELECT 1.
      await query('SELECT version FROM schema_migrations LIMIT 1');
    },
    write: (work) => heard(db.write((tx) => work({ ...reads(tx.query), ...writes(tx.query) }))),
    forgetOverwritten: () => db.forgetOverwritten(),
  };
}
