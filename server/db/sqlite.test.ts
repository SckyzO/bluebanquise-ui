import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DbError, type Database } from './database';
import { SQLITE_MIGRATIONS, type Migration } from './migrations';
import { openSqlite } from './sqlite';

const migration = (version: number, name: string): Migration => ({
  version,
  name,
  sql: `CREATE TABLE ${name} (value TEXT NOT NULL) STRICT;`,
});
const one = migration(1, 'one');
const two = migration(2, 'two');
const three = migration(3, 'three');

const uid = process.getuid?.();
/** 64 MB in a container, unless it is started with another size. */
const SMALL_VOLUME = '/dev/shm';
function freeSpace(): number {
  const { bavail, bsize } = statfsSync(SMALL_VOLUME);
  return bavail * bsize;
}
const databases: Database[] = [];
const children: ChildProcess[] = [];
let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-sqlite-'));
  path = join(dir, 'bbui.db');
});

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    child.kill('SIGKILL');
    await once(child, 'exit');
  }
  for (const db of databases.splice(0)) await db.close();
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
});

/** Opens the database; the test, or the end of it, closes it. */
async function open(
  migrations: Migration[],
  { appVersion = '0.5.0', at = path, lockWaitMs = 5000 } = {}
): Promise<Database> {
  const now = () => 1_766_000_000_000;
  const db = await openSqlite(at, { migrations, appVersion, now, lockWaitMs });
  let closed = false;
  const opened: Database = {
    ...db,
    close: async () => {
      if (!closed) await db.close();
      closed = true;
    },
  };
  databases.push(opened);
  return opened;
}

/** One start of BBUI, from its open to its stop. */
async function start(migrations: Migration[], appVersion: string) {
  const db = await open(migrations, { appVersion });
  await db.close();
  return db.opened;
}

/** Why the database does not open. Anything but a DbError fails the test. */
async function refusal(opening: Promise<Database>): Promise<string> {
  const error = await opening.then(
    () => null,
    (reason: unknown) => reason
  );
  expect(error).toBeInstanceOf(DbError);
  return (error as DbError).message;
}

async function tables(db: Database): Promise<unknown[]> {
  const rows = await db.query("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name");
  return rows.map((row) => row.name);
}

const copies = () => readdirSync(dir).filter((name) => name.startsWith('bbui.db.before-'));

/**
 * Another BBUI at work: it takes the lock of the database, creates `schema_migrations` with version
 * 1 in it, and commits after `holdMs`, or never. It ends with this process, whatever happens here.
 */
async function otherStart(holdMs: number | null): Promise<void> {
  const script = `
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.argv[1]);
    db.exec(\`BEGIN IMMEDIATE;
      CREATE TABLE schema_migrations (version INTEGER NOT NULL PRIMARY KEY, name TEXT NOT NULL,
        applied_at INTEGER NOT NULL, app_version TEXT NOT NULL) STRICT;
      INSERT INTO schema_migrations VALUES (1, 'one', 1, '0.5.0');\`);
    process.stdin.on('end', () => process.exit()).resume();
    console.log('locked');
    const holdMs = ${holdMs};
    if (holdMs !== null) setTimeout(() => { db.exec('COMMIT'); process.exit(); }, holdMs);
  `;
  const child = spawn(process.execPath, ['-e', script, path], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  children.push(child);
  const ended = once(child, 'exit').then(() => {
    throw new Error('the other start ended before it had the lock');
  });
  await Promise.race([once(child.stdout, 'data'), ended]);
  ended.catch(() => {}); // from here on, it may end
}

describe('openSqlite', () => {
  it('creates the database', async () => {
    const db = await open([one]);
    expect(db.engine).toBe('sqlite');
    expect(db.opened).toEqual({ from: 0, schema: 1, copy: null });
    expect(await db.query('PRAGMA journal_mode')).toEqual([{ journal_mode: 'wal' }]);
    expect(await db.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
    expect(await db.query('SELECT * FROM schema_migrations')).toEqual([
      { version: 1, name: 'one', applied_at: 1766000000000, app_version: '0.5.0' },
    ]);
  });

  it("creates BBUI's own tables", async () => {
    const db = await open(SQLITE_MIGRATIONS);
    expect(await tables(db)).toEqual(['schema_migrations', 'users']);
  });

  it('binds $1, $2 to the parameters', async () => {
    const db = await open([one]);
    expect(await db.query('SELECT $2 AS b, $1 AS a, $2 AS c', ['x', null])).toEqual([
      { a: 'x', b: null, c: null },
    ]);
  });

  it('opens it again without a change', async () => {
    await start([one], '0.5.0');
    expect(await start([one], '0.6.0')).toEqual({ from: 1, schema: 1, copy: null });
    expect(copies()).toEqual([]);
  });

  it('copies it before a migration', async () => {
    const before = await open([one]);
    await before.query('INSERT INTO one (value) VALUES ($1)', ['kept']);
    await before.close();
    expect(await start([one, two], '0.6.0')).toEqual({
      from: 1,
      schema: 2,
      copy: 'bbui.db.before-0.6.0',
    });
    expect(copies()).toEqual(['bbui.db.before-0.6.0']);
    const copy = await open([one], { at: join(dir, 'bbui.db.before-0.6.0') });
    expect(copy.opened.from).toBe(1);
    expect(await copy.query('SELECT value FROM one')).toEqual([{ value: 'kept' }]);
  });

  it('keeps the last three copies', async () => {
    // Somebody's own, older than every copy.
    const files = ['bbui.db.old', 'bbui.db.before-my-own-cleanup', 'bbui.db.before-0.4.0.bak'];
    for (const name of files) writeFileSync(join(dir, name), 'mine');
    const folders = ['bbui.db.before-folder', 'bbui.db.before-0.3.0'];
    for (const name of folders) mkdirSync(join(dir, name));
    const own = [...files, ...folders];
    for (const name of own) utimesSync(join(dir, name), 1, 1);
    const list = [one];
    await start(list, '0.5.0');
    for (const minor of [6, 7, 8, 9, 10]) {
      list.push(migration(list.length + 1, `m${minor}`));
      await start(list, `0.${minor}.0`);
    }
    const kept = ['0.8.0', '0.9.0', '0.10.0'].map((version) => `bbui.db.before-${version}`);
    expect(readdirSync(dir).sort()).toEqual(['bbui.db', ...own, ...kept].sort());
  });

  it('changes nothing when a migration fails', async () => {
    await start([one], '0.5.0');
    const broken = { version: 3, name: 'broken', sql: 'CREATE TABLE (' };
    expect(await refusal(open([one, two, broken], { appVersion: '0.6.0' }))).toContain(
      '0003_broken'
    );
    const db = await open([one]);
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
    expect(await tables(db)).toEqual(['one', 'schema_migrations']);
  });

  it('changes nothing when the copy fails', async () => {
    await start([one], '0.5.0');
    mkdirSync(join(dir, 'bbui.db.before-0.6.0'));
    expect(await refusal(open([one, two], { appVersion: '0.6.0' }))).toContain(
      `cannot copy ${path} to bbui.db.before-0.6.0: `
    );
    expect(readdirSync(dir).filter((name) => name.includes('.partial'))).toEqual([]);
    const db = await open([one]);
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
    expect(await tables(db)).toEqual(['one', 'schema_migrations']);
  });

  it('copies over what a killed copy left', async () => {
    await start([one], '0.5.0');
    const copy = join(dir, 'bbui.db.before-0.6.0');
    writeFileSync(`${copy}.partial`, readFileSync(path).subarray(0, 3000));
    writeFileSync(`${copy}.partial-journal`, 'left with it');
    expect((await start([one, two], '0.6.0')).schema).toBe(2);
    expect(copies()).toEqual(['bbui.db.before-0.6.0']);
    const db = await open([one], { at: copy });
    expect(await db.query('PRAGMA quick_check')).toEqual([{ quick_check: 'ok' }]);
  });

  // A real full disk: SQLite cleans up by itself after the other write errors.
  const unfit = freeSpace() > 100_000_000 || freeSpace() < 20_000_000;
  it.skipIf(unfit)('leaves nothing of a copy that fills the disk', async () => {
    const small = mkdtempSync(join(SMALL_VOLUME, 'bbui-sqlite-'));
    try {
      const at = join(small, 'bbui.db');
      const db = await open([one], { at });
      for (let row = 0; row < 100; row++) {
        await db.query('INSERT INTO one (value) VALUES ($1)', ['x'.repeat(50_000)]);
      }
      await db.close();
      // Room for half of the copy, which is more than SQLite keeps in memory.
      writeFileSync(join(small, 'ballast'), Buffer.alloc(freeSpace() - 3_000_000));
      expect(await refusal(open([one, two], { at, appVersion: '0.6.0' }))).toBe(
        `cannot copy ${at} to bbui.db.before-0.6.0: Error: database or disk is full`
      );
      expect(readdirSync(small).sort()).toEqual(['ballast', 'bbui.db']);
    } finally {
      rmSync(small, { recursive: true, force: true });
    }
  });

  it('replaces a copy together with the changes SQLite kept beside it', async () => {
    const copy = join(dir, 'bbui.db.before-0.6.0');
    const broken = { version: 2, name: 'broken', sql: 'CREATE TABLE (' };
    await start([one], '0.5.0');
    await refusal(open([one, broken], { appVersion: '0.6.0' }));
    // Somebody writes to that copy and is killed: the change stays in its -wal file.
    const edited = new DatabaseSync(copy);
    edited.exec("INSERT INTO one (value) VALUES ('edited')");
    const wal = readFileSync(`${copy}-wal`);
    edited.close();
    writeFileSync(`${copy}-wal`, wal);

    const before = await open([one]);
    await before.query('INSERT INTO one (value) VALUES ($1)', ['kept']);
    await before.close();
    await start([one, two], '0.6.0');
    const db = await open([one], { at: copy });
    expect(await db.query('SELECT value FROM one')).toEqual([{ value: 'kept' }]);
  });

  it('gives the copy the mode of the database', async () => {
    await start([one], '0.5.0');
    chmodSync(path, 0o600);
    await start([one, two], '0.6.0');
    expect(statSync(join(dir, 'bbui.db.before-0.6.0')).mode & 0o777).toBe(0o600);
  });

  it('refuses a newer schema, and names the copy that this version can read', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    await start([one, two, three], '0.7.0');
    const refused = 'the database is at schema 3, this BBUI knows up to 1: run a newer image';
    expect(await refusal(open([one]))).toBe(`${refused}, or restore bbui.db.before-0.6.0`);
    // The schema in the file's header (user_version) is still the newer one.
    expect(readFileSync(path).readUInt32BE(60)).toBe(3);
    rmSync(join(dir, 'bbui.db.before-0.6.0'));
    expect(await refusal(open([one]))).toBe(refused);
  });

  it('waits for a start that came first', async () => {
    await otherStart(300);
    const db = await open([one]);
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
    // The other start made no table `one`: this one ran nothing.
    expect(await tables(db)).toEqual(['schema_migrations']);
  });

  it('says that another BBUI may be at work', async () => {
    await otherStart(null);
    expect(await refusal(open([one], { lockWaitMs: 200 }))).toBe(
      `cannot open ${path}: database is locked. Another BBUI may be migrating it`
    );
  });

  it('refuses a directory it cannot use', async () => {
    const at = join(dir, 'none', 'bbui.db');
    expect(await refusal(open([one], { at }))).toBe(
      `cannot open ${at}: unable to open database file. Mount a directory that uid ${uid} can write at ${dirname(at)}, or set BBUI_DATABASE_URL`
    );
  });

  it.skipIf(uid === 0)('refuses a database it cannot write', async () => {
    await start([one], '0.5.0');
    const refused = `cannot open ${path}: attempt to write a readonly database. The file and its directory must belong to uid ${uid}`;
    chmodSync(path, 0o444);
    expect(await refusal(open([one]))).toBe(refused);
    chmodSync(path, 0o644);
    chmodSync(dir, 0o555);
    expect(await refusal(open([one]))).toBe(refused);
  });

  it.skipIf(uid === 0)('refuses a database it cannot read', async () => {
    await start([one], '0.5.0');
    chmodSync(path, 0o000);
    expect(await refusal(open([one]))).toBe(
      `cannot open ${path}: unable to open database file. The file and its directory must belong to uid ${uid}`
    );
  });

  // A copy restored as root, then opened by a newer image.
  it.skipIf(uid === 0)('refuses it before the copy and the first migration', async () => {
    await start([one], '0.5.0');
    chmodSync(path, 0o444);
    expect(await refusal(open([one, two], { appVersion: '0.6.0' }))).toBe(
      `cannot open ${path}: attempt to write a readonly database. The file and its directory must belong to uid ${uid}`
    );
    expect(copies()).toEqual([]);
  });

  it('gives no advice on the owner of a directory at the path', async () => {
    mkdirSync(path);
    expect(await refusal(open([one]))).toBe(
      `cannot open ${path}: unable to open database file. Mount a directory that uid ${uid} can write at ${dir}, or set BBUI_DATABASE_URL`
    );
  });

  it.skipIf(uid === 0)('refuses a directory it cannot look into', async () => {
    await start([one], '0.5.0');
    chmodSync(dir, 0o000);
    expect(await refusal(open([one]))).toBe(
      `cannot open ${path}: unable to open database file. The file and its directory must belong to uid ${uid}`
    );
  });

  it('refuses a file that is not a database', async () => {
    writeFileSync(path, 'users: {}\n'.repeat(100));
    expect(await refusal(open([one]))).toBe(`cannot open ${path}: file is not a database`);
  });

  it('closes the file', async () => {
    const db = await open([one]);
    expect(readdirSync(dir).sort()).toEqual(['bbui.db', 'bbui.db-shm', 'bbui.db-wal']);
    await db.close();
    expect(readdirSync(dir)).toEqual(['bbui.db']);
  });
});
