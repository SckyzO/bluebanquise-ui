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
  close(): Promise<void>;
}

/**
 * The `tx` of a write, which keeps the first failure: the statements after it fail with it too.
 * SQLite may have rolled back already, and would commit each of them on its own.
 */
export function createTransaction(run: Statements['query']) {
  let failure: { error: unknown } | null = null;
  const fail = (error: unknown) => {
    failure ??= { error };
  };
  /** Throws the first failure, if there is one. */
  const check = () => {
    if (failure) throw failure.error;
  };
  const tx: Statements = {
    query: async (sql, params) => {
      check();
      try {
        return await run(sql, params);
      } catch (error) {
        fail(error);
        throw error;
      }
    },
  };
  return { tx, fail, check };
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
