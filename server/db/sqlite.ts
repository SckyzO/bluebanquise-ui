import { chmodSync, linkSync, lstatSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { oneLine, reason } from '../oneLine';
import {
  DbError,
  Outage,
  perform,
  type Database,
  type Row,
  type Statements,
  type Value,
} from './database';
import { migrate, type OpenOptions, type Session } from './migrations';

const LOCK_WAIT_MS = 5000;
const WAL_RETRY_MS = 50;
/** Once BBUI serves, a wait for a lock blocks every request. */
const BUSY_TIMEOUT_MS = 1000;
/** Between two tries at taking the overwritten bytes out of the files. */
export const FORGET_RETRY_MS = 60_000;
const COPIES_KEPT = 3;
/** The whole database in one step: in several, each write by another connection starts it again. */
const ALL_PAGES = 2 ** 31 - 1;

// SQLite's primary result codes: https://www.sqlite.org/rescode.html
const SQLITE_BUSY = 5;
const SQLITE_READONLY = 8;
const SQLITE_CANTOPEN = 14;
/** ERROR, CONSTRAINT, MISMATCH, MISUSE and RANGE: the statement's fault, and no other code is. */
const REFUSALS = new Set([1, 19, 20, 21, 25]);

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL,
  app_version TEXT NOT NULL
) STRICT`;

/** The primary result code of an error of SQLite, null for any other error. */
function resultCode(error: unknown): number | null {
  const { errcode } = error as { errcode?: number };
  return errcode === undefined ? null : errcode & 0xff;
}

/** Whether to look at the owner of what stands at `path`: a file, or something out of reach. */
function isFileOrHidden(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EACCES';
  }
}

/** An error of SQLite with what to do about it. Any other error stays as it is. */
function explain(error: unknown, path: string): unknown {
  const code = resultCode(error);
  if (code === null) return error;
  const uid = process.getuid?.();
  let advice = '';
  if (code === SQLITE_READONLY || (code === SQLITE_CANTOPEN && isFileOrHidden(path))) {
    advice = `. The file and its directory must belong to uid ${uid} and be mounted writable`;
  } else if (code === SQLITE_CANTOPEN) {
    advice = `. Mount a directory that uid ${uid} can write at ${dirname(path)}, or set BBUI_DATABASE_URL`;
  } else if (code === SQLITE_BUSY) {
    advice = '. Another BBUI may be migrating it';
  }
  return new DbError(`cannot open ${path}: ${(error as Error).message}${advice}`);
}

function select(db: DatabaseSync, sql: string, params: Value[] = []): Row[] {
  // node:sqlite binds `$1` by its name, not by its place in a list.
  const named = Object.fromEntries(params.map((value, index) => [`$${index + 1}`, value]));
  return db.prepare(sql).all(named) as Row[];
}

/** `error` as an `Outage`, unless SQLite, or the driver before it, refused the statement. */
function asOutage(error: unknown, db: DatabaseSync): unknown {
  const code = resultCode(error);
  // The driver gives one code, and no SQLite's, for a closed database and for a parameter too many.
  const isOutage = code === null ? !db.isOpen : !REFUSALS.has(code);
  return isOutage ? new Outage(reason(error)) : error;
}

/** Unlike the other statements, this one does not wait for a lock by itself. */
async function switchToWal(db: DatabaseSync, waitMs: number): Promise<void> {
  const deadline = performance.now() + waitMs;
  for (;;) {
    try {
      db.exec('PRAGMA journal_mode = WAL');
      return;
    } catch (error) {
      if (resultCode(error) !== SQLITE_BUSY || performance.now() >= deadline) throw error;
    }
    await sleep(WAL_RETRY_MS);
  }
}

const remove = (...files: string[]) => files.forEach((file) => rmSync(file, { force: true }));
/** SQLite would replay over a new database what it kept beside an older one of the same name. */
const removeBeside = (file: string) => remove(`${file}-wal`, `${file}-shm`);

/** Gives a whole copy its name, in place of whatever had it. */
function replace(partial: string, to: string): void {
  removeBeside(to);
  renameSync(partial, to);
}

const taken = (to: string) => new DbError(`${to} already exists`);

/** A link that leads nowhere is something too. */
const isTaken = (file: string) => lstatSync(file, { throwIfNoEntry: false }) !== undefined;

/** Gives a whole copy its name, unless something has it: a link is refused then, not a rename. */
function createOnly(partial: string, to: string): void {
  if (isTaken(to)) throw taken(to);
  removeBeside(to);
  try {
    linkSync(partial, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken(to);
    // A file system with no hard links, as a CIFS mount can be.
    if (isTaken(to)) throw taken(to);
    renameSync(partial, to);
  }
  remove(partial);
}

/** Copies the last committed state of the database. A file named `to` is always whole. */
async function copyDatabase(path: string, to: string, publish = replace): Promise<void> {
  const partial = `${to}.partial`;
  // SQLite refuses to write over what a killed copy left.
  remove(partial, `${partial}-journal`);
  // A second connection: the one that holds a write transaction cannot be copied from.
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    // Since Node 26.14, `backup` tries a locked database again for ever, at full speed. This read fails
    // at once on one, and its transaction keeps the source readable until the copy is done.
    source.exec('BEGIN');
    source.prepare('PRAGMA schema_version').get();
    await backup(source, partial, { rate: ALL_PAGES });
    chmodSync(partial, statSync(path).mode & 0o777);
    publish(partial, to);
  } catch (error) {
    // After a full disk, SQLite leaves its journal.
    remove(partial, `${partial}-journal`);
    throw error;
  } finally {
    source.close();
  }
}

/** Fails as `openSqlite` would on a path that holds no database, and creates none. */
function checkSource(path: string): void {
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.prepare('PRAGMA schema_version').get();
  } catch (error) {
    throw explain(error, path);
  } finally {
    db?.close();
  }
}

/** Whether both names lead to one file, however they are written. */
function sameFile(one: string, other: string): boolean {
  const [a, b] = [one, other].map((file) => statSync(file, { throwIfNoEntry: false }));
  return a !== undefined && a.dev === b?.dev && a.ino === b.ino;
}

/** Copies the database, in use or not, to a new file: never over one that exists. */
export async function backupSqlite(path: string, to: string): Promise<void> {
  checkSource(path);
  try {
    // Before the copy, which clears `<to>.partial` as what a killed one left.
    if (isTaken(to)) throw taken(to);
    if (sameFile(`${to}.partial`, path)) {
      throw new DbError(`cannot write ${to}: ${to}.partial is the database`);
    }
    await copyDatabase(path, to, createOnly);
  } catch (error) {
    if (error instanceof DbError) throw error;
    // An error of SQLite that is not about opening a file may come from either side.
    const code = resultCode(error);
    const what = code === null || code === SQLITE_CANTOPEN ? 'write' : `copy ${path} to`;
    throw new DbError(`cannot ${what} ${to}: ${(error as Error).message}`);
  }
}

/** The schema the copy holds, then the version that was about to migrate it. */
const copyName = (path: string, schema: number, appVersion: string) =>
  `${basename(path)}.schema-${schema}.before-${appVersion}`;

/** The copies beside the database, the most recent first. */
function listCopies(path: string): { name: string; schema: number; time: number }[] {
  const dir = dirname(path);
  const prefix = `${basename(path)}.schema-`;
  return (
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.startsWith(prefix))
      .flatMap(({ name }) => {
        // Only our own copies: somebody may keep a file of theirs under the same prefix.
        const [, schema] =
          /^(\d+)\.before-\d+\.\d+\.\d+(-[\w.-]+)?$/.exec(name.slice(prefix.length)) ?? [];
        // What a killed copy left, and SQLite's files beside a copy, would pass as a pre-release.
        if (!schema || /(\.partial|-wal|-shm|-journal)$/.test(name)) return [];
        return [{ name, schema: Number(schema), time: statSync(join(dir, name)).mtimeMs }];
      })
      // By schema, then version, when the clock is too coarse to tell two copies apart.
      .sort((a, b) => b.time - a.time || b.name.localeCompare(a.name, 'en', { numeric: true }))
  );
}

/** Removes the oldest copies. `latest` stays, even if the clock was set back. */
function removeOldCopies(path: string, latest: string): void {
  const others = listCopies(path).filter(({ name }) => name !== latest);
  for (const { name } of others.slice(COPIES_KEPT - 1)) rmSync(join(dirname(path), name));
}

function createSession(db: DatabaseSync, path: string, appVersion: string): Session {
  return {
    run: async (sql) => db.exec(sql),
    query: async (sql, params) => select(db, sql, params),
    copy: async (from) => {
      const name = copyName(path, from, appVersion);
      try {
        await copyDatabase(path, join(dirname(path), name));
        removeOldCopies(path, name);
      } catch (error) {
        throw new DbError(`cannot copy ${path} to ${name}: ${oneLine(error)}`);
      }
      return name;
    },
    goBack: (schema) => {
      try {
        const latest = listCopies(path).find((copy) => copy.schema <= schema);
        return latest ? `restore ${latest.name}` : '';
      } catch (error) {
        // The refusal matters more than the name of a copy.
        return `restore a copy (cannot list ${dirname(path)}: ${oneLine(error)})`;
      }
    },
  };
}

/** Runs what it is given one after the other: the connection has one transaction at a time. */
function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => T | Promise<T>): Promise<T> => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}

/** Moves the WAL into the database and empties it. Gives why it could not, null once it has. */
function emptyWal(db: DatabaseSync): string | null {
  try {
    const [row] = select(db, 'PRAGMA wal_checkpoint(TRUNCATE)');
    return row?.busy === 0 ? null : 'another program reads the database';
  } catch (error) {
    return reason(error);
  }
}

/** Writes the whole database again, from the rows there are. Gives why it could not, or null. */
function rewrite(db: DatabaseSync): string | null {
  try {
    db.exec('VACUUM');
    return null;
  } catch (error) {
    return reason(error);
  }
}

/**
 * Takes the bytes of what was overwritten out of the database and its WAL. Gives why it could not,
 * null once it has. `secure_delete` would not do: it leaves some in the free space of a page. The
 * order matters: a VACUUM on a WAL that a reader holds would add a copy of the database to it at
 * each try, and one that fills the disk would keep it full without the checkpoint that follows.
 */
function dropOverwritten(db: DatabaseSync): string | null {
  // The server answers nobody meanwhile, so nothing here waits for a lock. In a file, the working
  // copy of VACUUM would put the texts in `/tmp`, which may not be writable either.
  db.exec('PRAGMA busy_timeout = 0');
  db.exec('PRAGMA temp_store = MEMORY');
  try {
    const held = emptyWal(db);
    if (held !== null) return held;
    const failed = rewrite(db);
    const heldAgain = emptyWal(db);
    return failed ?? heldAgain;
  } finally {
    db.exec('PRAGMA temp_store = DEFAULT');
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  }
}

/** The database once it is open, its statements and its writes in one queue. */
function serve(
  db: DatabaseSync,
  path: string,
  log: (line: string) => void
): Pick<Database, 'query' | 'write' | 'forgetOverwritten' | 'close'> {
  const inTurn = createQueue();
  /** Set while overwritten bytes are held back in the files: the next try. */
  let retry: NodeJS.Timeout | null = null;
  const run = <T>(statement: () => T): T => {
    try {
      return statement();
    } catch (error) {
      throw asOutage(error, db);
    }
  };
  async function transact<T>(work: (tx: Statements) => Promise<T>): Promise<T> {
    run(() => db.exec('BEGIN IMMEDIATE'));
    try {
      const result = await perform(async (sql, params) => run(() => select(db, sql, params)), work);
      run(() => db.exec('COMMIT'));
      return result;
    } catch (error) {
      try {
        // SQLite has already rolled back after some errors, a full disk among them.
        if (db.isTransaction) db.exec('ROLLBACK');
      } catch {
        // What went wrong first says more.
      }
      throw error;
    }
  }
  function stopRetrying(): void {
    if (retry) clearTimeout(retry);
    retry = null;
  }
  function forget(): void {
    // The start that follows does it.
    if (!db.isOpen) return;
    const wasHeldBack = retry !== null;
    stopRetrying();
    let cause: string | null;
    try {
      cause = dropOverwritten(db);
    } catch (error) {
      cause = reason(error);
    }
    const files = [basename(path), `${basename(path)}-wal`] as const;
    if (cause === null) {
      if (wasHeldBack) log(`the removed texts have left ${files.join(' and ')}`);
      return;
    }
    retry = setTimeout(() => void inTurn(forget), FORGET_RETRY_MS).unref();
    if (wasHeldBack) return;
    log(
      `a removed text may still be in ${files.join(' or ')}: ${cause}. BBUI tries again every minute`
    );
  }
  return {
    query: (sql, params) => inTurn(() => run(() => select(db, sql, params))),
    write: (work) => inTurn(() => transact(work)),
    forgetOverwritten: () => inTurn(forget),
    close: () =>
      inTurn(() => {
        stopRetrying();
        db.close();
      }),
  };
}

/** Refuses a row that refers to none: nothing checked them while the migrations ran. */
function refuseOrphans(db: DatabaseSync, path: string): void {
  const [orphan] = select(db, 'PRAGMA foreign_key_check');
  if (!orphan) return;
  throw new DbError(
    `cannot open ${path}: a row of ${orphan.table} refers to a row of ${orphan.parent} that does not exist`
  );
}

type SqliteOptions = OpenOptions & { log(line: string): void };

async function prepare(db: DatabaseSync, path: string, options: SqliteOptions): Promise<Database> {
  await switchToWal(db, options.lockWaitMs ?? LOCK_WAIT_MS);
  // To rebuild a table, a migration drops the old one: with the keys on, that deletes the rows that
  // refer to it, or fails. SQLite ignores this inside a transaction.
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  db.exec(MIGRATIONS_TABLE);
  // Nothing reads it. It is a real write at every start, the only way to see that the file is
  // read-only: the statements above pass on one that has the table. Before the migrations, so that
  // such a file is refused with its advice, and with no copy made.
  db.exec(`PRAGMA user_version = ${options.migrations.at(-1)?.version ?? 0}`);
  const opened = await migrate(createSession(db, path, options.appVersion), options);
  // Only then: a start that changes nothing does not judge what somebody did by hand.
  if (opened.from < opened.schema) refuseOrphans(db, path);
  db.exec('COMMIT');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  return { engine: 'sqlite', opened, ...serve(db, path, options.log) };
}

/** Opens the database, creates it when there is none, and migrates it after a copy. */
export async function openSqlite(path: string, options: SqliteOptions): Promise<Database> {
  let db: DatabaseSync | null = null;
  try {
    // Nobody is served yet: waiting for the lock may block the process.
    db = new DatabaseSync(path, { timeout: options.lockWaitMs ?? LOCK_WAIT_MS });
    return await prepare(db, path, options);
  } catch (error) {
    // SQLite has already rolled back after some errors, a full disk among them.
    if (db?.isTransaction) db.exec('ROLLBACK');
    db?.close();
    throw explain(error, path);
  }
}
