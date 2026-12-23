/// <reference types="vite/types/importMeta.d.ts" />
import { oneLine } from '../oneLine';
import { DbError, type Opened, type Row, type Value } from './database';

export type Migration = { version: number; name: string; sql: string };

export type OpenOptions = {
  migrations: Migration[];
  appVersion: string;
  now(): number;
  /** How long to wait for another start's lock: 5000 by default, shorter in the tests. */
  lockWaitMs?: number;
};

/** What an engine gives the migrator, once its lock and its transaction are taken. */
export type Session = {
  run(sql: string): Promise<void>;
  query(sql: string, params?: Value[]): Promise<Row[]>;
  /** Copies the database before a change and gives the copy's name; null when the engine makes none. */
  copy(): Promise<string | null>;
  /**
   * How to go back, for the refusal of a newer schema, given the version of BBUI that first went
   * past this one. Empty when there is no way back.
   */
  goBack(appVersion: string): string;
};

/** The name of its file, without the engine: `0001_users`. */
function label({ version, name }: Migration): string {
  return `${String(version).padStart(4, '0')}_${name}`;
}

/** `./migrations/0001_users.sqlite.sql` and the others, in order. */
export function readMigrations(files: Record<string, string>): Migration[] {
  const migrations = Object.entries(files).map(([path, sql]) => {
    const [, digits, name] = /\/(\d{4})_(\w+)\.[a-z]+\.sql$/.exec(path) ?? [];
    if (!digits || !name) throw new Error(`${path} is not named NNNN_name.<engine>.sql`);
    return { version: Number(digits), name, sql };
  });
  migrations.sort((a, b) => a.version - b.version);
  // A number is a schema: a gap or a double would leave a database at a schema nobody can name.
  migrations.forEach((migration, index) => {
    if (migration.version === index + 1) return;
    const expected = String(index + 1).padStart(4, '0');
    throw new Error(`expected migration ${expected}, got ${label(migration)}`);
  });
  return migrations;
}

export const SQLITE_MIGRATIONS = readMigrations(
  import.meta.glob<string>('./migrations/*.sqlite.sql', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
);

export const POSTGRES_MIGRATIONS = readMigrations(
  import.meta.glob<string>('./migrations/*.pg.sql', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
);

/** Brings the database to the last migration, in the transaction the engine holds. */
export async function migrate(session: Session, options: OpenOptions): Promise<Opened> {
  const { migrations, appVersion, now } = options;
  const applied = await session.query(
    'SELECT version, app_version FROM schema_migrations ORDER BY version'
  );
  const from = Number(applied.at(-1)?.version ?? 0);
  const schema = migrations.at(-1)?.version ?? 0;
  const newer = applied.find((row) => Number(row.version) > schema);
  if (newer) {
    const back = session.goBack(String(newer.app_version));
    throw new DbError(
      `the database is at schema ${from}, this BBUI knows up to ${schema}: run a newer image${back && `, or ${back}`}`
    );
  }
  const pending = migrations.filter(({ version }) => version > from);
  const copy = pending.length > 0 && from > 0 ? await session.copy() : null;
  for (const migration of pending) {
    try {
      await session.run(migration.sql);
    } catch (error) {
      throw new DbError(`migration ${label(migration)} failed: ${oneLine(error)}`);
    }
    await session.query(
      'INSERT INTO schema_migrations (version, name, applied_at, app_version) VALUES ($1, $2, $3, $4)',
      [migration.version, migration.name, now(), appVersion]
    );
  }
  return { from, schema, copy };
}
