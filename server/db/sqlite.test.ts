import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statfsSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Outage, type Database } from './database';
import { SQLITE_MIGRATIONS, type Migration } from './migrations';
import { backupSqlite, openSqlite } from './sqlite';
import {
  counters,
  createOpener,
  failure,
  increment,
  migration,
  one,
  readCounters,
  refusal,
  Refused,
  testTables,
  testWrites,
  three,
  two,
} from './testing';

/** What a test makes of the file system under a backup. */
const fileSystem = vi.hoisted(() => ({
  /** False on one with no hard links, as a CIFS mount can be: `link` is refused there. */
  links: true,
  /** Somebody takes the name just before the link. */
  takenAtLink: false,
  /** Runs when the copy clears its way, then only once. */
  onRemove: null as (() => void) | null,
}));
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    linkSync: (from: string, to: string) => {
      if (fileSystem.takenAtLink) fs.writeFileSync(to, 'mine');
      if (fileSystem.links) return fs.linkSync(from, to);
      throw Object.assign(new Error('EPERM: operation not permitted, link'), { code: 'EPERM' });
    },
    rmSync: (...args: Parameters<typeof fs.rmSync>) => {
      const hook = fileSystem.onRemove;
      fileSystem.onRemove = null;
      hook?.();
      fs.rmSync(...args);
    },
  };
});

const uid = process.getuid?.();
/** 64 MB in a container, unless it is started with another size. */
const SMALL_VOLUME = '/dev/shm';
function freeSpace(): number {
  const { bavail, bsize } = statfsSync(SMALL_VOLUME);
  return bavail * bsize;
}
const children: ChildProcess[] = [];
let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-sqlite-'));
  path = join(dir, 'bbui.db');
});

afterEach(async () => {
  Object.assign(fileSystem, { links: true, takenAtLink: false, onRemove: null });
  for (const child of children.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    child.kill('SIGKILL');
    await once(child, 'exit');
  }
  await closeAll();
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
});

const { open, start, closeAll } = createOpener((at, options) => openSqlite(at ?? path, options));

async function tables(db: Database): Promise<unknown[]> {
  const rows = await db.query(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );
  return rows.map((row) => row.name);
}

const copies = () => readdirSync(dir).filter((name) => name.includes('.before-'));

/**
 * Another process that takes the lock of the database, runs `sql`, and commits after `holdMs`, or
 * never. It ends with this process, whatever happens here.
 */
async function otherProcess(sql: string, holdMs: number | null): Promise<void> {
  const script = `
    const { DatabaseSync } = require('node:sqlite');
    // The start under test reads the file while it waits, and a COMMIT with no timeout fails on that.
    const db = new DatabaseSync(process.argv[1], { timeout: 5000 });
    db.exec('BEGIN IMMEDIATE;' + process.argv[2]);
    process.stdin.on('end', () => process.exit()).resume();
    console.log('locked');
    const holdMs = ${holdMs};
    if (holdMs !== null) setTimeout(() => { db.exec('COMMIT'); process.exit(); }, holdMs);
  `;
  const child = spawn(process.execPath, ['-e', script, path, sql], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  children.push(child);
  const ended = once(child, 'exit').then(() => {
    throw new Error('the other process ended before it had the lock');
  });
  await Promise.race([once(child.stdout, 'data'), ended]);
  ended.catch(() => {}); // from here on, it may end
}

/** Another BBUI at work: it creates `schema_migrations` with version 1 in it. */
const otherStart = (holdMs: number | null) =>
  otherProcess(
    `CREATE TABLE schema_migrations (version INTEGER NOT NULL PRIMARY KEY, name TEXT NOT NULL,
       applied_at INTEGER NOT NULL, app_version TEXT NOT NULL) STRICT;
     INSERT INTO schema_migrations VALUES (1, 'one', 1, '0.5.0');`,
    holdMs
  );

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
    expect(await tables(db)).toEqual([
      'claim_hosts',
      'claims',
      'entries',
      'entry_hosts',
      'first_seen',
      'revision',
      'schema_migrations',
      'users',
    ]);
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
      copy: 'bbui.db.schema-1.before-0.6.0',
    });
    expect(copies()).toEqual(['bbui.db.schema-1.before-0.6.0']);
    const copy = await open([one], { at: join(dir, 'bbui.db.schema-1.before-0.6.0') });
    expect(copy.opened.from).toBe(1);
    expect(await copy.query('SELECT value FROM one')).toEqual([{ value: 'kept' }]);
  });

  it('two builds of one version keep a copy each', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    await start([one, two, three], '0.6.0');
    const [first, second] = ['bbui.db.schema-1.before-0.6.0', 'bbui.db.schema-2.before-0.6.0'];
    expect(copies().sort()).toEqual([first, second]);
    expect((await open([one], { at: join(dir, first) })).opened.from).toBe(1);
    expect((await open([one, two], { at: join(dir, second) })).opened.from).toBe(2);
  });

  it('keeps the last three copies', async () => {
    // Somebody's own, older than every copy.
    const files = [
      'bbui.db.old',
      'bbui.db.schema-1.before-mine',
      'bbui.db.schema-1.before-0.4.0.bak',
      'bbui.db.before-0.4.0',
    ];
    for (const name of files) writeFileSync(join(dir, name), 'mine');
    const folder = 'bbui.db.schema-1.before-0.3.0';
    mkdirSync(join(dir, folder));
    const own = [...files, folder];
    for (const name of own) utimesSync(join(dir, name), 1, 1);
    const list = [one];
    await start(list, '0.5.0');
    for (const minor of [6, 7, 8, 9, 10]) {
      list.push(migration(list.length + 1, `m${minor}`));
      await start(list, `0.${minor}.0`);
    }
    const kept = ['3.before-0.8.0', '4.before-0.9.0', '5.before-0.10.0'].map(
      (end) => `bbui.db.schema-${end}`
    );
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
    mkdirSync(join(dir, 'bbui.db.schema-1.before-0.6.0'));
    expect(await refusal(open([one, two], { appVersion: '0.6.0' }))).toContain(
      `cannot copy ${path} to bbui.db.schema-1.before-0.6.0: `
    );
    expect(readdirSync(dir).filter((name) => name.includes('.partial'))).toEqual([]);
    const db = await open([one]);
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
    expect(await tables(db)).toEqual(['one', 'schema_migrations']);
  });

  it('copies over what a killed copy left', async () => {
    await start([one], '0.5.0');
    const copy = join(dir, 'bbui.db.schema-1.before-0.6.0');
    writeFileSync(`${copy}.partial`, readFileSync(path).subarray(0, 3000));
    writeFileSync(`${copy}.partial-journal`, 'left with it');
    expect((await start([one, two], '0.6.0')).schema).toBe(2);
    expect(copies()).toEqual(['bbui.db.schema-1.before-0.6.0']);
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
        `cannot copy ${at} to bbui.db.schema-1.before-0.6.0: Error: database or disk is full`
      );
      expect(readdirSync(small).sort()).toEqual(['ballast', 'bbui.db']);
    } finally {
      rmSync(small, { recursive: true, force: true });
    }
  });

  it('replaces a copy together with the changes SQLite kept beside it', async () => {
    const copy = join(dir, 'bbui.db.schema-1.before-0.6.0');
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
    expect(statSync(join(dir, 'bbui.db.schema-1.before-0.6.0')).mode & 0o777).toBe(0o600);
  });

  it('refuses a newer schema, and names a copy this version reads', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    await start([one, two, three], '0.7.0');
    const refused = (known: number) =>
      `the database is at schema 3, this BBUI knows up to ${known}: run a newer image`;
    const restore = (known: number, name: string) => `${refused(known)}, or restore ${name}`;
    expect(await refusal(open([one]))).toBe(restore(1, 'bbui.db.schema-1.before-0.6.0'));
    // The schema in the file's header (user_version) is still the newer one.
    expect(readFileSync(path).readUInt32BE(60)).toBe(3);

    // Two more at schema 1: the most recent is named, whatever its version.
    const [recent, old] = ['bbui.db.schema-1.before-0.5.1', 'bbui.db.schema-1.before-0.9.0'];
    for (const name of [recent, old]) writeFileSync(join(dir, name), 'a copy');
    const later = Date.now() / 1000 + 60;
    utimesSync(join(dir, recent), later, later);
    utimesSync(join(dir, old), 1, 1);
    expect(await refusal(open([one]))).toBe(restore(1, recent));
    // The most recent copy this version reads, even with one at a higher schema.
    expect(await refusal(open([one, two]))).toBe(restore(2, recent));

    for (const name of [recent, old, 'bbui.db.schema-1.before-0.6.0']) rmSync(join(dir, name));
    expect(await refusal(open([one]))).toBe(refused(1));
  });

  it('names the copy made after a rollback, not one of the history that was left', async () => {
    const copy = (name: string) => join(dir, `bbui.db.schema-${name}`);
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    await start([one, two, three], '0.7.0');
    utimesSync(copy('1.before-0.6.0'), 1, 1);
    utimesSync(copy('2.before-0.7.0'), 2, 2);
    // Back to schema 1, as the README says: the files beside the database go with it.
    for (const end of ['', '-wal', '-shm']) rmSync(`${path}${end}`, { force: true });
    copyFileSync(copy('1.before-0.6.0'), path);
    const back = await open([one]);
    await back.query('INSERT INTO one (value) VALUES ($1)', ['after the rollback']);
    await back.close();
    // An upgrade that skips 0.6.0.
    await start([one, two, three], '0.7.0');

    expect(await refusal(open([one, two]))).toMatch(
      / or restore bbui\.db\.schema-1\.before-0\.7\.0$/
    );
    const db = await open([one], { at: copy('1.before-0.7.0') });
    expect(await db.query('SELECT value FROM one')).toEqual([{ value: 'after the rollback' }]);
  });

  it('names no file that SQLite or a killed copy left beside one', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    const later = Date.now() / 1000 + 60;
    for (const end of ['-wal', '-shm', '-journal', '-rc.1.partial']) {
      const file = join(dir, `bbui.db.schema-1.before-0.6.0${end}`);
      writeFileSync(file, 'left there');
      utimesSync(file, later, later);
    }
    expect(await refusal(open([one]))).toMatch(/ or restore bbui\.db\.schema-1\.before-0\.6\.0$/);
  });

  it('names the later version when two copies have one time', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    const later = Date.now() / 1000 + 60;
    const add = (version: string) => {
      const file = join(dir, `bbui.db.schema-1.before-${version}`);
      writeFileSync(file, 'a copy');
      utimesSync(file, later, later);
    };
    const named = (version: string) =>
      new RegExp(` or restore bbui\\.db\\.schema-1\\.before-${version}$`);
    add('0.9.0');
    add('0.10.0');
    expect(await refusal(open([one]))).toMatch(named('0.10.0'));
    // Listed between the two others, by its characters: the order of the listing is not the answer.
    add('0.11.0');
    expect(await refusal(open([one]))).toMatch(named('0.11.0'));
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
    const refused = `cannot open ${path}: attempt to write a readonly database. The file and its directory must belong to uid ${uid} and be mounted writable`;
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
      `cannot open ${path}: unable to open database file. The file and its directory must belong to uid ${uid} and be mounted writable`
    );
  });

  // A copy restored as root, then opened by a newer image.
  it.skipIf(uid === 0)('refuses it before the copy and the first migration', async () => {
    await start([one], '0.5.0');
    chmodSync(path, 0o444);
    expect(await refusal(open([one, two], { appVersion: '0.6.0' }))).toBe(
      `cannot open ${path}: attempt to write a readonly database. The file and its directory must belong to uid ${uid} and be mounted writable`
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
      `cannot open ${path}: unable to open database file. The file and its directory must belong to uid ${uid} and be mounted writable`
    );
  });

  it.skipIf(uid === 0)('still refuses a newer schema when it cannot list the copies', async () => {
    await start([one], '0.5.0');
    await start([one, two], '0.6.0');
    chmodSync(dir, 0o311);
    expect(await refusal(open([one]))).toBe(
      `the database is at schema 2, this BBUI knows up to 1: run a newer image, or restore a copy (cannot list ${dir}: Error: EACCES: permission denied, scandir '${dir}')`
    );
  });

  it('refuses a file that is not a database', async () => {
    writeFileSync(path, 'users: {}\n'.repeat(100));
    expect(await refusal(open([one]))).toBe(`cannot open ${path}: file is not a database`);
  });

  /** A table and another one that refers to it, with a row in each. */
  const family: Migration = {
    version: 1,
    name: 'family',
    sql: `CREATE TABLE parents (id INTEGER PRIMARY KEY, name TEXT) STRICT;
      CREATE TABLE children (
        parent INTEGER NOT NULL REFERENCES parents (id) ON DELETE CASCADE
      ) STRICT;
      INSERT INTO parents VALUES (1, 'kept');
      INSERT INTO children VALUES (1);`,
  };

  it('foreign keys hold after a migration that rebuilds a parent table', async () => {
    await start([family], '0.5.0');
    const rebuild: Migration = {
      version: 2,
      name: 'rebuild',
      sql: `CREATE TABLE new_parents (id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
        INSERT INTO new_parents SELECT id, name FROM parents;
        DROP TABLE parents;
        ALTER TABLE new_parents RENAME TO parents;`,
    };
    const db = await open([family, rebuild], { appVersion: '0.6.0' });
    expect(await db.query('SELECT parent FROM children')).toEqual([{ parent: 1 }]);
    await expect(db.query('INSERT INTO children VALUES (2)')).rejects.toThrow('FOREIGN KEY');
  });

  it('refuses a migration that leaves an orphan', async () => {
    await start([family], '0.5.0');
    const orphan: Migration = { version: 2, name: 'orphan', sql: 'DELETE FROM parents;' };
    expect(await refusal(open([family, orphan], { appVersion: '0.6.0' }))).toBe(
      `cannot open ${path}: a row of children refers to a row of parents that does not exist`
    );
    const db = await open([family]);
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
    expect(await db.query('SELECT name FROM parents')).toEqual([{ name: 'kept' }]);
  });

  it('opens a database at its schema, whatever a hand left in it', async () => {
    await start([family], '0.5.0');
    // As the sqlite3 tool, which leaves the keys off.
    const hand = new DatabaseSync(path, { enableForeignKeyConstraints: false });
    hand.exec('DELETE FROM parents');
    hand.close();
    const db = await open([family], { appVersion: '0.6.0' });
    expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
  });

  it('closes the file', async () => {
    const db = await open([one]);
    expect(readdirSync(dir).sort()).toEqual(['bbui.db', 'bbui.db-shm', 'bbui.db-wal']);
    await db.close();
    expect(readdirSync(dir)).toEqual(['bbui.db']);
  });
});

describe("BBUI's tables on SQLite", () => {
  testTables(() => open(SQLITE_MIGRATIONS));
});

describe('write on SQLite', () => {
  testWrites(() => open([counters]));

  it('a rollback that fails does not hide why it was asked', async () => {
    const db = await open([counters]);
    const refused = new Refused();
    const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
    try {
      const writing = db.write(() => {
        exec.mockImplementationOnce(() => {
          throw new Error('disk I/O error');
        });
        return Promise.reject(refused);
      });
      expect(await failure(writing)).toBe(refused);
      expect(exec).toHaveBeenLastCalledWith('ROLLBACK');
    } finally {
      exec.mockRestore();
    }
  });

  // Node gives it the code of a closed database.
  it('a parameter too many is a refusal', async () => {
    const db = await open([counters]);
    const error = await failure(db.query('SELECT $1 AS a', [1, 2]));
    expect(error).toHaveProperty('code', 'ERR_INVALID_STATE');
    expect(error).not.toBeInstanceOf(Outage);
  });

  it('a database locked by another process is an outage', async () => {
    const db = await open([counters]);
    await otherProcess('', null);
    const statement = 'UPDATE counters SET value = 5';
    for (const asked of [() => db.write(increment), () => db.query(statement)]) {
      const error = await failure(asked());
      expect(error).toBeInstanceOf(Outage);
      expect((error as Outage).message).toBe('database is locked');
    }
    const [other] = children;
    other?.kill('SIGKILL');
    if (other) await once(other, 'exit');
    await db.write(increment);
    expect(await readCounters(db)).toEqual([1, 0]);
  });
});

describe('backupSqlite', () => {
  let to: string;
  beforeEach(() => {
    to = join(dir, 'kept.db');
  });

  /** A database that stays open, as under a server. */
  async function served(): Promise<Database> {
    const db = await open([one]);
    await db.query('INSERT INTO one (value) VALUES ($1)', ['kept']);
    return db;
  }

  async function expectWhole(file: string): Promise<void> {
    const copy = await open([one], { at: file });
    expect(await copy.query('PRAGMA quick_check')).toEqual([{ quick_check: 'ok' }]);
    expect(await copy.query("SELECT value FROM one WHERE value = 'kept'")).toEqual([
      { value: 'kept' },
    ]);
  }

  const partials = () => readdirSync(dir).filter((name) => name.includes('.partial'));

  it('holds the last committed row of an open database', async () => {
    await served();
    chmodSync(path, 0o600);
    await backupSqlite(path, to);
    expect(partials()).toEqual([]);
    expect(statSync(to).mode & 0o777).toBe(0o600);
    await expectWhole(to);
  });

  it('ends while the server writes', async () => {
    const db = await served();
    // Some 3,000 pages.
    await db.query(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
       INSERT INTO one (value) SELECT hex(zeroblob(2000)) FROM n`
    );
    const writer = new DatabaseSync(path);
    const insert = writer.prepare("INSERT INTO one (value) VALUES ('during')");
    let written = 0;
    const writing = setInterval(() => {
      insert.run();
      written++;
    }, 1);
    try {
      const late = sleep(5000, 'still copying', { ref: false });
      expect(await Promise.race([backupSqlite(path, to), late])).toBeUndefined();
      expect(written).toBeGreaterThan(0);
    } finally {
      clearInterval(writing);
      writer.close();
    }
    await expectWhole(to);
  }, 10_000);

  it('is not stopped by what a killed backup left', async () => {
    await served();
    writeFileSync(`${to}.partial`, readFileSync(path).subarray(0, 3000));
    await backupSqlite(path, to);
    expect(partials()).toEqual([]);
    await expectWhole(to);
  });

  it('refuses a file that exists, and keeps it', async () => {
    await served();
    writeFileSync(to, 'mine');
    writeFileSync(`${to}-wal`, 'beside it');
    expect(await refusal(backupSqlite(path, to))).toBe(`${to} already exists`);
    expect(readFileSync(to, 'utf8')).toBe('mine');
    expect(readFileSync(`${to}-wal`, 'utf8')).toBe('beside it');
  });

  it('refuses a link that leads nowhere', async () => {
    await served();
    symlinkSync(join(dir, 'nowhere'), to);
    expect(await refusal(backupSqlite(path, to))).toBe(`${to} already exists`);
  });

  it('keeps a file that appears while it copies', async () => {
    await served();
    // The copy is under way when the call returns.
    const copying = refusal(backupSqlite(path, to));
    writeFileSync(to, 'mine');
    expect(await copying).toBe(`${to} already exists`);
    expect(readFileSync(to, 'utf8')).toBe('mine');
    expect(partials()).toEqual([]);
  });

  it('keeps a file that takes the name as the copy gets it', async () => {
    await served();
    fileSystem.takenAtLink = true;
    expect(await refusal(backupSqlite(path, to))).toBe(`${to} already exists`);
    expect(readFileSync(to, 'utf8')).toBe('mine');
    expect(partials()).toEqual([]);
  });

  it('refuses a taken name before it touches anything', async () => {
    await served();
    writeFileSync(to, 'mine');
    writeFileSync(`${to}.partial`, 'of another backup');
    expect(await refusal(backupSqlite(path, to))).toBe(`${to} already exists`);
    expect(readFileSync(`${to}.partial`, 'utf8')).toBe('of another backup');
  });

  it.each([
    ['as it is written', (file: string) => file],
    ['through a link', (file: string) => join(dir, 'link', basename(file))],
  ])('refuses to clear away the database itself, %s', async (_, written) => {
    const database = join(dir, 'x.partial');
    await (await open([one], { at: database })).close();
    symlinkSync(dir, join(dir, 'link'));
    const file = written(join(dir, 'x'));
    expect(await refusal(backupSqlite(database, file))).toBe(
      `cannot write ${file}: ${file}.partial is the database`
    );
    expect((await open([one], { at: database })).opened.from).toBe(1);
  });

  it('says which copy failed when the database is locked', async () => {
    // With a rollback journal, unlike BBUI's, a writer can shut readers out.
    const other = new DatabaseSync(path);
    other.exec('CREATE TABLE one (value TEXT) STRICT');
    fileSystem.onRemove = () => other.exec('BEGIN EXCLUSIVE');
    try {
      expect(await refusal(backupSqlite(path, to))).toContain(`cannot copy ${path} to ${to}: `);
    } finally {
      other.close();
    }
    expect(readdirSync(dir)).toEqual(['bbui.db']);
  });

  it('writes where the file system has no hard links', async () => {
    await served();
    fileSystem.links = false;
    await backupSqlite(path, to);
    expect(partials()).toEqual([]);
    await expectWhole(to);
  });

  it('keeps a file that appears there too', async () => {
    await served();
    fileSystem.links = false;
    const copying = refusal(backupSqlite(path, to));
    writeFileSync(to, 'mine');
    expect(await copying).toBe(`${to} already exists`);
    expect(readFileSync(to, 'utf8')).toBe('mine');
  });

  it('says that it cannot write there, and leaves nothing', async () => {
    await served();
    const at = join(dir, 'none', 'kept.db');
    const before = readdirSync(dir).sort();
    expect(await refusal(backupSqlite(path, at))).toBe(
      `cannot write ${at}: unable to open database file`
    );
    expect(readdirSync(dir).sort()).toEqual(before);
  });

  it('creates no database where there is none', async () => {
    expect(await refusal(backupSqlite(path, to))).toContain(`cannot open ${path}: `);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('says that the source is not a database', async () => {
    writeFileSync(path, 'users: {}\n'.repeat(100));
    expect(await refusal(backupSqlite(path, to))).toBe(
      `cannot open ${path}: file is not a database`
    );
    expect(readdirSync(dir)).toEqual(['bbui.db']);
  });
});
