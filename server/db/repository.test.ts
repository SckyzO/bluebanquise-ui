import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreError } from '../../src/store/errors';
import { CommitUnknown, openDatabase, Outage, type Database, type Statements } from './database';
import { SQLITE_MIGRATIONS } from './migrations';
import { createRepository } from './repository';
import { openSqlite } from './sqlite';
import {
  addOldRows,
  MANY_HOSTS_TIMEOUT,
  NEW_PLAN,
  OLD_NOTE,
  OLD_SCHEMAS,
  planRow,
  testManyHosts,
  testNews,
  testOldRows,
  testPlans,
  testRemovedText,
} from './testing';

describe('createRepository on a SQLite file', () => {
  let dir: string;
  let db: Database;
  let logs: string[];

  const log = (line: string) => void logs.push(line);

  beforeEach(async () => {
    logs = [];
    dir = mkdtempSync(join(tmpdir(), 'bbui-repository-'));
    const deps = { appVersion: '0.5.0', now: () => 1, log };
    db = await openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, deps);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('gives the last visit of a user, null when there is none', async () => {
    const add = 'INSERT INTO users (name, last_visit) VALUES ($1, $2)';
    await db.query(add, ['jdoe', 1_766_000_000_000]);
    await db.query(add, ['alice', null]);
    const { lastVisit } = createRepository(db, log);
    expect(await lastVisit('jdoe')).toBe(1_766_000_000_000);
    expect(await lastVisit('alice')).toBeNull();
    expect(await lastVisit('akim')).toBeNull();
    await db.close();
  });

  it('a broken constraint is no outage, and leaves no row', async () => {
    const { claims, write } = createRepository(db, log);
    const claim = { hosts: ['c001'], by: 'jdoe', since: 1 };
    await write((rows) => rows.addClaim(claim));
    const twice = write((rows) => rows.addClaim({ ...claim, hosts: ['c002', 'c001'] }));
    await expect(twice).rejects.toThrow(/unique/i);
    expect(await claims()).toEqual([{ ...claim, id: 'c-1' }]);
    expect(logs).toEqual([]);
    await db.close();
  });

  it('counts the news without reading the entries', async () => {
    await testNews(createRepository(db, log));
    expect(logs).toEqual([]);
    await db.close();
  });

  it('an entry whose text is removed keeps the rest', async () => {
    await testRemovedText(createRepository(db, log));
    expect(logs).toEqual([]);
    await db.close();
  });

  it(
    'takes 20,000 hosts in one entry and one claim',
    async () => {
      await testManyHosts(createRepository(db, log));
      expect(logs).toEqual([]);
      await db.close();
    },
    MANY_HOSTS_TIMEOUT
  );

  describe('the plans', () => {
    afterEach(() => db.close());
    testPlans(() => createRepository(db, log));
  });

  it('reads no host for the state of a plan nor for its work', async () => {
    const asked: string[] = [];
    const seen =
      (query: Statements['query']): Statements['query'] =>
      (sql, params) => {
        asked.push(sql);
        return query(sql, params);
      };
    const { planState, write } = createRepository(
      {
        ...db,
        query: seen(db.query),
        write: (work) => db.write((tx) => work({ query: seen(tx.query) })),
      },
      log
    );
    await write((rows) => rows.addPlan(NEW_PLAN));
    asked.length = 0;
    await planState('p-1');
    await write((rows) => rows.setWork('p-1', new Map([['c001', { job: 'a', note: null }]])));
    expect(asked).toEqual([
      expect.stringMatching(/^SELECT .* FROM plans WHERE id = \$1$/),
      expect.stringMatching(/^UPDATE plan_hosts /),
    ]);
    await db.close();
  });

  it('goes over the hosts of the plans it gives, and of no other', async () => {
    const asked: Parameters<Database['query']>[] = [];
    const query: Database['query'] = (...statement) => {
      asked.push(statement);
      return db.query(...statement);
    };
    const { plan, plans } = createRepository({ ...db, query }, log);
    await plans('live');
    await plans({ since: 1 });
    await plan('p-1');
    const looks: unknown[] = [];
    for (const [sql, params] of asked) {
      const steps = await db.query(`EXPLAIN QUERY PLAN ${sql}`, params);
      looks.push(steps.map(({ detail }) => detail).slice(0, 2));
    }
    const hostsOfOne = expect.stringMatching(/^SEARCH plan_hosts USING INDEX \S+ \(plan_id=\?\)$/);
    expect(looks).toEqual([
      ['SCAN plans', hostsOfOne],
      ['SCAN plans', hostsOfOne],
      ['SEARCH plans USING INTEGER PRIMARY KEY (rowid=?)', hostsOfOne],
    ]);
    await db.close();
  });

  it('a save of a plan writes the hosts that changed, and no other', async () => {
    const written: unknown[][] = [];
    const counted: Database = {
      ...db,
      write: (work) =>
        db.write((tx) =>
          work({
            query: (sql, params = []) => {
              if (/^INSERT INTO plan_hosts/.test(sql)) written.push(params);
              return tx.query(sql, params);
            },
          })
        ),
    };
    const { write } = createRepository(counted, log);
    const hosts = Array.from({ length: 1500 }, (_, index) => `c${index + 1}`);
    const plan = { ...NEW_PLAN, hosts };
    await write((rows) => rows.addPlan(plan));
    written.length = 0;
    const work = new Map([['c7', { job: 'a1b2', note: null }]]);
    await write((rows) => rows.savePlan({ ...planRow(plan), work }));
    expect(written).toEqual([[1, 6, 'c7', 0, 0, 0, 0, 'a1b2', null]]);
    await write((rows) => rows.savePlan({ ...planRow(plan), work }));
    expect(written).toHaveLength(1);
    await db.close();
  });

  // SQLite holds the whole server while a statement runs, and its driver is slow with many.
  it('gives no statement more than 1,002 parameters', async () => {
    let most = 0;
    const counted =
      (query: Statements['query']): Statements['query'] =>
      (sql, params = []) => {
        most = Math.max(most, params.length);
        return query(sql, params);
      };
    const { entriesOn, claims, firstSeen, write } = createRepository(
      {
        ...db,
        query: counted(db.query),
        write: (work) => db.write((tx) => work({ query: counted(tx.query) })),
      },
      log
    );
    /** The parameters of the longest statement of `asked`. */
    async function longest(asked: () => Promise<unknown>): Promise<number> {
      most = 0;
      await asked();
      return most;
    }
    const names = Array.from({ length: 1500 }, (_, index) => `c${index + 1}`);
    const claim = { by: 'jdoe', since: 1 };
    const plan = { ...NEW_PLAN, hosts: names };
    const sent = {
      addEntry: await longest(() =>
        write((rows) => rows.addEntry({ ...OLD_NOTE, kind: 'note', hosts: names }))
      ),
      entriesOn: await longest(() => entriesOn(names)),
      addClaim: await longest(() => write((rows) => rows.addClaim({ ...claim, hosts: names }))),
      sendFirstSeen: await longest(() => write((rows) => rows.sendFirstSeen(names, 1, 1))),
      dropFirstSeen: await longest(() => write((rows) => rows.dropFirstSeen(names))),
      addPlan: await longest(() => write((rows) => rows.addPlan(plan))),
      savePlan: await longest(() =>
        write((rows) => rows.savePlan({ ...planRow(plan), drained: names }))
      ),
      setWork: await longest(() =>
        write((rows) =>
          rows.setWork('p-1', new Map(names.map((name) => [name, { job: name, note: null }])))
        )
      ),
    };
    expect(await firstSeen()).toEqual(new Map());
    await write(async (rows) => rows.leaveClaims(names, await rows.claims()));
    await write(async (rows) => {
      for (const host of names) await rows.addClaim({ ...claim, hosts: [host] });
    });
    const ended = await claims();
    expect(ended).toHaveLength(1500);
    const leaveClaims = await longest(() => write((rows) => rows.leaveClaims(names, ended)));
    // The claims themselves: `claims` does not give one with no host.
    expect(await db.query('SELECT id FROM claims')).toEqual([]);
    expect({ ...sent, leaveClaims }).toEqual({
      addEntry: 1001,
      entriesOn: 1001,
      addClaim: 1001,
      sendFirstSeen: 1002,
      dropFirstSeen: 1000,
      addPlan: 51,
      savePlan: 201,
      setWork: 76,
      leaveClaims: 1000,
    });
    await db.close();
  });

  it('gives no text that was removed while the hosts were read in parts', async () => {
    const names = Array.from({ length: 1500 }, (_, index) => `c${index + 1}`);
    const { write } = createRepository(db, log);
    await write((rows) => rows.addEntry({ ...OLD_NOTE, kind: 'note', hosts: names }));
    const removed = { by: 'alice', at: 6, reason: 'A password' };
    let parts = 0;
    const query: Database['query'] = async (sql, params) => {
      parts += 1;
      if (parts === 2) await write((rows) => rows.removeText('n-1', removed));
      return db.query(sql, params);
    };
    expect(await createRepository({ ...db, query }, log).entriesOn(names)).toEqual([
      { ...OLD_NOTE, hosts: names, text: '', removed },
    ]);
    expect(parts).toBe(2);
    await db.close();
  });

  it('tries every schema a site may upgrade from', () => {
    expect(OLD_SCHEMAS).toHaveLength(SQLITE_MIGRATIONS.length - 1);
  });

  it.each(OLD_SCHEMAS)('a database at schema %i keeps what it has', async (schema) => {
    const path = join(dir, 'old.db');
    const options = { appVersion: '0.5.0', now: () => 1, log };
    const migrations = SQLITE_MIGRATIONS.slice(0, schema);
    const old = await openSqlite(path, { ...options, migrations });
    await addOldRows(old, schema);
    await old.close();
    const moved = await openSqlite(path, { ...options, migrations: SQLITE_MIGRATIONS });
    expect(moved.opened).toMatchObject({ from: schema, schema: SQLITE_MIGRATIONS.length });
    await testOldRows(createRepository(moved, log), schema);
    await moved.close();
  });

  it('checks that the database answers', async () => {
    const { check } = createRepository(db, log);
    await expect(check()).resolves.toBeUndefined();
    expect(logs).toEqual([]);
    await db.close();
    await expect(check()).rejects.toThrow('database is not open');
    expect(logs).toEqual(['the database does not answer: database is not open']);
  });
});

describe('createRepository when the database stops answering', () => {
  const stopped = 'the database does not answer: Connection terminated';
  const back = 'the database answers again';

  /** A database that fails with `error`, null for one that answers. */
  function setup() {
    const site = { error: null as Error | null };
    const logs: string[] = [];
    const query = async () => {
      if (site.error) throw site.error;
      return [];
    };
    const db: Database = {
      engine: 'postgresql',
      opened: { from: 1, schema: 1, copy: null },
      query,
      write: async (work) => {
        if (site.error) throw site.error;
        return work({ query });
      },
      forgetOverwritten: async () => {},
      close: async () => {},
    };
    return { site, logs, repository: createRepository(db, (line) => logs.push(line)) };
  }

  it('says so once, and once when it answers again, for a read and a write alike', async () => {
    const { site, logs, repository } = setup();
    const { lastVisit, check, write } = repository;
    const outage = new Outage('Connection terminated');
    site.error = outage;
    await expect(lastVisit('jdoe')).rejects.toBe(outage);
    await expect(check()).rejects.toBe(outage);
    await expect(write((rows) => rows.moveRevision())).rejects.toBe(outage);
    expect(logs).toEqual([stopped]);
    site.error = null;
    await write((rows) => rows.moveRevision());
    expect(await lastVisit('jdoe')).toBeNull();
    expect(logs).toEqual([stopped, back]);
    site.error = outage;
    await expect(write((rows) => rows.moveRevision())).rejects.toBe(outage);
    expect(logs).toEqual([stopped, back, stopped]);
  });

  it('says nothing of a refused statement, a refusal of the rules or a doubt about a commit', async () => {
    const { site, logs, repository } = setup();
    for (const error of [
      new Error('UNIQUE constraint failed'),
      new CommitUnknown('Query read timeout'),
    ]) {
      site.error = error;
      await expect(repository.check()).rejects.toBe(error);
      await expect(repository.write((rows) => rows.moveRevision())).rejects.toBe(error);
    }
    site.error = null;
    const refusal = new StoreError('conflict', 'c001 is assigned to alice, not to jdoe.');
    await expect(repository.write(() => Promise.reject(refusal))).rejects.toBe(refusal);
    expect(logs).toEqual([]);
  });
});
