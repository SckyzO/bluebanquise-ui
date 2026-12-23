import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyPassword } from './auth/hash';
import { main, type Io, type Paths } from './main';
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

describe('main', () => {
  it('refuses an unknown command with exit code 2', async () => {
    expect(await main(['nope'], {}, makeIo(), paths)).toBe(2);
    expect(err).toEqual([
      'bbui: unknown command "nope": the commands are serve, healthcheck and hash-password',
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
      const config = await fetch(`http://127.0.0.1:${port}/config.json`);
      expect(await config.json()).toEqual({ clusterName: 'atlas' });
      expect(err).toEqual([]);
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
    expect(await main(['healthcheck'], env, makeIo(), paths)).toBe(0);

    stop();
    expect(await serving).toBe(0);
    expect(await main(['healthcheck'], env, makeIo(), paths)).toBe(1);
    const probe = createServer();
    await new Promise<void>((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(port, '127.0.0.1', resolve);
    });
    probe.close();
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

describe('main in live mode', () => {
  const USERS = join(import.meta.dirname, 'auth', 'fixtures', 'users', 'users.yml');
  let usersDir: string;
  let usersFile: string;

  beforeEach(() => {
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
  });
  const login = (user: string, password = `${user}-pw`) => ({
    Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
  });

  /**
   * Runs the server for the time of `during`, which gets a fetch under the base path. The fixture
   * has three users.
   */
  async function serving(
    more: NodeJS.ProcessEnv,
    during: (get: (path: string, init?: RequestInit) => Promise<Response>) => Promise<void>,
    users = 3
  ): Promise<void> {
    const port = await freePort();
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
        `bbui: serving live on 127.0.0.1:${port} under /webui/bbui/, ${users} WebUI user(s)`,
      ]);
      out = [];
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
    });
    expect(err).toEqual([]);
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
      expect((await get('/', { headers: login('akim', 'wrong') })).status).toBe(401);
      expect(err).toEqual(["Authentication failed for user 'akim'"]);
      expect(out).toHaveLength(1);
    });
  });

  it('relays to the tools that are set, slurmrestd with its token', async () => {
    const asked: (string | undefined)[][] = [];
    const tool = createHttpServer((req, res) => {
      const { 'x-slurm-user-name': user, 'x-slurm-user-token': token } = req.headers;
      asked.push([req.url, user?.toString(), token?.toString()]);
      res.setHeader('Content-Type', 'application/json').end('{}');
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
