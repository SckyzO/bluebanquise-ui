import { setTimeout as sleep } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { DbError, Outage, type Database, type Statements, type Value } from './database';
import type { Migration, OpenOptions } from './migrations';
import type { Repository } from './repository';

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

/** What a promise rejects with, null when it does not. */
export const failure = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (reason: unknown) => reason
  );

/** Why the database does not open, or is not copied. Anything but a DbError fails the test. */
export async function refusal(opening: Promise<unknown>): Promise<string> {
  const error = await failure(opening);
  expect(error).toBeInstanceOf(DbError);
  return (error as DbError).message;
}

/** Opens databases with `openAt`, given no path or URL for the test's own one. */
export function createOpener(
  openAt: (
    at: string | undefined,
    options: OpenOptions & { log(line: string): void }
  ) => Promise<Database>
) {
  const databases: Database[] = [];
  /** What the databases of the test have logged. */
  const logs: string[] = [];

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
    const log = (line: string) => void logs.push(line);
    return keep(await openAt(at, { migrations, appVersion, now: clock, lockWaitMs, log }));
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
    logs.length = 0;
  }

  return { keep, open, start, closeAll, logs };
}

/** Two counters at 0, for the tests of `write`. */
export const counters: Migration = {
  version: 1,
  name: 'counters',
  sql: `CREATE TABLE counters (id INTEGER PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO counters (id, value) VALUES (1, 0), (2, 0);`,
};

export async function readCounters(db: Statements): Promise<unknown[]> {
  const rows = await db.query('SELECT value FROM counters ORDER BY id');
  return rows.map((row) => row.value);
}

export const setCounter = (tx: Statements, id: number, value: number) =>
  tx.query('UPDATE counters SET value = $1 WHERE id = $2', [value, id]);

export async function increment(tx: Statements): Promise<void> {
  const [row] = await tx.query('SELECT value FROM counters WHERE id = 1');
  await setCounter(tx, 1, Number(row?.value) + 1);
}

/** A refusal of the store's rules, which the database knows nothing of. */
export class Refused extends Error {}

/** A value that neither driver can send: it fails before the database hears of it. */
const unsendable = (() => {
  const loop: Record<string, unknown> = {};
  loop.loop = loop;
  return loop as unknown as Value;
})();

/** A branch of `work` that still has statements to send when the other one ends. */
async function slowBranch(tx: Statements): Promise<void> {
  for (let read = 0; read < 10; read += 1) await readCounters(tx);
  await setCounter(tx, 1, 5);
}

/** What `write` and `query` do on both engines. `open` gives a database with `counters`. */
export function testWrites(open: () => Promise<Database>): void {
  it('commits what `work` wrote', async () => {
    const db = await open();
    const given = await db.write(async (tx) => {
      await setCounter(tx, 1, 5);
      return readCounters(tx);
    });
    expect(given).toEqual([5, 0]);
    expect(await readCounters(db)).toEqual([5, 0]);
  });

  it('rolls back when it rejects, and gives its error', async () => {
    const db = await open();
    const error = new Error('no');
    const writing = db.write(async (tx) => {
      await setCounter(tx, 1, 5);
      throw error;
    });
    expect(await failure(writing)).toBe(error);
    expect(await readCounters(db)).toEqual([0, 0]);
  });

  it('two writes at once run one after the other', async () => {
    const db = await open();
    await Promise.all(Array.from({ length: 20 }, () => db.write(increment)));
    expect(await readCounters(db)).toEqual([20, 0]);
  });

  it('a read never sees half a write', async () => {
    const db = await open();
    let reading: Promise<unknown[]> | undefined;
    await db.write(async (tx) => {
      await setCounter(tx, 1, 5);
      reading = readCounters(db);
      // Its answer comes now on PostgreSQL, after the write on SQLite.
      await Promise.race([reading, sleep(200)]);
      await setCounter(tx, 2, 5);
    });
    expect([
      [0, 0],
      [5, 5],
    ]).toContainEqual(await reading);
  });

  it('a write that fails does not block the next', async () => {
    const db = await open();
    const [refused, failed, next] = await Promise.allSettled([
      db.write(() => Promise.reject(new Refused())),
      db.write((tx) => tx.query('SELECT * FROM nowhere')),
      db.write(increment),
    ]);
    expect([refused.status, failed.status, next.status]).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
    ]);
    expect(await readCounters(db)).toEqual([1, 0]);
  });

  it('a statement that failed fails the write, though `work` caught its error', async () => {
    const db = await open();
    let caught: unknown;
    const writing = db.write(async (tx) => {
      await setCounter(tx, 1, 5);
      caught = await failure(tx.query('SELECT * FROM nowhere'));
      // What follows fails with the same error.
      expect(await failure(setCounter(tx, 2, 5))).toBe(caught);
    });
    expect(await failure(writing)).toBe(caught);
    expect(caught).toBeInstanceOf(Error);
    expect(await readCounters(db)).toEqual([0, 0]);
  });

  it.each<[string, string, Value[]]>([
    ['refused by the database', 'SELECT * FROM nowhere', []],
    ['that the driver could not send', 'SELECT $1 AS a', [unsendable]],
  ])(
    'a statement %s fails the write, though `work` did not wait for it',
    async (_, sql, params) => {
      const db = await open();
      let unawaited: Promise<unknown> | undefined;
      const writing = db.write(async (tx) => {
        await setCounter(tx, 1, 5);
        unawaited = failure(tx.query(sql, params));
      });
      const error = await failure(writing);
      expect(error).toBeInstanceOf(Error);
      expect(error).toBe(await unawaited);
      expect(await readCounters(db)).toEqual([0, 0]);
    }
  );

  it('a statement sent after `work` has failed is refused', async () => {
    const db = await open();
    const refused = new Refused();
    let late: Promise<unknown> | undefined;
    const writing = db.write((tx) => {
      const branch = slowBranch(tx);
      late = failure(branch);
      return Promise.all([branch, Promise.reject(refused)]);
    });
    expect(await failure(writing)).toBe(refused);
    expect(await late).toEqual(new Error('the write is over'));
    expect(await readCounters(db)).toEqual([0, 0]);
  });

  it('a statement sent after `work` has ended is refused', async () => {
    const db = await open();
    let late: Promise<unknown> | undefined;
    await db.write(async (tx) => {
      await setCounter(tx, 2, 5);
      late = failure(slowBranch(tx));
    });
    expect(await late).toEqual(new Error('the write is over'));
    expect(await readCounters(db)).toEqual([0, 5]);
  });

  it('a refusal thrown by `work` comes out as it is', async () => {
    const db = await open();
    const refused = new Refused('c017 is held by akim');
    expect(await failure(db.write(() => Promise.reject(refused)))).toBe(refused);
    // Even after a statement of its own that failed.
    const writing = db.write(async (tx) => {
      await failure(tx.query('SELECT * FROM nowhere'));
      throw refused;
    });
    expect(await failure(writing)).toBe(refused);
  });

  it('tells an outage from a refused statement', async () => {
    const db = await open();
    const insert = 'INSERT INTO counters (id, value) VALUES ($1, $2)';
    const refused: [string, Value[]][] = [
      ['SELECT * FROM nowhere', []],
      [insert, [1, 5]], // the id is taken
      [insert, ['one', 5]],
      [insert, [unsendable, 5]],
    ];
    for (const [sql, params] of refused) {
      const errors = [
        await failure(db.query(sql, params)),
        await failure(db.write((tx) => tx.query(sql, params))),
      ];
      for (const error of errors) {
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(Outage);
      }
    }
    expect(await readCounters(db)).toEqual([0, 0]);
    await db.close();
    expect(await failure(db.query('SELECT 1'))).toBeInstanceOf(Outage);
    expect(await failure(db.write(increment))).toBeInstanceOf(Outage);
  });

  it('`close` waits for the write under way', async () => {
    const db = await open();
    const ends: string[] = [];
    let closing: Promise<void> | undefined;
    await db.write(async (tx) => {
      await setCounter(tx, 1, 5);
      closing = db.close().then(() => void ends.push('closed'));
      await setCounter(tx, 2, 5);
      ends.push('written');
    });
    await closing;
    expect(ends).toEqual(['written', 'closed']);
    expect(await readCounters(await open())).toEqual([5, 5]);
  });
}

/** What BBUI's own tables refuse on both engines. `open` gives a database with them. */
export function testTables(open: () => Promise<Database>): void {
  async function expectRefused(asked: Promise<unknown>, reason: RegExp): Promise<void> {
    const error = await failure(asked);
    expect(error).not.toBeInstanceOf(Outage);
    expect(error).toHaveProperty('message', expect.stringMatching(reason));
  }

  it('refuses a host in two claims', async () => {
    const db = await open();
    const claim = async (author: string) => {
      const sql = 'INSERT INTO claims (author, since) VALUES ($1, 1) RETURNING id';
      const [row] = await db.query(sql, [author]);
      await db.query('INSERT INTO claim_hosts (host, claim_id) VALUES ($1, $2)', [
        'c017',
        row?.id ?? null,
      ]);
    };
    await claim('akim');
    await expectRefused(claim('alice'), /unique/i);
  });

  it('refuses the host of no entry', async () => {
    const db = await open();
    const sql = "INSERT INTO entry_hosts (entry_id, host) VALUES (1, 'c017')";
    await expectRefused(db.query(sql), /foreign key/i);
  });

  it('starts at revision 0, in the only row there can be', async () => {
    const db = await open();
    expect(await db.query('SELECT id, value FROM revision')).toEqual([{ id: 1, value: 0 }]);
    await expectRefused(db.query('INSERT INTO revision (id, value) VALUES (1, 5)'), /unique/i);
    await expectRefused(db.query('INSERT INTO revision (id, value) VALUES (2, 5)'), /check/i);
  });

  it('starts with no worker, in the only row there can be', async () => {
    const db = await open();
    const empty = { id: 1, holder: null, heartbeat_at: null };
    expect(await db.query('SELECT id, holder, heartbeat_at FROM worker')).toEqual([empty]);
    await expectRefused(db.query('INSERT INTO worker (id) VALUES (1)'), /unique/i);
    await expectRefused(db.query('INSERT INTO worker (id) VALUES (2)'), /check/i);
  });
}

/** A note as schema 2 kept it, in the SQL of both engines, and what the repository gives of it. */
export const ADD_NOTE = `INSERT INTO entries (kind, hosts, text, author, created_at)
VALUES ('note', 'c017', 'Fan noisy', 'jdoe', 5)`;
export const OLD_NOTE = {
  id: 'n-1',
  kind: 'note',
  hosts: ['c017'],
  action: null,
  text: 'Fan noisy',
  part: null,
  serial: null,
  ticket: null,
  by: 'jdoe',
  at: 5,
  outSince: null,
};

/** What the repository, on an empty database, reads of an entry before and after its removal. */
export async function testRemovedText(repository: Repository): Promise<void> {
  const kept = { ...OLD_NOTE, id: 'l-1', kind: 'logbook', part: 'BMC' } as const;
  await repository.write((rows) => rows.addEntry(kept));
  expect(await repository.entry('l-1')).toEqual(kept);
  expect(await repository.hasRemovedText()).toBe(false);
  // The last one is over a BIGINT.
  for (const id of ['n-1', 'l-01', 'l-2', 'l-', '1', '', 'l-1 ', 'l-99999999999999999999']) {
    expect(await repository.entry(id), id).toBeUndefined();
  }
  const removed = { by: 'alice', at: 6, reason: 'A password' };
  await repository.write((rows) => rows.removeText('l-1', removed));
  const gone = { ...kept, text: '', removed };
  expect(await repository.entry('l-1')).toEqual(gone);
  expect(await repository.entriesSince(0)).toEqual([gone]);
  expect(await repository.entriesOn(['c017'])).toEqual([gone]);
  expect(await repository.hasRemovedText()).toBe(true);
}

/** For `testManyHosts`, about 7 s on SQLite when a statement takes all the hosts at once. */
export const MANY_HOSTS_TIMEOUT = 60_000;

/** What the repository, on an empty database, does with more hosts than a statement takes. */
export async function testManyHosts(repository: Repository): Promise<void> {
  const nodes = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, at) => `c${String(from + at).padStart(5, '0')}`);
  const hosts = nodes(1, 20_000);
  const at = 1_766_000_000_000;
  const note = { ...OLD_NOTE, kind: 'note', at } as const;
  const [a, b, c] = await repository.write(async (rows) => {
    // As text, "n-10" comes before "n-9".
    for (let id = 1; id < 9; id += 1) await rows.addEntry({ ...note, hosts: ['login1'] });
    return [
      await rows.addEntry({ ...note, hosts, text: 'A' }),
      await rows.addEntry({ ...note, hosts: hosts.filter((_, i) => i % 500 === 0), text: 'B' }),
      await rows.addEntry({ ...note, hosts: ['c20000'], text: 'C', at: at - 1000 }),
    ];
  });
  expect([a!.id, b!.id, c!.id]).toEqual(['n-9', 'n-10', 'n-11']);
  expect(await repository.entriesOn(hosts)).toEqual([b, a, c]);
  expect(await repository.entriesOn([...hosts].reverse())).toEqual([b, a, c]);
  expect(await repository.entriesOn(hosts, at)).toEqual([b, a]);
  // PostgreSQL refuses a null character in a value.
  expect(await repository.entriesOn([...hosts, 'c\0'])).toEqual([b, a, c]);

  const claim = { hosts, by: 'jdoe', since: at };
  const first = await repository.write((rows) => rows.addClaim(claim));
  // The host that jdoe has comes last, in a part of its own.
  const second = { hosts: [...nodes(20_001, 21_500), 'c20000'], by: 'alice', since: at };
  await expect(repository.write((rows) => rows.addClaim(second))).rejects.toThrow(/unique/i);
  expect(await repository.claims()).toEqual([first]);
}
