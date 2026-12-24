import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from './database';
import { createRepository } from './repository';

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
  /** A database that fails with `error` three times, then answers. */
  function failing(error: Error): Database {
    let left = 3;
    return {
      engine: 'postgresql',
      opened: { from: 1, schema: 1, copy: null },
      query: async () => {
        if (left === 0) return [];
        left -= 1;
        throw error;
      },
      write: () => Promise.reject(error),
      close: async () => {},
    };
  }

  it.each([
    [
      'its message',
      new Error('Connection terminated\n  unexpectedly'),
      'Connection terminated unexpectedly',
    ],
    [
      'its code when there is no message',
      Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' }),
      'ECONNREFUSED',
    ],
    [
      'nothing else that the error holds',
      Object.assign(new Error('Invalid URL'), { input: 'postgresql://bbui:s3cret@db/bbui' }),
      'Invalid URL',
    ],
  ])('says so once, with %s, and once when it answers again', async (_, error, reason) => {
    const logs: string[] = [];
    const { lastVisit, check } = createRepository(failing(error), (line) => logs.push(line));
    await expect(lastVisit('jdoe')).rejects.toBe(error);
    await expect(check()).rejects.toBe(error);
    await expect(lastVisit('jdoe')).rejects.toBe(error);
    expect(logs).toEqual([`the database does not answer: ${reason}`]);
    await check();
    expect(await lastVisit('jdoe')).toBeNull();
    expect(logs).toEqual([`the database does not answer: ${reason}`, 'the database answers again']);
  });
});
