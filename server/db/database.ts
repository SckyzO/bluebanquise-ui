import type { DatabaseSettings } from '../settings';
import { POSTGRES_MIGRATIONS, SQLITE_MIGRATIONS } from './migrations';
import { openPostgres } from './postgres';
import { openSqlite } from './sqlite';

export type Value = string | number | null;
export type Row = Record<string, Value>;

/** A fault of the database told in one line, with no password in it. */
export class DbError extends Error {}

/** `from`: the schema found, 0 for a new database. `copy`: the copy made before migrating. */
export type Opened = { from: number; schema: number; copy: string | null };

export interface Database {
  readonly engine: 'sqlite' | 'postgresql';
  readonly opened: Opened;
  /** One statement of the SQL both engines read, with `$1`, `$2`… for `params`. */
  query(sql: string, params?: Value[]): Promise<Row[]>;
  close(): Promise<void>;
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
