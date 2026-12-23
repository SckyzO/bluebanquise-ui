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
