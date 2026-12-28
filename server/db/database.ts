import type { DatabaseSettings } from '../settings';
import { POSTGRES_MIGRATIONS, SQLITE_MIGRATIONS } from './migrations';
import { openPostgres } from './postgres';
import { openSqlite } from './sqlite';

export type Value = string | number | null;
export type Row = Record<string, Value>;

/** A fault of the database told in one line, with no password in it. */
export class DbError extends Error {}

/**
 * The database failed to answer, rather than refused the statement. `query` and `write` reject with
 * it. It keeps the message of the error it stands for and not the error, which may hold the URL.
 * After one from `query`, a statement that changes something may have been committed all the same:
 * writes go through `write`, which tells.
 */
export class Outage extends Error {}

/**
 * The database may have committed: nobody can tell. Not an `Outage`: trying again may write twice.
 */
export class CommitUnknown extends Error {}

/** `from`: the schema found, 0 for a new database. `copy`: the copy made before migrating. */
export type Opened = { from: number; schema: number; copy: string | null };

export interface Statements {
  /** One statement of the SQL both engines read, with `$1`, `$2`… for `params`. */
  query(sql: string, params?: Value[]): Promise<Row[]>;
}

export interface Database extends Statements {
  readonly engine: 'sqlite' | 'postgresql';
  readonly opened: Opened;
  /**
   * Runs `work` alone among the writes, in one transaction: committed once it resolves, rolled back
   * when it rejects or when a statement failed, caught or not. `work` awaits nothing but `tx`.
   */
  write<T>(work: (tx: Statements) => Promise<T>): Promise<T>;
  /**
   * Takes what the committed writes have overwritten out of the database's own files. Resolves in
   * any case: what is held back is tried again until it passes. PostgreSQL does nothing.
   */
  forgetOverwritten(): Promise<void>;
  close(): Promise<void>;
}

/**
 * What `work` resolves with, once it has settled and its statements have too. `run` gets them one
 * by one, and none after a failure, which fails the write even if `work` did not see it: SQLite may
 * have rolled back already, and would commit each of them on its own. A branch of `work` left
 * behind gets an error: its statements would run after the transaction, or in the next one.
 */
export async function perform<T>(
  run: Statements['query'],
  work: (tx: Statements) => Promise<T>
): Promise<T> {
  let failure: { error: unknown } | null = null;
  let isOver = false;
  let last: Promise<unknown> = Promise.resolve();
  const check = () => {
    if (failure) throw failure.error;
  };
  const tx: Statements = {
    query: (sql, params) => {
      if (isOver) return Promise.reject(new Error('the write is over'));
      const answer = last.then(() => {
        check();
        return run(sql, params);
      });
      last = answer.catch((error: unknown) => {
        failure ??= { error };
      });
      return answer;
    },
  };
  let result: T;
  try {
    result = await work(tx);
  } finally {
    isOver = true;
    await last;
  }
  check();
  return result;
}

/** Opens the database of the settings with BBUI's own migrations. */
export function openDatabase(
  settings: DatabaseSettings,
  deps: { appVersion: string; now(): number; log(line: string): void }
): Promise<Database> {
  return settings.engine === 'sqlite'
    ? openSqlite(settings.path, { ...deps, migrations: SQLITE_MIGRATIONS })
    : openPostgres(settings.url, { ...deps, migrations: POSTGRES_MIGRATIONS });
}
