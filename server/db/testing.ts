import { expect } from 'vitest';
import { DbError, type Database } from './database';
import type { Migration, OpenOptions } from './migrations';

// What the tests of both engines share.

/** A migration that creates the table `name`, in the SQL of both engines. */
export const migration = (version: number, name: string): Migration => ({
  version,
  name,
  sql: `CREATE TABLE ${name} (value TEXT NOT NULL);`,
});
export const one = migration(1, 'one');
export const two = migration(2, 'two');
export const three = migration(3, 'three');

export const now = () => 1_766_000_000_000;

/** Why the database does not open, or is not copied. Anything but a DbError fails the test. */
export async function refusal(opening: Promise<unknown>): Promise<string> {
  const error = await opening.then(
    () => null,
    (reason: unknown) => reason
  );
  expect(error).toBeInstanceOf(DbError);
  return (error as DbError).message;
}

/** Opens databases with `openAt`, given no path or URL for the test's own one. */
export function createOpener(
  openAt: (at: string | undefined, options: OpenOptions) => Promise<Database>
) {
  const databases: Database[] = [];

  /** The test, or the end of it, closes this database. */
  function keep(db: Database): Database {
    let closed = false;
    const kept: Database = {
      ...db,
      close: async () => {
        if (!closed) await db.close();
        closed = true;
      },
    };
    databases.push(kept);
    return kept;
  }

  async function open(
    migrations: Migration[],
    {
      appVersion = '0.5.0',
      at = undefined as string | undefined,
      lockWaitMs = 5000,
      clock = now,
    } = {}
  ): Promise<Database> {
    return keep(await openAt(at, { migrations, appVersion, now: clock, lockWaitMs }));
  }

  /** One start of BBUI, from its open to its stop. */
  async function start(migrations: Migration[], appVersion: string) {
    const db = await open(migrations, { appVersion });
    await db.close();
    return db.opened;
  }

  /** For the end of each test. */
  async function closeAll(): Promise<void> {
    for (const db of databases.splice(0)) await db.close();
  }

  return { keep, open, start, closeAll };
}
