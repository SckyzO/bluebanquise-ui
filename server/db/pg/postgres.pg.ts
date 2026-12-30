import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommitUnknown, openDatabase, Outage, type Database } from '../database';
import { POSTGRES_MIGRATIONS } from '../migrations';
import { openPostgres } from '../postgres';
import {
  counters,
  createOpener,
  failure,
  increment,
  now,
  one,
  readCounters,
  refusal,
  Refused,
  setCounter,
  testTables,
  testWrites,
  three,
  two,
} from '../testing';

const servers = (process.env.BBUI_TEST_PG ?? '').split(' ').filter((url) => url !== '');
if (servers.length === 0) throw new Error('BBUI_TEST_PG names no server: run make test-pg');

async function tables(db: Database): Promise<unknown[]> {
  const rows = await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1"
  );
  return rows.map((row) => row.table_name);
}

/** A way to the server that can go silent, its connections open, or say something of its own. */
class Proxy {
  private readonly sockets: Socket[] = [];
  private readonly near = new Set<Socket>();
  private readonly server: Server;
  private lastWords: string | null = null;
  private afterLogin: Buffer | null = null;

  constructor(target: URL) {
    this.server = createServer({ allowHalfOpen: true }, (near) => {
      const far = connect({
        host: target.hostname,
        port: Number(target.port),
        allowHalfOpen: true,
      });
      // On both sides of the pipe, so that the two leave in one packet.
      far.on('data', () => this.afterLogin && near.cork());
      near.pipe(far).pipe(near);
      far.on('data', (chunk: Buffer) => {
        if (this.afterLogin === null) return;
        if (chunk.includes(ready)) {
          near.write(this.afterLogin);
          this.afterLogin = null;
        }
        near.uncork();
      });
      // After the pipe, which has already forwarded it.
      near.on('data', (chunk: Buffer) => {
        if (this.lastWords !== null && chunk.includes(this.lastWords)) this.silence();
      });
      this.near.add(near);
      near.on('close', () => this.near.delete(near));
      for (const socket of [near, far]) {
        socket.on('error', () => {});
        this.sockets.push(socket);
      }
    });
  }

  async listen(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as AddressInfo).port;
  }

  silence(): void {
    this.server.removeAllListeners('connection');
    this.server.on('connection', (socket: Socket) => this.sockets.push(socket));
    for (const socket of this.sockets) socket.unpipe().pause();
  }

  /** Goes silent once it has forwarded a statement that holds `words`. */
  silenceAfter(words: string): void {
    this.lastWords = words;
  }

  /** Sends these bytes to BBUI with the end of the next login. */
  sayAfterLogin(bytes: Buffer): void {
    this.afterLogin = bytes;
  }

  /** Sends these bytes to BBUI, on every connection. */
  say(bytes: Buffer): void {
    for (const socket of this.near) socket.write(bytes);
  }

  close(): void {
    for (const socket of this.sockets) socket.destroy();
    this.server.close();
  }
}

/** A message of the PostgreSQL protocol: its type, its length and its body. */
function message(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeInt32BE(4 + body.length, 1);
  return Buffer.concat([head, body]);
}

function authentication(code: number): Buffer {
  const body = Buffer.alloc(4);
  body.writeInt32BE(code);
  return message('R', body);
}

const ready = message('Z', Buffer.from('I'));
const goodbye = message('E', Buffer.from('SFATAL\0C57P01\0Mgoing away\0\0'));
const loggedIn = Buffer.concat([authentication(0), ready]);
const done = Buffer.concat([message('C', Buffer.from('OK\0')), message('Z', Buffer.from('T'))]);
const gssapi = authentication(7);
const badRows = message('T', Buffer.from([0xff, 0xff]));

describe('openPostgres on a server of ours', () => {
  let server: Server;
  let sockets: Socket[];
  afterEach(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });

  /** Refused by a server that gives these answers, one for each thing it reads, then says nothing. */
  async function refusedAfter(...answers: Buffer[]): Promise<string> {
    sockets = [];
    server = createServer((socket) => {
      sockets.push(socket);
      const left = [...answers];
      socket.on('error', () => {});
      socket.on('data', () => socket.write(left.shift() ?? ''));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const at = `postgresql://bbui:hush@127.0.0.1:${port}/bbui`;
    const options = { migrations: [one], appVersion: '0.5.0', now, lockWaitMs: 200, log: () => {} };
    const message = await refusal(openPostgres(at, options));
    const start = `cannot open the PostgreSQL database on 127.0.0.1:${port}: `;
    expect(message.slice(0, start.length)).toBe(start);
    return message.slice(start.length);
  }

  it('tells an answer that pg cannot read', async () => {
    // What a `gss` line of pg_hba.conf asks for.
    expect(await refusedAfter(gssapi)).toBe('Unknown authenticationOk message type 7');
  });

  it('tells a malformed answer', async () => {
    expect(await refusedAfter(loggedIn, badRows)).toMatch(/^[^\n]+$/);
  });

  it('gives up when the server goes silent after the login', async () => {
    const asked = performance.now();
    expect(await refusedAfter(loggedIn)).toBe('Query read timeout');
    expect(performance.now() - asked).toBeLessThan(5000);
  });

  it('gives up when the server goes silent before the lock', async () => {
    const asked = performance.now();
    expect(await refusedAfter(loggedIn, done, done)).toBe('Query read timeout');
    expect(performance.now() - asked).toBeLessThan(5500);
  });
});

describe.each(servers.map((url) => [new URL(url).hostname, url]))(
  'openPostgres on %s',
  (_, server) => {
    const proxies: Proxy[] = [];
    let admin: Client;
    let name: string;
    let url: string;

    beforeAll(async () => {
      admin = new Client(server);
      await admin.connect();
    });
    afterAll(() => admin.end());

    beforeEach(async () => {
      name = `test_${randomBytes(6).toString('hex')}`;
      await admin.query(`CREATE DATABASE ${name}`);
      url = to({ pathname: `/${name}` });
    });
    afterEach(async () => {
      await closeAll();
      for (const proxy of proxies.splice(0)) proxy.close();
    });

    /** The server's URL with these parts changed. */
    function to(parts: Partial<URL>): string {
      return Object.assign(new URL(server), parts).href;
    }

    const { keep, open, start, closeAll, logs } = createOpener((at, options) =>
      openPostgres(at ?? url, options)
    );

    /** Ends every connection to the database, as a server that stops does, and gives their number. */
    async function terminate(): Promise<number> {
      const { rows } = await admin.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
        [name]
      );
      return rows.length;
    }

    async function throughProxy(): Promise<{ proxy: Proxy; at: string }> {
      const proxy = new Proxy(new URL(server));
      proxies.push(proxy);
      const port = await proxy.listen();
      return { proxy, at: to({ hostname: '127.0.0.1', port: String(port), pathname: `/${name}` }) };
    }

    it('creates the tables', async () => {
      const db = await open([one]);
      expect(db.engine).toBe('postgresql');
      expect(db.opened).toEqual({ from: 0, schema: 1, copy: null });
      expect(await tables(db)).toEqual(['one', 'schema_migrations']);
      expect(await db.query('SELECT * FROM schema_migrations')).toEqual([
        { version: 1, name: 'one', applied_at: 1766000000000, app_version: '0.5.0' },
      ]);
    });

    it('leaves its own files alone', async () => {
      const db = await open([one]);
      await expect(db.forgetOverwritten()).resolves.toBeUndefined();
      expect(logs).toEqual([]);
    });

    it('opens it again without a change', async () => {
      await start([one], '0.5.0');
      expect(await start([one], '0.6.0')).toEqual({ from: 1, schema: 1, copy: null });
    });

    it('migrates it without a copy', async () => {
      const before = await open([one]);
      await before.query('INSERT INTO one (value) VALUES ($1)', ['kept']);
      await before.close();
      const db = await open([one, two], { appVersion: '0.6.0' });
      expect(db.opened).toEqual({ from: 1, schema: 2, copy: null });
      expect(await db.query('SELECT value FROM one')).toEqual([{ value: 'kept' }]);
    });

    it('changes nothing when a migration fails', async () => {
      await start([one], '0.5.0');
      const broken = { version: 3, name: 'broken', sql: 'CREATE TABLE (' };
      expect(await refusal(open([one, two, broken], { appVersion: '0.6.0' }))).toContain(
        'migration 0003_broken failed: '
      );
      const db = await open([one]);
      expect(db.opened).toEqual({ from: 1, schema: 1, copy: null });
      expect(await tables(db)).toEqual(['one', 'schema_migrations']);
    });

    it('refuses a newer schema', async () => {
      await start([one, two, three], '0.7.0');
      expect(await refusal(open([one]))).toBe(
        'the database is at schema 3, this BBUI knows up to 1: run a newer image, or restore your own copy'
      );
    });

    it('two starts at once migrate once', async () => {
      // Whatever the server's default: with this one, the start that waited would not see the other's work.
      await admin.query(
        `ALTER DATABASE ${name} SET default_transaction_isolation = 'repeatable read'`
      );
      const both = await Promise.all([open([one, two]), open([one, two])]);
      expect(both.map((db) => db.opened.from).sort()).toEqual([0, 2]);
      expect(await both[0].query('SELECT version FROM schema_migrations ORDER BY 1')).toEqual([
        { version: 1 },
        { version: 2 },
      ]);
    });

    it('says that another BBUI may be at work', async () => {
      const slow = { version: 1, name: 'slow', sql: 'SELECT pg_sleep(60)' };
      const { proxy, at } = await throughProxy();
      const first = refusal(open([slow], { at }));
      await vi.waitFor(async () => {
        const { rows } = await admin.query(
          `SELECT 1 FROM pg_locks JOIN pg_database ON pg_database.oid = database
         WHERE locktype = 'advisory' AND granted AND datname = $1`,
          [name]
        );
        expect(rows).toHaveLength(1);
      }, 5000);
      const { hostname } = new URL(server);
      expect(await refusal(open([one], { lockWaitMs: 200 }))).toBe(
        `cannot open the PostgreSQL database on ${hostname}:5432: canceling statement due to lock timeout. Another BBUI may be migrating it`
      );
      // The connection is cut in the middle of the migration: a reason, and no uncaught error.
      proxy.close();
      expect(await first).toMatch(/^migration 0001_slow failed: .*Connection terminated/);
    });

    it('a start that vanished holds nobody up', async () => {
      const { proxy, at } = await throughProxy();
      // The migrator reads the clock between two statements, once it has the lock.
      const clock = () => {
        proxy.silence();
        return now();
      };
      const first = refusal(open([one], { at, clock }));
      await vi.waitFor(async () => {
        const { rows } = await admin.query(
          `SELECT state, query FROM pg_stat_activity JOIN pg_locks USING (pid)
           WHERE locktype = 'advisory' AND granted AND datname = $1`,
          [name]
        );
        expect(rows).toEqual([{ state: 'idle in transaction', query: one.sql }]);
      }, 5000);
      expect((await open([one])).opened).toEqual({ from: 0, schema: 1, copy: null });
      // The first start hears nothing of it until its connection is cut.
      proxy.close();
      expect(await first).toContain('Connection terminated');
    });

    it('gives numbers for BIGINT', async () => {
      const deps = { appVersion: '0.5.0', now, log: () => {} };
      const db = keep(await openDatabase({ engine: 'postgresql', url }, deps));
      const visit = 1_766_000_000_000;
      await db.query('INSERT INTO users (name, last_visit) VALUES ($1, $2)', ['akim', visit]);
      expect(await db.query('SELECT * FROM users')).toEqual([{ name: 'akim', last_visit: visit }]);
    });

    it('has the same schema as SQLite', async () => {
      const deps = { appVersion: '0.5.0', now, log: () => {} };
      const dir = mkdtempSync(join(tmpdir(), 'bbui-pg-'));
      try {
        const sqlite = await openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, deps);
        const inSqlite = await sqlite.query(
          `SELECT t.name AS "table", c.name AS "column", c.type, c."notnull" = 0 AND c.pk = 0 AS nullable, c.pk AS key
           FROM sqlite_schema AS t, pragma_table_info(t.name) AS c
           WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%' ORDER BY t.name, c.cid`
        );
        await sqlite.close();
        const postgres = keep(await openDatabase({ engine: 'postgresql', url }, deps));
        const inPostgres = await postgres.query(
          `SELECT c.table_name AS "table", c.column_name AS "column",
             CASE c.data_type WHEN 'bigint' THEN 'INTEGER' ELSE upper(c.data_type) END AS type,
             CASE c.is_nullable WHEN 'YES' THEN 1 ELSE 0 END AS nullable,
             coalesce(k.ordinal_position::integer, 0) AS key
           FROM information_schema.columns AS c
           LEFT JOIN (information_schema.key_column_usage AS k
             JOIN information_schema.table_constraints AS p
               ON p.constraint_name = k.constraint_name AND p.table_name = k.table_name
                 AND p.constraint_type = 'PRIMARY KEY')
             ON k.table_name = c.table_name AND k.column_name = c.column_name
           WHERE c.table_schema = 'public' ORDER BY c.table_name COLLATE "C", c.ordinal_position`
        );
        expect(inPostgres).toEqual(inSqlite);
        expect(new Set(inSqlite.map((row) => row.table))).toEqual(
          new Set([
            'claim_hosts',
            'claims',
            'entries',
            'entry_hosts',
            'first_seen',
            'gaps',
            'plan_hosts',
            'plans',
            'revision',
            'schema_migrations',
            'users',
            'worker',
          ])
        );
      } finally {
        rmSync(dir, { recursive: true });
      }
    });

    describe('says why in one line, without the password', () => {
      const password = 'hush%2Fhush';
      it.each<[string, Partial<URL>, string, RegExp]>([
        ['a wrong password', { password }, '', /password authentication failed/],
        ['no such database', { pathname: '/nowhere' }, '', /database "nowhere" does not exist/],
        [
          'a closed port on localhost',
          { hostname: 'localhost', port: '1' },
          'localhost:1',
          /^ECONNREFUSED$/,
        ],
        ['an unknown host', { hostname: 'nowhere.invalid', password }, 'nowhere.invalid:5432', /./],
        [
          'no such sslrootcert',
          { search: '?sslmode=verify-full&sslrootcert=/no/ca.pem', password },
          '',
          /ENOENT.*\/no\/ca\.pem/,
        ],
        [
          'an unknown sslnegotiation',
          { search: '?sslnegotiation=maybe', password },
          '',
          /Invalid sslnegotiation value: "maybe"/,
        ],
        [
          'a port out of range',
          { search: '?port=99999', password },
          `${new URL(server).hostname}:99999`,
          /99999/,
        ],
        [
          'a port that is no number',
          { search: '?port=abc', password },
          `${new URL(server).hostname}:abc`,
          /NaN/,
        ],
        // The settings check the shape of the URL only.
        ['a password that is not UTF-8', { password: 'hush%FF' }, '', /URI malformed/],
      ])('%s', async (_case, parts, host, reason) => {
        const at = to(parts);
        const message = await refusal(open([one], { at }));
        const start = `cannot open the PostgreSQL database on ${host || new URL(at).host}: `;
        expect(message.slice(0, start.length)).toBe(start);
        expect(message.slice(start.length)).toMatch(reason);
        expect(message).not.toContain('\n');
        for (const secret of [new URL(at).password, 'hush']) expect(message).not.toContain(secret);
      });

      it('names the host and the port of the query', async () => {
        const at = to({ search: '?host=localhost&port=1' });
        expect(await refusal(open([one], { at }))).toContain(' on localhost:1: ');
      });

      it('a URL that does not parse', async () => {
        const at = 'postgresql://bbui:hush@db:port/bbui';
        expect(await refusal(open([one], { at }))).toBe(
          'cannot open the PostgreSQL database: its URL is not valid'
        );
      });
    });

    it('survives a server that stops', async () => {
      const db = await open([one]);
      await Promise.all([1, 2, 3].map(() => db.query('SELECT pg_sleep(0.2)')));
      expect(await terminate()).toBe(3);
      await vi.waitFor(() => expect(logs).toHaveLength(3), 5000);
      const { hostname } = new URL(server);
      expect(new Set(logs)).toEqual(
        new Set([
          `lost a connection to the PostgreSQL database on ${hostname}:5432: terminating connection due to administrator command`,
        ])
      );
      expect(await db.query('SELECT 1 AS one')).toEqual([{ one: 1 }]);
      expect(logs).toHaveLength(3);
    });

    it('opens new connections after its certificate has gone', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'bbui-pg-'));
      try {
        const ca = join(dir, 'ca.pem');
        writeFileSync(ca, 'a certificate');
        const db = await open([one], { at: `${url}?sslmode=disable&sslrootcert=${ca}` });
        // Five queries hold the whole pool, and a sixth waits for a connection.
        const sleeps = Array<string>(5).fill('SELECT pg_sleep(60)');
        const answers = Promise.allSettled(
          [...sleeps, 'SELECT 1 AS one'].map((sql) => db.query(sql))
        );
        await vi.waitFor(async () => {
          const { rows } = await admin.query(
            "SELECT query FROM pg_stat_activity WHERE datname = $1 AND state = 'active'",
            [name]
          );
          expect(rows).toEqual(sleeps.map((query) => ({ query })));
        }, 2000);
        rmSync(ca);
        expect(await terminate()).toBe(5);
        const message = 'terminating connection due to administrator command';
        const cut = { status: 'rejected', reason: expect.objectContaining({ message }) as unknown };
        // The pool opens the sixth one's connection outside any promise of ours.
        expect(await answers).toEqual([
          ...sleeps.map(() => cut),
          { status: 'fulfilled', value: [{ one: 1 }] },
        ]);
        // Six at once make it open the others, each for the query that asks.
        const six = await Promise.all([1, 2, 3, 4, 5, 6].map(() => db.query('SELECT 1 AS one')));
        expect(six).toEqual(Array(6).fill([{ one: 1 }]));
      } finally {
        rmSync(dir, { recursive: true });
      }
    });

    it('survives an answer that pg cannot read', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([one], { at });
      await db.query('SELECT 1');
      proxy.say(gssapi);
      await vi.waitFor(() => expect(logs).toHaveLength(1), 5000);
      expect(logs[0]).toMatch(/^lost a connection to .*: Unknown authenticationOk message type 7$/);
      expect(await db.query('SELECT 1 AS one')).toEqual([{ one: 1 }]);
    });

    it('lets a migration take longer than the wait for the lock', async () => {
      const slow = { version: 1, name: 'slow', sql: 'SELECT pg_sleep(3.5)' };
      expect((await open([slow], { lockWaitMs: 200 })).opened.schema).toBe(1);
    });

    it('gives up on a server that says nothing', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([one], { at });
      await db.query('SELECT 1');
      proxy.silence();
      const asked = performance.now();
      await expect(db.query('SELECT 1')).rejects.toThrow('Query read timeout'); // on a connection it had
      await expect(db.query('SELECT 1')).rejects.toThrow('timeout'); // on a new one
      expect(performance.now() - asked).toBeLessThan(7000);
      expect(await refusal(open([one], { at }))).toContain('timeout');
    });

    testTables(() => open(POSTGRES_MIGRATIONS));
    testWrites(() => open([counters]));

    it('a connection lost as the write gets it', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([counters], { at });
      proxy.sayAfterLogin(goodbye);
      expect(await failure(db.write(increment))).toStrictEqual(new Outage('going away'));
      await db.write(increment);
      expect(await readCounters(db)).toEqual([1, 0]);
    });

    it('a statement that never ends holds nobody up', async () => {
      const db = await open([counters]);
      const stuck = db.write((tx) => tx.query('SELECT pg_sleep(60)'));
      expect(await failure(stuck)).toStrictEqual(
        new Outage('canceling statement due to statement timeout')
      );
      await db.write(increment);
      expect(await readCounters(db)).toEqual([1, 0]);
    });

    it('a connection lost between two statements', async () => {
      const db = await open([counters]);
      const writing = db.write(async (tx) => {
        await setCounter(tx, 1, 5);
        await terminate();
        await setCounter(tx, 2, 5);
      });
      const error = await failure(writing);
      expect(error).toBeInstanceOf(Outage);
      expect((error as Outage).message).toBe('terminating connection due to administrator command');
      expect(await readCounters(db)).toEqual([0, 0]);
      await db.write(increment);
      expect(await readCounters(db)).toEqual([1, 0]);
    });

    it('a transaction the server closed while BBUI was stuck is an outage', async () => {
      const db = await open([counters]);
      const writing = db.write(async (tx) => {
        await setCounter(tx, 1, 5);
        // Nothing runs meanwhile, not even what reads the server's goodbye.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3500);
        await setCounter(tx, 2, 5);
      });
      expect(await failure(writing)).toBeInstanceOf(Outage);
      await db.write(increment);
      expect(await readCounters(db)).toEqual([1, 0]);
    });

    it('a client that vanished holds nobody up', async () => {
      const { proxy, at } = await throughProxy();
      const [vanishing, db] = [await open([counters], { at }), await open([counters])];
      let vanished = () => {};
      const silent = new Promise<void>((resolve) => (vanished = resolve));
      const lost = failure(
        vanishing.write(async (tx) => {
          await setCounter(tx, 1, 5);
          proxy.silence();
          vanished();
          await setCounter(tx, 2, 5);
        })
      );
      await silent;
      const asked = performance.now();
      const outages: string[] = [];
      let error: unknown;
      do {
        error = await failure(db.write(increment));
        if (error === null) break;
        expect(error).toBeInstanceOf(Outage);
        outages.push((error as Outage).message);
      } while (performance.now() - asked < 5000);
      expect(error).toBeNull();
      expect(performance.now() - asked).toBeLessThan(5000);
      expect(outages).toEqual(['canceling statement due to lock timeout']);
      expect(await readCounters(db)).toEqual([1, 0]);
      expect(await lost).toBeInstanceOf(Outage);
    });

    it('a refusal costs no connection', async () => {
      const db = await open([counters]);
      const connection = () => db.write((tx) => tx.query('SELECT pg_backend_pid() AS pid'));
      const first = await connection();
      for (let round = 0; round < 10; round += 1) {
        await failure(db.write(() => Promise.reject(new Refused())));
        await failure(db.write((tx) => tx.query('SELECT * FROM nowhere')));
      }
      expect(await connection()).toEqual(first);
    });

    it('a connection lost during the commit', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([counters], { at });
      // With the end of the statement: the BEGIN of a write says READ COMMITTED.
      proxy.silenceAfter('COMMIT\0');
      const error = await failure(db.write(increment));
      expect(error).toBeInstanceOf(CommitUnknown);
      expect(error).not.toBeInstanceOf(Outage);
      // This time it was: only the answer was lost.
      expect(await readCounters(await open([counters]))).toEqual([1, 0]);
    });

    it('a server that says nothing is an outage', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([counters], { at });
      await db.write(increment);
      proxy.silence();
      // On the connection it had, then on a new one.
      for (let round = 0; round < 2; round += 1) {
        const asked = performance.now();
        expect(await failure(db.write(increment))).toBeInstanceOf(Outage);
        expect(performance.now() - asked).toBeLessThan(5000);
      }
    });

    it('closes while the server says nothing', async () => {
      const { proxy, at } = await throughProxy();
      const db = await open([one], { at });
      await Promise.all([1, 2].map(() => db.query('SELECT pg_sleep(0.2)')));
      proxy.silence();
      const cut = expect(db.query('SELECT 1')).rejects.toThrow('Connection terminated');
      await new Promise(setImmediate); // the pool gives it a connection
      const stopped = performance.now();
      await db.close();
      expect(performance.now() - stopped).toBeLessThan(2000);
      await cut;
    });
  }
);
