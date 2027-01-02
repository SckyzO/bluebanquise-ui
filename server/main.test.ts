import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { once } from 'node:events';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { connect, createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyPassword } from './auth/hash';
import { openDatabase, Outage } from './db/database';
import { createRepository, type Repository } from './db/repository';
import { createMetrics } from './http/metrics';
import { createStartingHandler } from './http/starting';
import {
  describeDatabase,
  dropRemovedTexts,
  main,
  showRevision,
  type Io,
  type Paths,
} from './main';
import { PACKS_URL, quietWorld } from './testing/cluster';
import { send } from './testing/http';
import { playedPacks } from './testing/packs';
import { freePort } from './testing/port';
import { writeFixtureDist } from './testing/site';

let appDir: string;
let paths: Paths;
let out: string[];
let err: string[];

const unread = () => Promise.reject(new Error('this command reads nothing'));
const noInput: Io['input'] = { terminal: false, ask: unread, all: unread };

function makeIo(
  waitForStop: () => Promise<void> = () => Promise.resolve(),
  input: Io['input'] = noInput
): Io {
  return { out: (l) => out.push(l), err: (l) => err.push(l), waitForStop, input };
}

beforeEach(() => {
  appDir = mkdtempSync(join(tmpdir(), 'bbui-main-'));
  writeFixtureDist(join(appDir, 'dist'));
  writeFileSync(join(appDir, 'built-in.template'), '{"clusterName":"${BBUI_CLUSTER_NAME}"}');
  paths = {
    dist: join(appDir, 'dist'),
    builtInTemplate: join(appDir, 'built-in.template'),
    mountedTemplate: join(appDir, 'mounted.template'),
    legacyTemplate: join(appDir, 'legacy.template'),
  };
  out = [];
  err = [];
});

afterEach(() => rmSync(appDir, { recursive: true, force: true }));

const listen = (port: number) => ({ BBUI_LISTEN: `127.0.0.1:${port}` });

/** Fails when something still listens on the port. */
async function expectFree(port: number): Promise<void> {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', resolve);
  });
  probe.close();
}

describe('main', () => {
  it('refuses an unknown command with exit code 2', async () => {
    expect(await main(['nope'], {}, makeIo(), paths)).toBe(2);
    expect(err).toEqual([
      'bbui: unknown command "nope": the commands are serve, healthcheck, hash-password and backup',
    ]);
  });

  it('reports a bad BBUI_LISTEN', async () => {
    expect(await main([], { BBUI_LISTEN: '8080' }, makeIo(), paths)).toBe(1);
    expect(err).toEqual(['bbui: BBUI_LISTEN must be <host>:<port>, got "8080"']);
  });

  it('reports a port that is already taken', async () => {
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address() as { port: number };
    try {
      expect(await main([], listen(port), makeIo(), paths)).toBe(1);
      expect(err).toHaveLength(1);
      expect(err[0]).toContain('is already taken');
    } finally {
      holder.close();
    }
  });

  it('reports an index.html without the base path meta', async () => {
    writeFileSync(join(appDir, 'dist', 'index.html'), '<html></html>');
    expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(1);
    expect(err[0]).toContain('bbui-base-path');
  });

  it('reports a missing dist/ in one line', async () => {
    rmSync(paths.dist, { recursive: true });
    expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(1);
    expect(err).toEqual([`bbui: cannot read ${join(paths.dist, 'index.html')}: ENOENT`]);
  });

  it('reports a missing dist/index.html in one line', async () => {
    rmSync(join(paths.dist, 'index.html'));
    expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(1);
    expect(err).toEqual([`bbui: cannot read ${join(paths.dist, 'index.html')}: ENOENT`]);
  });

  // root reads anything, so the permission check cannot fail there.
  it.skipIf(process.getuid?.() === 0)('reports a template it is not allowed to reach', async () => {
    const locked = join(appDir, 'locked');
    mkdirSync(locked);
    writeFileSync(join(locked, 'config.json.template'), '{}');
    chmodSync(locked, 0o000);
    paths.mountedTemplate = join(locked, 'config.json.template');
    try {
      expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(1);
      expect(err).toEqual([`bbui: cannot read ${paths.mountedTemplate}: EACCES`]);
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  it('reports a template that cannot be read', async () => {
    mkdirSync(paths.mountedTemplate);
    expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(1);
    expect(err).toEqual([`bbui: cannot read ${paths.mountedTemplate}: EISDIR`]);
  });

  it('warns when the template comes from the legacy path', async () => {
    writeFileSync(paths.legacyTemplate, '{}');
    expect(await main([], listen(await freePort()), makeIo(), paths)).toBe(0);
    expect(err).toHaveLength(1);
    expect(err[0]).toContain('/etc/nginx/templates/config.json.template');
    expect(err[0]).toContain('/etc/bluebanquise-ui/config.json.template');
  });

  it('probes the address whatever the live settings say', async () => {
    const port = await freePort();
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const serving = main(
      [],
      listen(port),
      makeIo(() => stopped),
      paths
    );
    await expect.poll(() => out.length).toBe(1);
    const env = { ...listen(port), BBUI_MODE: 'live', BBUI_LOKI_API: 'ftp://loki' };
    expect(await main(['healthcheck'], env, makeIo(), paths)).toBe(0);
    expect(err).toEqual([]);
    stop();
    expect(await serving).toBe(0);
  });

  it("is the demo when nothing is set, with every tool and the demo's cluster", async () => {
    // Neither value can come from the build: the server has to write both.
    const index = join(paths.dist, 'index.html');
    const built = readFileSync(index, 'utf8');
    writeFileSync(
      index,
      built
        .replace('name="bbui-mode" content="demo"', 'name="bbui-mode" content=""')
        .replace('name="bbui-tools" content="loki slurmrestd"', 'name="bbui-tools" content=""')
        .replace('name="bbui-plans" content="yes"', 'name="bbui-plans" content=""')
        .replace('name="bbui-demo-login" content="no"', 'name="bbui-demo-login" content=""')
    );
    const port = await freePort();
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const io = makeIo(() => stopped);
    const serving = main([], listen(port), io, paths);
    try {
      await expect.poll(() => out.length).toBe(1);
      const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      expect(page).toContain('<meta name="bbui-mode" content="demo" />');
      expect(page).toContain('<meta name="bbui-tools" content="loki slurmrestd" />');
      expect(page).toContain('<meta name="bbui-plans" content="yes" />');
      expect(page).toContain('<meta name="bbui-demo-login" content="no" />');
      const config = await fetch(`http://127.0.0.1:${port}/config.json`);
      expect(await config.json()).toEqual({ clusterName: 'atlas' });
      expect(err).toEqual([]);
    } finally {
      stop();
      expect(await serving).toBe(0);
    }
  });

  it('opens the demo on its login page with BBUI_DEMO_LOGIN=yes', async () => {
    const port = await freePort();
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const env = { ...listen(port), BBUI_DEMO_LOGIN: 'yes' };
    const serving = main(
      [],
      env,
      makeIo(() => stopped),
      paths
    );
    try {
      await expect.poll(() => out.length).toBe(1);
      const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      expect(page).toContain('<meta name="bbui-demo-login" content="yes" />');
    } finally {
      stop();
      expect(await serving).toBe(0);
    }
  });

  it('serves until told to stop, then frees the port, and healthcheck follows it', async () => {
    const port = await freePort();
    const env = { ...listen(port), BBUI_CLUSTER_NAME: 'lab' };
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const serving = main(
      [],
      env,
      makeIo(() => stopped),
      paths
    );
    await expect.poll(() => out.length).toBe(1);
    expect(out[0]).toBe(`bbui: serving the demo on 127.0.0.1:${port} under /`);

    expect((await fetch(`http://127.0.0.1:${port}/healthz`)).status).toBe(200);
    expect(await (await fetch(`http://127.0.0.1:${port}/config.json`)).text()).toBe(
      '{"clusterName":"lab"}'
    );
    // The demo has no store.
    const metrics = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
    expect(metrics).toContain('bbui_http_requests_total');
    expect(metrics).not.toContain('bbui_store_revision');
    expect(await main(['healthcheck'], env, makeIo(), paths)).toBe(0);

    stop();
    expect(await serving).toBe(0);
    expect(await main(['healthcheck'], env, makeIo(), paths)).toBe(1);
    await expectFree(port);
  });
});

describe('main hash-password', () => {
  let prompts: string[];
  beforeEach(() => void (prompts = []));

  const piped = (text: string): Io['input'] => ({ ...noInput, all: () => Promise.resolve(text) });
  const typed = (...answers: (string | null)[]): Io['input'] => ({
    terminal: true,
    ask: (prompt) => {
      prompts.push(prompt);
      const answer = answers.shift();
      return answer === undefined ? unread() : Promise.resolve(answer);
    },
    all: unread,
  });
  const run = (input: Io['input']) => main(['hash-password'], {}, makeIo(undefined, input), paths);

  async function printsTheHashOfA(): Promise<void> {
    expect(out).toHaveLength(1);
    expect(await verifyPassword(out[0]!, 'a', () => {})).toBe(true);
    expect(err).toEqual([]);
  }

  it('asks twice in a terminal and prints the hash alone', async () => {
    expect(await run(typed('a', 'a'))).toBe(0);
    expect(prompts).toEqual(['Password: ', 'Again: ']);
    await printsTheHashOfA();
  });

  it.each([
    ['a line', 'a\n'],
    ['a Windows line', 'a\r\n'],
  ])('hashes the password of a pipe that holds %s', async (_, text) => {
    expect(await run(piped(text))).toBe(0);
    await printsTheHashOfA();
  });

  it.each([
    ['the two passwords differ', 1, typed, ['a', 'b'], ['bbui: the two passwords differ']],
    ['the person gives up', 130, typed, [null], []],
    ['the person gives up the second time', 130, typed, ['a', null], []],
    ['a terminal gives an empty password', 1, typed, [''], ['bbui: the password is empty']],
    ['a pipe holds nothing', 1, piped, [''], ['bbui: the password is empty']],
    ['a pipe holds an empty line', 1, piped, ['\n'], ['bbui: the password is empty']],
    ['a pipe holds two lines', 1, piped, ['a\nb\n'], ['bbui: the password must be one line']],
  ])('prints no hash when %s', async (_, code, from, given, lines) => {
    const input = (from as (...answers: (string | null)[]) => Io['input'])(...given);
    expect(await run(input)).toBe(code);
    expect(out).toEqual([]);
    expect(err).toEqual(lines);
  });
});

describe('main backup', () => {
  let database: string;
  beforeEach(() => {
    database = join(appDir, 'bbui.db');
    const db = new DatabaseSync(database);
    db.exec('CREATE TABLE kept (value TEXT) STRICT');
    db.close();
  });

  // Nothing else of a live site is set: a backup works when its tools are misconfigured.
  const run = (args: string[], url = `sqlite:${database}`) =>
    main(['backup', ...args], { BBUI_MODE: 'live', BBUI_DATABASE_URL: url }, makeIo(), paths);

  it('writes the backup and says where', async () => {
    const file = join(appDir, 'kept.db');
    expect(await run([file])).toBe(0);
    expect(out).toEqual([`bbui: backup written to ${file}`]);
    expect(err).toEqual([]);
    expect(existsSync(file)).toBe(true);
  });

  it('says in one line why there is no backup', async () => {
    const file = join(appDir, 'kept.db');
    writeFileSync(file, 'mine');
    expect(await run([file])).toBe(1);
    expect(err).toEqual([`bbui: ${file} already exists`]);
    expect(readFileSync(file, 'utf8')).toBe('mine');
  });

  it('leaves PostgreSQL to pg_dump', async () => {
    expect(await run([join(appDir, 'kept.db')], 'postgresql://bbui:secret@db/bbui')).toBe(1);
    expect(err).toEqual(['bbui: backup copies a SQLite database: use pg_dump for PostgreSQL']);
  });

  it.each([[[]], [['a.db', 'b.db']], [['']]])('wants one file name, not %j', async (args) => {
    expect(await run(args)).toBe(2);
    expect(err).toEqual(['bbui: usage: bbui backup <file>']);
    expect(out).toEqual([]);
  });
});

describe('describeDatabase', () => {
  it.each([
    ['sqlite', { from: 0, schema: 1, copy: null }, 'new SQLite database at schema 1'],
    ['sqlite', { from: 1, schema: 1, copy: null }, 'SQLite database at schema 1'],
    [
      'sqlite',
      { from: 1, schema: 2, copy: 'bbui.db.schema-1.before-0.6.0' },
      'SQLite database moved from schema 1 to 2, copy in bbui.db.schema-1.before-0.6.0',
    ],
    ['postgresql', { from: 0, schema: 1, copy: null }, 'new PostgreSQL database at schema 1'],
    [
      'postgresql',
      { from: 1, schema: 2, copy: null },
      'PostgreSQL database moved from schema 1 to 2',
    ],
  ] as const)('tells a %s database opened as %o', (engine, opened, line) => {
    expect(describeDatabase({ engine, opened })).toBe(line);
  });
});

describe('showRevision', () => {
  it('shows the answer to the last read, whatever the order they come in', async () => {
    const answers: ((value: number) => void)[] = [];
    const repository = {
      revision: () => new Promise<number>((resolve) => answers.push(resolve)),
    } as Repository;
    const metrics = createMetrics();
    const { signal } = new AbortController();
    // The first read, at the start.
    const { revision } = showRevision(repository, metrics, signal, (line) => err.push(line));
    const [second, third] = [revision(), revision()];
    answers[2]!(8);
    expect(await third).toBe(8);
    answers[1]!(7);
    answers[0]!(6);
    // The reader still gets the answer to its own read.
    expect(await second).toBe(7);
    expect(metrics.render()).toContain('bbui_store_revision 8\n');
    // The database was restored to an older revision.
    const fourth = revision();
    answers[3]!(3);
    await fourth;
    expect(metrics.render()).toContain('bbui_store_revision 3\n');
    expect(err).toEqual([]);
  });
});

describe('showRevision, after a write', () => {
  it('reads the revision again when the write has moved it, and only then', async () => {
    const moveRevision = vi.fn(async () => {});
    const revision = vi.fn(async () => 5);
    const repository = {
      revision,
      write: (work: (rows: object) => Promise<unknown>) => work({ moveRevision }),
    } as unknown as Repository;
    const { signal } = new AbortController();
    const { write } = showRevision(repository, createMetrics(), signal, () => {});
    expect(revision).toHaveBeenCalledTimes(1);
    await write(async () => {});
    expect(revision).toHaveBeenCalledTimes(1);
    await write((rows) => rows.moveRevision());
    expect(moveRevision).toHaveBeenCalledTimes(1);
    expect(revision).toHaveBeenCalledTimes(2);
  });
});

describe('dropRemovedTexts', () => {
  it('serves all the same when it cannot tell, and says so', async () => {
    const forgetOverwritten = vi.fn(async () => {});
    const failing = (error: Error) =>
      ({ hasRemovedText: () => Promise.reject(error), forgetOverwritten }) as unknown as Repository;
    const log = (line: string) => void err.push(line);
    await dropRemovedTexts(failing(new Error('no such column')), log);
    expect(err).toEqual([
      'cannot tell whether a removed text is still in the files: Error: no such column',
    ]);
    // The repository has logged this one.
    await dropRemovedTexts(failing(new Outage('gone')), log);
    expect(err).toHaveLength(1);
    expect(forgetOverwritten).not.toHaveBeenCalled();
  });
});

describe('createStartingHandler', () => {
  it('is alive, not ready, and asks for no login', async () => {
    const server = createHttpServer(createStartingHandler({ metrics: createMetrics() }));
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      expect((await send(server, '/healthz')).status).toBe(200);
      for (const path of ['/readyz', '/', '/api/v1/me']) {
        const res = await send(server, path);
        expect(res.status).toBe(503);
        expect(res.headers['www-authenticate']).toBeUndefined();
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body.toString()).toBe('BBUI is starting\n');
      }
      const metrics = (await send(server, '/metrics')).body.toString();
      expect(metrics).toContain('bbui_http_requests_total{route="readyz",code="503"} 1\n');
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('main in live mode', () => {
  const USERS = join(import.meta.dirname, 'auth', 'fixtures', 'users', 'users.yml');
  let usersDir: string;
  let usersFile: string;
  let database: string;

  beforeEach(() => {
    database = join(appDir, 'bbui.db');
    usersDir = join(appDir, 'webui');
    mkdirSync(usersDir);
    usersFile = join(usersDir, 'users.yml');
    copyFileSync(USERS, usersFile);
  });

  const liveEnv = (port: number) => ({
    ...listen(port),
    BBUI_MODE: 'live',
    BBUI_BASE_PATH: '/webui/bbui/',
    BBUI_USERS_DIR: usersDir,
    BBUI_DATABASE_URL: `sqlite:${database}`,
  });
  const login = (user: string, password = `${user}-pw`) => ({
    Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
  });

  const NO_ACCOUNT =
    'bbui: BBUI_SERVICE_PASSWORD_FILE is not set: assignments do not end by themselves, and nobody can plan a maintenance';

  /**
   * Runs the server for the time of `during`, which gets a fetch under the base path. The fixture
   * has three users. `err` is then without the line of a site with no service account.
   */
  async function serving(
    more: NodeJS.ProcessEnv,
    during: (get: (path: string, init?: RequestInit) => Promise<Response>) => Promise<void>,
    users = 3
  ): Promise<void> {
    const port = await freePort();
    const found = existsSync(database) ? 'SQLite' : 'new SQLite';
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const io = makeIo(() => stopped);
    const running = main([], { ...liveEnv(port), ...more }, io, paths);
    try {
      const refused = running.then((code) => {
        throw new Error(`main ended with ${code}: ${err.join(' | ')}`);
      });
      await Promise.race([expect.poll(() => out).toHaveLength(1), refused]);
      expect(out).toEqual([
        `bbui: serving live on 127.0.0.1:${port} under /webui/bbui/, ${users} WebUI user(s), ${found} database at schema 5`,
      ]);
      out = [];
      if (more.BBUI_SERVICE_PASSWORD_FILE === undefined) {
        expect(err).toContain(NO_ACCOUNT);
        err.splice(err.indexOf(NO_ACCOUNT), 1);
      }
      await during((path, init) => fetch(`http://127.0.0.1:${port}/webui/bbui${path}`, init));
    } finally {
      stop();
      await running;
    }
    expect(await running).toBe(0);
  }

  it('serves the page behind the login, with its mode and its tools', async () => {
    await serving({ BBUI_LOKI_API: 'http://127.0.0.1:3100' }, async (get) => {
      expect((await get('/')).status).toBe(401);
      const page = await get('/', { headers: login('akim') });
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('<meta name="bbui-mode" content="live" />');
      expect(html).toContain('<meta name="bbui-tools" content="loki" />');
      expect(html).toContain('<meta name="bbui-plans" content="no" />');
    });
    expect(err).toEqual([]);
  });

  it('limits the failed logins of each client of the proxy', async () => {
    writeFileSync(usersFile, `login:\n  max_failures: 2\n${readFileSync(usersFile, 'utf8')}`);
    await serving({}, async (get) => {
      const status = async (client: string, password: string) => {
        const headers = { ...login('akim', password), 'X-Forwarded-For': client };
        return (await get('/api/v1/me', { headers })).status;
      };
      expect(await status('192.0.2.10', 'a')).toBe(401);
      expect(await status('203.0.113.9, 192.0.2.10', 'b')).toBe(401);
      expect(await status('192.0.2.10', 'akim-pw')).toBe(429);
      expect(await status('192.0.2.20', 'akim-pw')).toBe(200);
    });
    expect(err).toContain(
      'Too many failed logins from 192.0.2.10: 2 within 300 s, refused for now'
    );
  });

  it('says at its start that it does not limit them when it cannot tell clients apart', async () => {
    const port = await freePort();
    const env = { ...liveEnv(port), BBUI_LISTEN: `0.0.0.0:${port}` };
    expect(await main([], env, makeIo(), paths)).toBe(0);
    const line =
      'bbui: failed logins are not limited: BBUI cannot tell its clients apart. Set BBUI_TRUSTED_PROXY to the address of your proxy';
    expect(err).toEqual([line, NO_ACCOUNT]);
    err = [];
    expect(await main([], { ...env, BBUI_TRUSTED_PROXY: '127.0.0.1' }, makeIo(), paths)).toBe(0);
    expect(err).toEqual([NO_ACCOUNT]);
  });

  it('opens its database, tells its status and closes it', async () => {
    const headers = login('akim');
    // The first start creates the database, the second finds it.
    for (let start = 0; start < 2; start += 1) {
      out = [];
      await serving({}, async (get) => {
        const status = await get('/api/v1/status', { headers });
        expect(await status.json()).toEqual({
          version: expect.stringMatching(/^\d+\.\d+\.\d+/),
          schema: 5,
          engine: 'sqlite',
          worker: null,
        });
        expect(existsSync(`${database}-wal`)).toBe(true);
      });
      expect(existsSync(`${database}-wal`)).toBe(false);
    }
    expect(err).toEqual([]);
  });

  describe('with bytes left in its database by a stop that came too soon', () => {
    const inFile = () => readFileSync(database).includes('hunter2');

    /** A database with one long note, on which `change` leaves the old bytes. */
    async function leave(change: (rows: Repository) => Promise<unknown>): Promise<void> {
      const db = await openDatabase(
        { engine: 'sqlite', path: database },
        { appVersion: '0.5.0', now: () => 1, log: (line) => err.push(line) }
      );
      const rows = createRepository(db, (line) => err.push(line));
      await rows.write((tx) =>
        tx.addEntry({
          kind: 'note',
          hosts: ['c001'],
          action: null,
          text: 'hunter2 '.repeat(120),
          part: null,
          serial: null,
          ticket: null,
          by: 'jdoe',
          at: 1,
        })
      );
      await change(rows);
      await db.close();
      expect(inFile()).toBe(true);
    }

    it('clears a removed text', async () => {
      await leave((rows) =>
        rows.write((tx) => tx.removeText('n-1', { by: 'alice', at: 2, reason: 'A password' }))
      );
      await serving({}, async () => {
        await expect.poll(inFile).toBe(false);
      });
      // Said first: a start that lacks the memory for it would otherwise end with an empty log.
      expect(err).toEqual([expect.stringContaining('texts were removed from the database')]);
    });

    it('does not rewrite the file when no text was ever removed', async () => {
      await leave(async () => {
        const db = new DatabaseSync(database);
        db.exec("UPDATE entries SET text = ''");
        db.close();
      });
      await serving({}, async () => {});
      expect(inFile()).toBe(true);
      expect(err).toEqual([]);
    });
  });

  it('keeps its database open for the answers under way when it stops', async () => {
    const { Authorization } = login('akim');
    let rest: Promise<string> | undefined;
    await serving({}, async (get) => {
      const { port } = new URL((await get('/')).url);
      const socket = connect(Number(port), '127.0.0.1');
      // Sent together: once the first is answered, the server has the second, whose login takes longer.
      socket.write(
        'GET /healthz HTTP/1.1\r\nHost: bbui\r\n\r\n' +
          `GET /webui/bbui/api/v1/me HTTP/1.1\r\nHost: bbui\r\nAuthorization: ${Authorization}\r\n\r\n`
      );
      await new Promise((resolve) => socket.once('readable', resolve));
      rest = text(socket);
    });
    expect(await rest).toContain('{"user":"akim","role":"viewer","last_visit":null}');
    expect(err).toEqual([]);
  });

  it('is alive but not ready while its database opens, and stops once it is open', async () => {
    // Another start holds the lock: the switch to WAL waits for it, and lets the server answer.
    const other = new DatabaseSync(database);
    other.exec('BEGIN IMMEDIATE');
    const port = await freePort();
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const running = main(
      [],
      liveEnv(port),
      makeIo(() => stopped),
      paths
    );
    const statusOf = (path: string) =>
      fetch(`http://127.0.0.1:${port}${path}`).then(
        (res) => res.status,
        () => null
      );
    try {
      await expect.poll(() => statusOf('/healthz')).toBe(200);
      expect(await statusOf('/readyz')).toBe(503);
      expect(await statusOf('/webui/bbui/')).toBe(503);
      stop();
      expect(await statusOf('/healthz')).toBe(200);
      expect(out).toEqual([]);
    } finally {
      other.close();
    }
    expect(await running).toBe(0);
    expect(out).toHaveLength(1);
    expect(err).toEqual([NO_ACCOUNT]);
    expect(existsSync(`${database}-wal`)).toBe(false);
    await expectFree(port);
  });

  it('refuses to start without its database', async () => {
    const missing = join(appDir, 'missing');
    const port = await freePort();
    const env = { ...liveEnv(port), BBUI_DATABASE_URL: `sqlite:${missing}/bbui.db` };
    expect(await main([], env, makeIo(unread), paths)).toBe(1);
    expect(err).toEqual([
      `bbui: cannot open ${missing}/bbui.db: unable to open database file. Mount a directory that uid ${process.getuid?.()} can write at ${missing}, or set BBUI_DATABASE_URL`,
    ]);
    expect(out).toEqual([]);
    await expectFree(port);
  });

  it('does not touch the database when its port is taken', async () => {
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address() as AddressInfo;
    try {
      expect(await main([], liveEnv(port), makeIo(unread), paths)).toBe(1);
      expect(err).toEqual([expect.stringContaining('is already taken')]);
      expect(existsSync(database)).toBe(false);
    } finally {
      holder.close();
    }
  });

  it("renders a mounted template with none of the demo's defaults", async () => {
    writeFileSync(
      paths.mountedTemplate,
      '${BBUI_CLUSTER_NAME}|${BBUI_GRAFANA_URL}|${BBUI_OTHER}|${HOME}'
    );
    await serving({ BBUI_CLUSTER_NAME: 'x', HOME: '/home/node' }, async (get) => {
      const config = await get('/config.json', { headers: login('akim') });
      expect(await config.text()).toBe('x||${BBUI_OTHER}|${HOME}');
    });
  });

  it('prints the audit lines on stdout and the log on stderr', async () => {
    await serving({}, async (get) => {
      const headers = { ...login('akim'), 'Content-Type': 'text/plain' };
      expect((await get('/api/v1/me', { method: 'POST', headers })).status).toBe(415);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatch(/^AUDIT user="akim" pack="bbui" action="POST \/api\/v1\/me"/);
      expect(err).toEqual([]);
      // From the proxy, which names the client.
      const wrong = { ...login('akim', 'wrong'), 'X-Forwarded-For': '192.0.2.10' };
      expect((await get('/', { headers: wrong })).status).toBe(401);
      expect(err).toEqual(["Authentication failed for user 'akim'"]);
      expect(out).toHaveLength(1);
    });
  });

  it('relays to the tools that are set, slurmrestd with its token', async () => {
    const asked: (string | undefined)[][] = [];
    const tool = createHttpServer((req, res) => {
      const { 'x-slurm-user-name': user, 'x-slurm-user-token': token } = req.headers;
      asked.push([req.url, user?.toString(), token?.toString()]);
      res.setHeader('Content-Type', 'application/json').end('{"jobs":[]}');
    });
    await new Promise<void>((ready) => tool.listen(0, '127.0.0.1', ready));
    const url = `http://127.0.0.1:${(tool.address() as AddressInfo).port}`;
    const tokenFile = join(appDir, 'token');
    writeFileSync(tokenFile, 'secret\n');
    const headers = login('jdoe');
    try {
      await serving({ BBUI_PROMETHEUS_API: url }, async (get) => {
        const query = await get('/relay/prometheus/api/v1/query?query=up', { headers });
        expect(query.status).toBe(200);
        const jobs = await get('/relay/slurmrestd/jobs', { headers });
        expect(jobs.status).toBe(404);
        expect(await jobs.json()).toEqual({ error: 'slurmrestd is not configured' });
      });
      out = [];
      const slurm = {
        BBUI_SLURMRESTD_API: url,
        BBUI_SLURMRESTD_USER: 'bbui',
        BBUI_SLURMRESTD_TOKEN_FILE: tokenFile,
      };
      await serving(slurm, async (get) => {
        expect((await get('/relay/slurmrestd/jobs', { headers })).status).toBe(200);
      });
    } finally {
      tool.closeAllConnections();
      tool.close();
    }
    expect(asked).toEqual([
      ['/api/v1/query?query=up', undefined, undefined],
      ['/slurm/v0.0.46/jobs', 'bbui', 'secret'],
    ]);
  });

  it.each([
    ['its reader has left', true],
    ['its reader still waits', false],
  ])('stops at once when slurmrestd does not answer and %s', async (_, leaves) => {
    let asked = false;
    let left = false;
    let waiting: Promise<Response> | undefined;
    let began = 0;
    const tool = createHttpServer((_req, res) => {
      asked = true;
      res.once('close', () => (left = true));
    });
    await new Promise<void>((ready) => tool.listen(0, '127.0.0.1', ready));
    const tokenFile = join(appDir, 'token');
    writeFileSync(tokenFile, 'secret\n');
    const slurm = {
      BBUI_SLURMRESTD_API: `http://127.0.0.1:${(tool.address() as AddressInfo).port}`,
      BBUI_SLURMRESTD_USER: 'bbui',
      BBUI_SLURMRESTD_TOKEN_FILE: tokenFile,
    };
    try {
      await serving(slurm, async (get) => {
        const reader = new AbortController();
        const init = { headers: login('jdoe'), signal: reader.signal };
        const reading = get('/relay/slurmrestd/jobs', init);
        await expect.poll(() => asked).toBe(true);
        if (leaves) {
          // The request goes on without its reader: others may wait for it.
          reader.abort();
          await expect(reading).rejects.toThrow('aborted');
        } else {
          waiting = reading;
        }
        expect(left).toBe(false);
        began = performance.now();
      });
      expect(performance.now() - began).toBeLessThan(2000);
      if (waiting) expect((await waiting).status).toBe(502);
      // A request left open would hold the process for the relay's 30 seconds.
      await expect.poll(() => left).toBe(true);
      expect(err).toEqual([]);
    } finally {
      tool.closeAllConnections();
      tool.close();
    }
  });

  describe('the store', () => {
    const NOTE = '{"hosts":"c017","text":"Fan noisy"}';
    const HOSTS = '{"hosts":[{"host":"c017"}]}';

    /** What the packs were asked, and the answers they still owe. */
    let asked: (string | undefined)[][];
    let owed: ServerResponse[];
    let packs: Server;
    let env: NodeJS.ProcessEnv;

    beforeEach(async () => {
      asked = [];
      owed = [];
      packs = createHttpServer((req, res) => {
        asked.push([req.url, req.headers.authorization]);
        owed.push(res);
      });
      await new Promise<void>((ready) => packs.listen(0, '127.0.0.1', ready));
      env = { BBUI_PACKS_URL: `http://127.0.0.1:${(packs.address() as AddressInfo).port}` };
    });
    afterEach(async () => {
      packs.closeAllConnections();
      await new Promise((done) => packs.close(done));
    });

    const giveHosts = () => {
      for (const res of owed.splice(0))
        res.setHeader('Content-Type', 'application/json').end(HOSTS);
    };

    /** Runs `change` on the file, as another program would. */
    function onFile<T>(change: (db: DatabaseSync) => T): T {
      const db = new DatabaseSync(database);
      try {
        return change(db);
      } finally {
        db.close();
      }
    }
    const notes = () => onFile((db) => db.prepare('SELECT hosts, text, author FROM entries').all());

    type Get = (path: string, init?: RequestInit) => Promise<Response>;

    /**
     * Sends a note, and cuts its connection once the write has begun: the packs were asked for the
     * hosts, which they still owe. `closed` resolves when the server has closed, which waits for its
     * connections and for nothing else.
     */
    async function leaveDuringWrite(get: Get): Promise<{ closed: Promise<unknown> }> {
      const { port } = new URL((await get('/')).url);
      let closed: Promise<unknown> | undefined;
      const onRequest = (message: unknown) => {
        const { request, server } = message as { request: { url: string }; server: Server };
        if (request.url.endsWith('/api/v1/notes')) closed = once(server, 'close');
      };
      subscribe('http.server.request.start', onRequest);
      try {
        const socket = connect(Number(port), '127.0.0.1');
        socket.write(
          'POST /webui/bbui/api/v1/notes HTTP/1.1\r\nHost: bbui\r\n' +
            `Authorization: ${login('jdoe').Authorization}\r\n` +
            `Content-Type: application/json\r\nContent-Length: ${NOTE.length}\r\n\r\n${NOTE}`
        );
        await expect.poll(() => owed, { timeout: 4000 }).toHaveLength(1);
        socket.destroy();
      } finally {
        unsubscribe('http.server.request.start', onRequest);
      }
      return { closed: closed! };
    }

    it('finishes a write whose reader has left, then closes', async () => {
      let given: Promise<void> | undefined;
      await serving(env, async (get) => {
        const { closed } = await leaveDuringWrite(get);
        // During the stop, once it no longer waits for the reader.
        given = closed.then(giveHosts);
      });
      await given;
      expect(asked).toEqual([['/cluster/api/hosts', login('jdoe').Authorization]]);
      expect(notes()).toEqual([{ hosts: 'c017', text: 'Fan noisy', author: 'jdoe' }]);
      expect(out).toEqual([
        'AUDIT user="jdoe" pack="bbui" action="note.add" hosts="c017" result="ok" job="" message="n-1, 9 characters"',
      ]);
      expect(err).toEqual([]);
    }, 15_000);

    it('stops though a write never ends, which then fails in one line', async () => {
      // The read of the hosts gives up by itself after 5 s.
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
      try {
        let began: Promise<number> | undefined;
        let left = false;
        await serving(env, async (get) => {
          const added = addNote(get);
          await expect.poll(() => owed, { timeout: 4000 }).toHaveLength(1);
          giveHosts();
          expect((await added).status).toBe(201);
          out = [];
          // The list is too old for the next write, which reads it again, and keeps it if it must.
          const { now } = performance;
          vi.spyOn(performance, 'now').mockImplementation(() => now.call(performance) + 660_000);
          const { closed } = await leaveDuringWrite(get);
          owed[0]!.once('close', () => (left = true));
          began = closed.then(() => performance.now());
        });
        const waited = performance.now() - (await began!);
        // Less than 3000: a timer may be a little early.
        expect(waited).toBeGreaterThan(2900);
        expect(waited).toBeLessThan(5000);
        expect(existsSync(`${database}-wal`)).toBe(false);

        // The packs never answer: a read left open would hold the process.
        await expect.poll(() => left, { timeout: 4000 }).toBe(true);
        await expect.poll(() => out, { timeout: 4000 }).toHaveLength(1);
        expect(out[0]).toContain('hosts="c017" result="failed"');
        expect(out[0]).toContain('message="the database does not answer"');
        expect(err).toEqual(['the database does not answer: database is not open']);
        expect(notes()).toHaveLength(1);
      } finally {
        vi.restoreAllMocks();
      }
    }, 20_000);

    const JDOE = login('jdoe');
    const addNote = (get: Get) =>
      get('/api/v1/notes', {
        method: 'POST',
        headers: { ...JDOE, 'Content-Type': 'application/json' },
        body: NOTE,
      });
    const addPlan = (get: Get, drainIn = 1) => {
      const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
      return get('/api/v1/plans', {
        method: 'POST',
        headers: { ...JDOE, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'drain',
          hosts: 'c017',
          reason: 'PDU swap',
          drain_at: at(drainIn),
          starts_at: at(1),
          ends_at: at(2),
          assignee: 'jdoe',
        }),
      });
    };
    /** The gauge's value, or null while it is absent. */
    async function revision(get: Get): Promise<number | null> {
      const { origin } = new URL((await get('/')).url);
      const text = await (await fetch(`${origin}/metrics`)).text();
      const value = /^bbui_store_revision (.*)$/m.exec(text)?.[1];
      return value === undefined ? null : Number(value);
    }

    describe('with the service account', () => {
      const worker = () => onFile((db) => db.prepare('SELECT * FROM worker').get());
      const statusOf = async (get: Get) => {
        const res = await get('/api/v1/status', { headers: login('akim') });
        return ((await res.json()) as { worker: Record<string, unknown> }).worker;
      };
      beforeEach(() => {
        const file = join(appDir, 'bbui.password');
        writeFileSync(file, 'bbui-pw\n');
        env = {
          ...env,
          BBUI_ALERTMANAGER_API: env.BBUI_PACKS_URL,
          BBUI_PROMETHEUS_API: env.BBUI_PACKS_URL,
          BBUI_SERVICE_PASSWORD_FILE: file,
        };
      });

      it('reads the packs as bbui, and serves while they say nothing', async () => {
        const asBbui = login('bbui').Authorization;
        await serving(env, async (get) => {
          await expect.poll(() => asked.length).toBe(5);
          expect(asked.toSorted()).toEqual([
            ['/api/v1/alerts', undefined],
            ['/api/v2/alerts', undefined],
            ['/cluster/api/hosts', asBbui],
            ['/slurm/api/summary', asBbui],
            ['/supervision/api/summary', asBbui],
          ]);
          expect(await statusOf(get)).toEqual({
            running: true,
            leader: true,
            last_tick: null,
            gaps_7d: 0,
            fault: null,
            fault_since: null,
          });
          const page = await get('/', { headers: login('akim') });
          expect(await page.text()).toContain('<meta name="bbui-plans" content="yes" />');
          const { origin } = new URL(page.url);
          expect((await fetch(`${origin}/readyz`)).status).toBe(200);
          const metrics = await (await fetch(`${origin}/metrics`)).text();
          expect(metrics).toContain('\nbbui_worker_leader 1\n');
          expect(metrics).toContain('\nbbui_pack_read_errors_total{pack="slurm"} 0\n');
          expect(worker()).toMatchObject({ holder: expect.any(String) as string });
        });
        // The stop gave up the reads, and gave the lease back.
        expect(worker()).toMatchObject({
          holder: null,
          heartbeat_at: expect.any(Number) as number,
        });
        expect(err).toEqual([]);
        expect(out).toEqual([]);
      });

      it("takes a plan, whose Slurm nodes are read with the writer's login", async () => {
        packs.on('request', () => {
          for (const res of owed.splice(0)) {
            res.setHeader('Content-Type', 'application/json');
            res.end('{"hosts":[{"host":"c017"}],"as_of":1,"error":null}');
          }
        });
        await serving(env, async (get) => {
          const planned = await addPlan(get);
          expect(planned.status).toBe(201);
          expect(await planned.json()).toMatchObject({ id: 'p-1', hosts: 'c017', author: 'jdoe' });
          expect(asked.filter(([, login]) => login === JDOE.Authorization).toSorted()).toEqual([
            ['/cluster/api/hosts', JDOE.Authorization],
            ['/slurm/api/hosts', JDOE.Authorization],
          ]);
        });
        expect(out).toEqual([
          'AUDIT user="jdoe" pack="bbui" action="plan.add" hosts="c017" result="ok" job="" message="p-1, 8 characters"',
        ]);
      });

      it('drains at once for a plan that is due as it is made', async () => {
        const played = playedPacks(quietWorld(Date.now()));
        const alerts = new Map<string | undefined, unknown>([
          ['/api/v1/alerts', { status: 'success', data: { alerts: [] } }],
          ['/api/v2/alerts', []],
        ]);
        const answer = async (req: IncomingMessage): Promise<Response> => {
          if (alerts.has(req.url)) return Response.json(alerts.get(req.url));
          const { method = '', headers } = req;
          const body = method === 'GET' ? null : await text(req);
          return played(`${PACKS_URL}${req.url}`, {
            method,
            headers: { ...headers } as Record<string, string>,
            body,
          });
        };
        packs.on('request', (req: IncomingMessage, res: ServerResponse) => {
          void answer(req).then(async (said) => {
            res.writeHead(said.status, { 'Content-Type': 'application/json' });
            res.end(await said.text());
          });
        });
        const drains = () => asked.filter(([url]) => url === '/slurm/api/drain');
        await serving(env, async (get) => {
          await expect.poll(async () => (await statusOf(get)).last_tick).not.toBeNull();
          expect((await addPlan(get, 0)).status).toBe(201);
          // The next tick is 10 s after the first one.
          await expect.poll(() => drains().length, { timeout: 5000 }).toBe(1);
        });
        expect(drains()).toEqual([['/slurm/api/drain', login('bbui').Authorization]]);
        expect(err).toEqual([]);
      }, 20_000);

      it('says why the account cannot be used, and shows the ticks and the errors', async () => {
        packs.on('request', () => {
          for (const res of owed.splice(0)) res.writeHead(401).end();
        });
        await serving(env, async (get) => {
          const fault = 'The packs refused the login of bbui.';
          await expect.poll(async () => (await statusOf(get)).fault).toBe(fault);
          const since = Date.parse((await statusOf(get)).fault_since as string);
          expect(Math.abs(Date.now() - since)).toBeLessThan(60_000);
          await expect
            .poll(async () => (await statusOf(get)).last_tick)
            .toMatch(/^\d{4}-\d\d-\d\dT/);
          const { origin } = new URL((await get('/')).url);
          const metrics = await (await fetch(`${origin}/metrics`)).text();
          expect(metrics).toContain('\nbbui_pack_read_errors_total{pack="slurm"} 1\n');
          expect(metrics).toMatch(/\nbbui_worker_last_tick_timestamp_seconds \d+/);
        });
        expect(err.toSorted()).toEqual([
          'the worker cannot read alertmanager: it answered 401',
          'the worker cannot read prometheus: it answered 401',
          'the worker cannot use the account of the packs: The packs refused the login of bbui.',
        ]);
        expect(err.join()).not.toContain('bbui-pw');
      });

      it.each([
        [
          '{"alerts":{"ignore":"nothing"}}',
          'config.json: alerts.ignore must be Prometheus matchers, such as alertname="Watchdog"',
        ],
        ['{', 'config.json is not valid JSON'],
      ])('takes the rules of config.json, and says what is wrong in %s', async (text, line) => {
        const template = join(appDir, 'worker.json.template');
        writeFileSync(template, text);
        const mounted = paths.mountedTemplate;
        paths.mountedTemplate = template;
        try {
          await serving(env, async () => {});
        } finally {
          paths.mountedTemplate = mounted;
        }
        expect(err).toEqual([line]);
      });
    });

    it('takes no plan without the service account, and asks the packs nothing', async () => {
      await serving(env, async (get) => {
        const refused = await addPlan(get);
        expect(refused.status).toBe(503);
        const error = 'BBUI runs no plan here: its service account is not set.';
        expect(await refused.json()).toEqual({ error });
      });
      expect([asked, out, err]).toEqual([[], [], []]);
    });

    it('shows its revision from the start, then after a write and a read of the board', async () => {
      packs.on('request', giveHosts);
      const board = '/api/v1/board?today=2026-12-24T00:00:00Z';
      await serving(env, async (get) => {
        await expect.poll(() => revision(get)).toBe(0);
        expect((await addNote(get)).status).toBe(201);
        await expect.poll(() => revision(get)).toBe(1);
        onFile((db) => db.exec('UPDATE revision SET value = 40'));
        expect(await revision(get)).toBe(1);
        const read = await get(board, { headers: JDOE });
        expect(read.status).toBe(200);
        expect(await revision(get)).toBe(40);

        // The tag of the next revision, now or in a minute, for a 304 that has something to show.
        onFile((db) => db.exec('UPDATE revision SET value = 41'));
        const [, rest, minute] = /^"40(-.*-)(\d+)"$/.exec(read.headers.get('etag')!)!;
        const tags = [0, 1].map((later) => `"41${rest}${Number(minute) + later}"`).join(', ');
        const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare');
        try {
          const same = await get(board, { headers: { ...JDOE, 'If-None-Match': tags } });
          expect(same.status).toBe(304);
          expect(await revision(get)).toBe(41);
          expect(prepare.mock.calls).toEqual([['SELECT value FROM revision']]);
        } finally {
          prepare.mockRestore();
        }
      });
      out = [];
      await serving(env, (get) => expect.poll(() => revision(get)).toBe(41));
      expect(err).toEqual([]);
    });

    it('serves and writes though its revision cannot be read, and shows none', async () => {
      packs.on('request', giveHosts);
      await serving({}, async () => {});
      out = [];
      onFile((db) => db.exec('DELETE FROM revision'));
      const unread = expect.stringMatching(/^cannot read the store's revision: TypeError: .+$/);
      await serving(env, async (get) => {
        await expect.poll(() => err).toEqual([unread]);
        expect((await addNote(get)).status).toBe(201);
        // The read that follows the write has come back too.
        await expect.poll(() => err).toEqual([unread, unread]);
        expect(await revision(get)).toBeNull();
      });
      expect(notes()).toHaveLength(1);
    });
  });

  it.each([
    ['is missing', () => rmSync(usersFile), 'ENOENT'],
    [
      'is not YAML',
      () => writeFileSync(usersFile, 'users:\n  alice: s3cret: hash\n'),
      'Nested mappings are not allowed in compact mappings at line 2, column 10:',
    ],
  ])('refuses to start, in one line, when users.yml %s', async (_, spoil, reason) => {
    spoil();
    const port = await freePort();
    let waited = false;
    const io = makeIo(async () => void (waited = true));
    expect(await main([], liveEnv(port), io, paths)).toBe(1);
    expect(err).toEqual([`bbui: cannot read ${usersFile}: ${reason}`]);
    expect(out).toEqual([]);
    expect(waited).toBe(false);
  });

  it.each([
    ['is empty', ''],
    ['has no valid user', 'users: {"eve": {"role": "viewer"}}'],
  ])('starts when users.yml %s, and says that nobody can log in', async (_, text) => {
    writeFileSync(usersFile, text);
    const during = async (get: (path: string, init?: RequestInit) => Promise<Response>) => {
      expect((await get('/', { headers: login('eve') })).status).toBe(401);
    };
    await serving({}, during, 0);
  });

  it('starts without a user it ignores, and says so', async () => {
    mkdirSync(join(usersDir, 'users.d'));
    const extra = join(usersDir, 'users.d', 'site.yml');
    writeFileSync(extra, 'users: {"eve": {"role": "viewer"}}');
    const ignored = `WebUI users file ${extra}: user eve needs a password_hash and a role (viewer, operator, admin), ignored`;
    await serving({}, async (get) => {
      expect(err).toEqual([ignored]);
      // Once running, a line comes as it happens.
      rmSync(usersFile);
      expect((await get('/')).status).toBe(401);
      expect((await get('/', { headers: login('akim') })).status).toBe(503);
      expect(err).toEqual([ignored, `Can not read WebUI users file ${usersFile}: ENOENT`, ignored]);
    });
  });
});
