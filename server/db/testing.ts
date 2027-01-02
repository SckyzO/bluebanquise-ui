import { setTimeout as sleep } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { isLivePlan } from '../../src/data/plans';
import { buildBoard, newsOf } from '../../src/store/board';
import type { StoreEntry } from '../../src/store/entries';
import type { StorePlan } from '../../src/store/plans';
import { mulberry32 } from '../../src/sim/rng';
import { DbError, Outage, type Database, type Statements, type Value } from './database';
import type { Migration, OpenOptions } from './migrations';
import type { PlanRow, Repository } from './repository';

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

  it('refuses the host and the entry of no plan', async () => {
    const db = await open();
    const host = `INSERT INTO plan_hosts
      (plan_id, position, host, drained, maintained, failed, held)
      VALUES (1, 0, 'c017', 0, 0, 0, 0)`;
    await expectRefused(db.query(host), /foreign key/i);
    const entry = `INSERT INTO entries (kind, hosts, text, author, created_at, plan_id)
      VALUES ('plan', 'c017', '', 'jdoe', 1, 1)`;
    await expectRefused(db.query(entry), /foreign key/i);
  });

  it('starts at revision 0, in the only row there can be', async () => {
    const db = await open();
    expect(await db.query('SELECT id, value FROM revision')).toEqual([{ id: 1, value: 0 }]);
    await expectRefused(db.query('INSERT INTO revision (id, value) VALUES (1, 5)'), /unique/i);
    await expectRefused(db.query('INSERT INTO revision (id, value) VALUES (2, 5)'), /check/i);
  });

  it('starts with no worker, in the only row there can be', async () => {
    const db = await open();
    const empty = { id: 1, holder: null, heartbeat_at: null, slurm_seen_at: null };
    expect(await db.query('SELECT * FROM worker')).toEqual([empty]);
    await expectRefused(db.query('INSERT INTO worker (id) VALUES (1)'), /unique/i);
    await expectRefused(db.query('INSERT INTO worker (id) VALUES (2)'), /check/i);
  });
}

/**
 * What each schema was the first to keep, in the SQL of both engines, but for the last one. A new
 * migration adds here what the schema before it brought, and to `testOldRows` what comes back of it.
 */
const OLD_ROWS: readonly (readonly string[])[] = [
  ["INSERT INTO users (name, last_visit) VALUES ('jdoe', 4)"],
  [
    `INSERT INTO entries (kind, hosts, text, author, created_at)
     VALUES ('note', 'c017', 'Fan noisy', 'jdoe', 5)`,
    `INSERT INTO entries (kind, hosts, action, text, part, serial, ticket, out_since, batches, author, created_at)
     VALUES ('logbook', 'c[017-018]', 'replaced', 'New fan', 'Fan', 'S1', 'T1', 3, 2, 'akim', 6)`,
    // An action on no host.
    `INSERT INTO entries (kind, hosts, action, text, author, created_at)
     VALUES ('action', '', 'silence', 'NodeDown', 'jdoe', 7)`,
    "INSERT INTO entry_hosts (entry_id, host) VALUES (1, 'c017'), (2, 'c017'), (2, 'c018')",
    "INSERT INTO claims (author, since) VALUES ('jdoe', 7)",
    "INSERT INTO claim_hosts (host, claim_id) VALUES ('c017', 1), ('c018', 1)",
    // A claim that ended: its id is never given again.
    "INSERT INTO claims (author, since) VALUES ('akim', 7)",
    'DELETE FROM claims WHERE id = 2',
    "INSERT INTO first_seen (key, at, last_sent_at) VALUES ('c017', 8, 9)",
    'UPDATE revision SET value = 10',
  ],
  [
    `INSERT INTO entries (kind, hosts, text, author, created_at, redacted_by, redacted_at, redacted_reason)
     VALUES ('note', 'c018', '', 'jdoe', 11, 'alice', 12, 'A password')`,
    "INSERT INTO entry_hosts (entry_id, host) VALUES (4, 'c018')",
  ],
  [
    "UPDATE worker SET holder = 'one', heartbeat_at = 13",
    'INSERT INTO gaps (started_at, ended_at) VALUES (14, 15)',
  ],
];

/** The schemas a site may upgrade from: every one but the last. */
export const OLD_SCHEMAS = OLD_ROWS.map((_, index) => index + 1);

/** Writes what a site had at `schema`. */
export async function addOldRows(db: Statements, schema: number): Promise<void> {
  for (const sql of OLD_ROWS.slice(0, schema).flat()) await db.query(sql);
}

/** Once the database has moved from `schema`, the repository gives all of it and still writes. */
export async function testOldRows(repository: Repository, schema: number): Promise<void> {
  const { claims, entriesOn, entriesSince, firstSeen, gapsSince, lastVisit } = repository;
  expect(await lastVisit('jdoe')).toBe(4);
  const logbook = {
    ...OLD_NOTE,
    id: 'l-2',
    kind: 'logbook',
    hosts: ['c017', 'c018'],
    action: 'replaced',
    text: 'New fan',
    part: 'Fan',
    serial: 'S1',
    ticket: 'T1',
    by: 'akim',
    at: 6,
    outSince: 3,
    batches: 2,
  };
  const silence = {
    ...OLD_NOTE,
    id: 'j-3',
    kind: 'action',
    hosts: [],
    action: 'silence',
    text: 'NodeDown',
    at: 7,
  };
  const removed = { by: 'alice', at: 12, reason: 'A password' };
  const emptied = { ...OLD_NOTE, id: 'n-4', hosts: ['c018'], text: '', at: 11, removed };
  const hasStore = schema >= 2;
  const hasRemoval = schema >= 3;
  const hasWorker = schema >= 4;
  const all = [emptied, silence, logbook, OLD_NOTE];
  const entries = hasRemoval ? all : hasStore ? all.slice(1) : [];
  expect(await entriesSince(0)).toEqual(entries);
  expect(await entriesOn(['c017'])).toEqual(hasStore ? [logbook, OLD_NOTE] : []);
  expect(await entriesOn(['c018'])).toEqual(
    entries.filter((entry) => entry !== silence && entry !== OLD_NOTE)
  );
  expect(await repository.hasRemovedText()).toBe(hasRemoval);
  const claim = { id: 'c-1', hosts: ['c017', 'c018'], by: 'jdoe', since: 7 };
  expect(await claims()).toEqual(hasStore ? [claim] : []);
  expect(await firstSeen()).toEqual(new Map(hasStore ? [['c017', { at: 8, lastSent: 9 }]] : []));
  expect(await repository.revision()).toBe(hasStore ? 10 : 0);
  expect(await repository.worker()).toEqual({
    holder: hasWorker ? 'one' : null,
    heartbeatAt: hasWorker ? 13 : null,
  });
  expect(await gapsSince(0)).toEqual(hasWorker ? [{ from: 14, to: 15 }] : []);
  expect(await repository.slurmSeen()).toBeNull();
  expect(await repository.plans({ since: 0 })).toEqual([]);

  const event = { ...OLD_NOTE, kind: 'plan', action: 'planned', plan: 'p-1' } as const;
  const added = await repository.write(async (rows) => {
    await rows.addPlan(NEW_PLAN);
    return rows.addEntry(event);
  });
  expect(added.id).toMatch(new RegExp(`-${entries.length + 1}$`));
  expect(await repository.entry(added.id)).toEqual(added);
  expect(await repository.plan('p-1')).toEqual(planRow(NEW_PLAN));
  const claimed = { hosts: ['c019'], by: 'jdoe', since: 16 };
  const { id } = await repository.write((rows) => rows.addClaim(claimed));
  expect(id).toBe(hasStore ? 'c-3' : 'c-1');
}

/** The first note of `OLD_ROWS`, as the repository gives it. */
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

/** The repository, on an empty database, counts the news as `newsOf` does, on a journal at random. */
export async function testNews(repository: Repository): Promise<void> {
  const draw = mulberry32(20261211);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(draw() * from.length)]!;
  const users = ['jdoe', 'JDOE', 'alice', 'bbui', "o'neil", 'zoé'];
  const kinds = ['note', 'logbook', 'action', 'claim', 'plan', 'removal'] as const;
  const names = ['Start maintenance', 'start maintenance', 'Take out of production', 'Resume'];
  const journal: StoreEntry[] = [];
  await repository.write(async (rows) => {
    for (let i = 0; i < 400; i += 1) {
      const change = { kind: pick(kinds), action: pick([null, ...names]), by: pick(users) };
      // Few times for many entries: most windows begin on one.
      const at = now() + Math.floor(draw() * 20);
      journal.push(await rows.addEntry({ ...OLD_NOTE, ...change, hosts: [], at }));
    }
  });
  let counted = 0;
  for (let from = now() - 1; from <= now() + 20; from += 1) {
    for (const user of [...users, 'nobody']) {
      const news = await repository.newsSince(from, user);
      expect(news, `${user} from ${from}`).toEqual(newsOf(journal, from, user));
      counted += news.notes * news.maintenances;
    }
  }
  expect(counted).toBeGreaterThan(0);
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

const PLANNED_AT = 1_766_000_000_000;

/** A plan as it is made. Its hosts are in no order that the database could give by itself. */
export const NEW_PLAN: StorePlan = {
  id: 'p-1',
  kind: 'maintenance',
  hosts: ['c010', 'c002', 'gpu1', 'c001'],
  reason: 'PDU swap',
  drainAt: PLANNED_AT + 1000,
  startsAt: PLANNED_AT + 2000,
  endsAt: PLANNED_AT + 3000,
  assignee: 'akim',
  by: 'jdoe',
  createdAt: PLANNED_AT,
  state: 'scheduled',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: false,
  drained: [],
  maintained: [],
  failed: [],
};

/** The plan as the repository gives it before any step. */
export const planRow = (plan: StorePlan): PlanRow => ({
  ...plan,
  returningAt: null,
  drainEnded: null,
  freedAt: null,
  step: null,
  slurmUntil: null,
  work: new Map(),
});

/** What the repository does with the plans. `open` gives it on an empty database. */
export function testPlans(open: () => Repository): void {
  it('gives back a plan as it was written, its hosts in its order', async () => {
    const { plan, plans, write } = open();
    await write((rows) => rows.addPlan(NEW_PLAN));
    expect(await plan('p-1')).toEqual(planRow(NEW_PLAN));
    const saved: PlanRow = {
      ...NEW_PLAN,
      drainAt: PLANNED_AT + 1,
      startsAt: PLANNED_AT + 2,
      endsAt: PLANNED_AT + 3,
      state: 'cancelled',
      held: ['c002', 'c001'],
      cancelledAt: PLANNED_AT + 4,
      returning: true,
      drainRan: true,
      drained: ['c010', 'c001'],
      maintained: ['c010', 'gpu1'],
      failed: ['c002'],
      returningAt: PLANNED_AT + 7,
      drainEnded: PLANNED_AT + 8,
      freedAt: null,
      step: { name: 'resume', at: PLANNED_AT + 5 },
      slurmUntil: PLANNED_AT + 6,
      work: new Map([
        ['c010', { job: 'a1b2', note: null }],
        ['c002', { job: null, note: 'already in a running job' }],
        ['c001', { job: 'a1b2', note: 'Slurm did not answer' }],
      ]),
    };
    await write((rows) => rows.savePlan(saved));
    expect(await plan('p-1')).toEqual(saved);
    expect(await plans('live')).toEqual([saved]);
    await write((rows) => rows.savePlan(planRow(NEW_PLAN)));
    expect(await plan('p-1')).toEqual(planRow(NEW_PLAN));
  });

  it('gives the plan of an id, and none for another text', async () => {
    const { plan, write } = open();
    await write((rows) => rows.addPlan(NEW_PLAN));
    // The last one is over a BIGINT.
    for (const id of ['p-2', 'n-1', 'p-01', 'p-', '1', '', 'p-1 ', 'p-99999999999999999999']) {
      expect(await plan(id), id).toBeUndefined();
    }
  });

  it('a save changes the hosts of its plan alone', async () => {
    const { plan, plans, write } = open();
    const added = { ...NEW_PLAN, id: 'p-2', hosts: ['c001', 'c010'] };
    const other = { ...planRow(added), drained: ['c001'] };
    await write(async (rows) => {
      await rows.addPlan(NEW_PLAN);
      await rows.addPlan(added);
      await rows.savePlan(other);
    });
    const saved: PlanRow = {
      ...planRow(NEW_PLAN),
      state: 'running',
      maintained: ['c010', 'c001'],
      work: new Map([['c001', { job: 'a1b2', note: null }]]),
    };
    await write((rows) => rows.savePlan(saved));
    expect(await plan('p-2')).toEqual(other);
    expect(await plans('live')).toEqual([saved, other]);
  });

  it('sets the work of the hosts given, and of no other', async () => {
    const { plan, write } = open();
    const hosts = Array.from({ length: 60 }, (_, index) => `c${index + 1}`);
    const first = { ...NEW_PLAN, hosts };
    const other = { ...first, id: 'p-2' };
    const work = new Map([
      ['c1', { job: 'a1b2', note: null }],
      ['c2', { job: null, note: 'its probe failed' }],
      ['c3', { job: 'a1b2', note: null }],
    ]);
    const saved = { ...planRow(first), drained: ['c1'], work };
    await write(async (rows) => {
      await rows.addPlan(first);
      await rows.addPlan(other);
      await rows.savePlan(saved);
      await rows.setWork('p-1', new Map([['c3', { job: null, note: null }]]));
      await rows.setWork('p-1', new Map());
    });
    work.delete('c3');
    expect(await plan('p-1')).toEqual({ ...saved, work });
    // More than one statement, one of its hosts with nothing.
    const all = new Map(
      hosts.map((host) => [host, { job: host === 'c1' ? null : `job-${host}`, note: null }])
    );
    await write((rows) => rows.setWork('p-1', all));
    all.delete('c1');
    expect(await plan('p-1')).toEqual({ ...saved, work: all });
    expect(await plan('p-2')).toEqual(planRow(other));
  });

  it('gives the state of a plan by its id', async () => {
    const { planState, write } = open();
    await write((rows) => rows.addPlan(NEW_PLAN));
    expect(await planState('p-1')).toEqual({ state: 'scheduled', returning: false, step: null });
    const step = { name: 'start', at: PLANNED_AT } as const;
    await write((rows) =>
      rows.savePlan({ ...planRow(NEW_PLAN), state: 'cancelled', returning: true, step })
    );
    expect(await planState('p-1')).toEqual({ state: 'cancelled', returning: true, step });
    for (const id of ['p-2', 'n-1', 'p-01', 'p-99999999999999999999']) {
      expect(await planState(id), id).toBeUndefined();
    }
  });

  it('refuses a plan there is not, and a host that is not of the plan', async () => {
    const { plan, plans, write } = open();
    const row = planRow(NEW_PLAN);
    const job = { job: 'a1b2', note: null };
    await expect(write((rows) => rows.savePlan(row))).rejects.toThrow('there is no plan p-1');
    await expect(write((rows) => rows.setWork('p-1', new Map([['c001', job]])))).rejects.toThrow(
      'plan p-1 does not have c001'
    );
    await write((rows) => rows.addPlan(NEW_PLAN));
    const changes: Partial<PlanRow>[] = [
      ...(['drained', 'maintained', 'failed', 'held'] as const).map((list) => ({
        [list]: ['c001', 'c9'],
      })),
      { work: new Map([['c9', job]]) },
    ];
    for (const change of changes) {
      const saved = write((rows) => rows.savePlan({ ...row, state: 'running', ...change }));
      await expect(saved, Object.keys(change)[0]).rejects.toThrow('plan p-1 does not have c9');
    }
    const work = new Map(['c001', 'c9'].map((host) => [host, job]));
    await expect(write((rows) => rows.setWork('p-1', work))).rejects.toThrow(
      'plan p-1 does not have c9'
    );
    // Nothing of what was refused stays.
    expect(await plan('p-1')).toEqual(row);
    // A new plan has done nothing yet.
    const done = { ...NEW_PLAN, id: 'p-2', drained: ['c001'] };
    await expect(write((rows) => rows.addPlan(done))).rejects.toThrow(
      'the new plan p-2 has already changed c001'
    );
    expect(await plans('live')).toEqual([row]);
  });

  it('a plan that finishes frees the live ones that share a node, and no other', async () => {
    const { plan, plans, write } = open();
    const made: [string, Partial<StorePlan>][] = [
      ['p-1', { state: 'ended' }],
      ['p-2', { hosts: ['gpu1', 'c099'] }],
      ['p-3', { hosts: ['c001', 'c002'], state: 'waiting' }],
      ['p-4', { hosts: ['c099'] }],
      ['p-5', { state: 'cancelled' }],
      ['p-6', { hosts: ['c010'], state: 'running' }],
    ];
    await write(async (rows) => {
      for (const [id, fields] of made) await rows.addPlan({ ...NEW_PLAN, ...fields, id });
      await rows.freePlans('p-1', PLANNED_AT);
    });
    const freed = async () =>
      (await plans({ since: 0 })).flatMap(({ id, freedAt }) => (freedAt === null ? [] : [id]));
    expect(await freed()).toEqual(['p-2', 'p-3', 'p-6']);
    const row = (await plan('p-2'))!;
    expect(row.freedAt).toBe(PLANNED_AT);
    // A save leaves it, whatever its row says.
    await write((rows) => rows.savePlan({ ...row, drainRan: true, freedAt: null }));
    expect(await plan('p-2')).toEqual({ ...row, drainRan: true });
    // Nor does a plan free itself.
    await write((rows) => rows.freePlans('p-6', PLANNED_AT + 1));
    for (const id of ['p-2', 'p-6']) expect((await plan(id))!.freedAt, id).toBe(PLANNED_AT);
    await write((rows) => rows.freePlans('p-4', PLANNED_AT + 2));
    expect((await plan('p-2'))!.freedAt).toBe(PLANNED_AT + 2);
  });

  it('gives the live plans, and those that return', async () => {
    const { plans, write } = open();
    const states = ['scheduled', 'waiting', 'running', 'ended', 'held', 'cancelled'] as const;
    const all = [false, true].flatMap((returning) =>
      states.map((state) => ({ ...NEW_PLAN, state, returning }))
    );
    const made = all.map((plan, index) => ({ ...plan, id: `p-${index + 1}` }));
    await write(async (rows) => {
      for (const plan of made) await rows.addPlan(plan);
    });
    const expected = made.filter((plan) => isLivePlan(plan) || plan.returning);
    expect(await plans('live')).toEqual(expected.map(planRow));
    // One that has come back.
    const back = { ...planRow(made.at(-1)!), returning: false };
    await write((rows) => rows.savePlan(back));
    expect((await plans('live')).map(({ id }) => id)).not.toContain(back.id);
  });

  it('gives the plans since a time: by their end, their cancel or their return', async () => {
    const { plans, write } = open();
    const since = PLANNED_AT;
    const old = { startsAt: since - 3, endsAt: since - 1 };
    const cases: [Partial<PlanRow>, boolean][] = [
      [{ ...old, state: 'running' }, true],
      [{ ...old, state: 'waiting' }, true],
      [{ ...old, state: 'ended' }, false],
      [{ ...old, state: 'held', endsAt: since }, true],
      // The planned end of a cancelled plan says nothing, before or after.
      [{ ...old, state: 'cancelled', cancelledAt: since }, true],
      [{ state: 'cancelled', cancelledAt: since - 1 }, false],
      [{ state: 'cancelled', cancelledAt: since - 1, returning: true }, true],
      // Its nodes came back long after its end, or its cancel.
      [{ ...old, state: 'held', returningAt: since }, true],
      [{ ...old, state: 'ended', returningAt: since - 1 }, false],
      [{ ...old, state: 'cancelled', cancelledAt: since - 1, returningAt: since }, true],
    ];
    const made = cases.map(([fields], index) => ({
      ...planRow(NEW_PLAN),
      ...fields,
      id: `p-${index + 1}`,
    }));
    await write(async (rows) => {
      for (const plan of made) {
        await rows.addPlan(plan);
        await rows.savePlan(plan);
      }
    });
    const given = made.filter((_, index) => cases[index]![1]);
    expect(await plans({ since })).toEqual(given);
  });

  it('gives the plans of a board: it is the same as with all of them', async () => {
    const { plans, write } = open();
    const now = PLANNED_AT;
    const week = 7 * 86_400_000;
    const states = ['scheduled', 'waiting', 'running', 'ended', 'held', 'cancelled'] as const;
    const times = [now - week - 1, now - week, now + 1000];
    const made = states.flatMap((state) =>
      times.flatMap((endsAt) =>
        (state === 'cancelled' ? times.slice(0, 2) : [null]).map((cancelledAt) => ({
          ...NEW_PLAN,
          startsAt: endsAt - 1000,
          endsAt,
          state,
          cancelledAt,
        }))
      )
    );
    const all = made.map((plan, index) => ({ ...plan, id: `p-${index + 1}` }));
    await write(async (rows) => {
      for (const plan of all) await rows.addPlan(plan);
    });
    const boardOf = (of: StorePlan[]) =>
      buildBoard(
        {
          entries: [],
          news: { notes: 0, maintenances: 0 },
          claims: [],
          plans: of,
          lastVisit: new Map(),
          firstSeen: new Map(),
          revision: 1,
        },
        { user: 'jdoe', role: 'operator' },
        now,
        now
      );
    const given = await plans({ since: now - week });
    expect(boardOf(given)).toEqual(boardOf(all));
    // The ended, the held and three of the cancelled plans are too old.
    expect(all.length - given.length).toBe(5);
  });

  it('an entry of a plan keeps its plan, and another has none', async () => {
    const { entriesOn, entry, write } = open();
    const event = { ...OLD_NOTE, kind: 'plan', action: 'planned', plan: 'p-1' } as const;
    const added = await write(async (rows) => {
      await rows.addPlan(NEW_PLAN);
      await rows.addEntry({ ...OLD_NOTE, kind: 'note' });
      return rows.addEntry(event);
    });
    expect(added).toEqual({ ...event, id: 'j-2' });
    expect(await entry('j-2')).toEqual(added);
    expect(await entriesOn(['c017'])).toEqual([added, OLD_NOTE]);
    expect(await entry('n-1')).not.toHaveProperty('plan');
  });

  it('gives the id of the next plan', async () => {
    const { nextPlanId, write } = open();
    expect(await nextPlanId()).toBe('p-1');
    const given = await write(async (rows) => {
      const ids: string[] = [];
      for (let made = 0; made < 10; made += 1) {
        const id = await rows.nextPlanId();
        await rows.addPlan({ ...NEW_PLAN, id });
        ids.push(id);
      }
      return ids;
    });
    expect(given.at(-1)).toBe('p-10');
    // As text, "p-9" comes after "p-10".
    expect(await nextPlanId()).toBe('p-11');
  });

  it('takes a plan of 5000 hosts, each with a job of its own', async () => {
    const { plan, write } = open();
    const hosts = Array.from({ length: 5000 }, (_, index) => `c${5000 - index}`);
    const large = { ...NEW_PLAN, hosts };
    await write((rows) => rows.addPlan(large));
    expect(await plan('p-1')).toEqual(planRow(large));
    const work = new Map(hosts.map((host) => [host, { job: `job-${host}`, note: null }]));
    const saved: PlanRow = { ...planRow(large), state: 'running', maintained: hosts, work };
    await write((rows) => rows.savePlan(saved));
    expect(await plan('p-1')).toEqual(saved);
  });
}
