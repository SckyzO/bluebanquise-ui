import { chmodSync, linkSync, lstatSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { oneLine } from '../oneLine';
import { DbError, type Database, type Row, type Value } from './database';
import { migrate, type OpenOptions, type Session } from './migrations';

const LOCK_WAIT_MS = 5000;
const WAL_RETRY_MS = 50;
/** Once BBUI serves, a wait for a lock blocks every request. */
const BUSY_TIMEOUT_MS = 1000;
const COPIES_KEPT = 3;
/** The whole database in one step: in several, each write by another connection starts it again. */
const ALL_PAGES = 2 ** 31 - 1;

// SQLite's primary result codes: https://www.sqlite.org/rescode.html
const SQLITE_BUSY = 5;
const SQLITE_READONLY = 8;
const SQLITE_CANTOPEN = 14;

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
        // A stable sort: at one schema, the most recent stays first.
        const [best] = listCopies(path)
          .filter((copy) => copy.schema <= schema)
          .sort((a, b) => b.schema - a.schema);
        return best ? `restore ${best.name}` : '';
      } catch (error) {
        // The refusal matters more than the name of a copy.
        return `restore a copy (cannot list ${dirname(path)}: ${oneLine(error)})`;
      }
    },
  };
}

async function prepare(db: DatabaseSync, path: string, options: OpenOptions): Promise<Database> {
  await switchToWal(db, options.lockWaitMs ?? LOCK_WAIT_MS);
  db.exec('BEGIN IMMEDIATE');
  db.exec(MIGRATIONS_TABLE);
  // Nothing reads it. It is a real write at every start, the only way to see that the file is
  // read-only: the statements above pass on one that has the table. Before the migrations, so that
  // such a file is refused with its advice, and with no copy made.
  db.exec(`PRAGMA user_version = ${options.migrations.at(-1)?.version ?? 0}`);
  const opened = await migrate(createSession(db, path, options.appVersion), options);
  db.exec('COMMIT');
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  return {
    engine: 'sqlite',
    opened,
    query: async (sql, params) => select(db, sql, params),
    close: async () => db.close(),
  };
}

/** Opens the database, creates it when there is none, and migrates it after a copy. */
export async function openSqlite(path: string, options: OpenOptions): Promise<Database> {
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
