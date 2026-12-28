import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreError } from '../../src/store/errors';
import { CommitUnknown, openDatabase, Outage, type Database } from './database';
import { SQLITE_MIGRATIONS } from './migrations';
import { createRepository } from './repository';
import { openSqlite } from './sqlite';
import { ADD_NOTE, OLD_NOTE, testRemovedText } from './testing';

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

  it('an entry whose text is removed keeps the rest', async () => {
    await testRemovedText(createRepository(db, log));
    expect(logs).toEqual([]);
    await db.close();
  });

  it('a database at schema 2 keeps its notes', async () => {
    const path = join(dir, 'old.db');
    const options = { appVersion: '0.5.0', now: () => 1, log };
    const old = await openSqlite(path, { ...options, migrations: SQLITE_MIGRATIONS.slice(0, 2) });
    await old.query(ADD_NOTE);
    await old.close();
    const moved = await openSqlite(path, { ...options, migrations: SQLITE_MIGRATIONS.slice(0, 3) });
    expect(moved.opened).toMatchObject({ from: 2, schema: 3 });
    expect(await createRepository(moved, log).entry('n-1')).toEqual(OLD_NOTE);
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
    const refusal = new StoreError('conflict', 'alice is on c001, not jdoe.');
    await expect(repository.write(() => Promise.reject(refusal))).rejects.toBe(refusal);
    expect(logs).toEqual([]);
  });
});
