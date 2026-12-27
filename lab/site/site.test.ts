import { Agent, request, type Server as HttpServer } from 'node:http';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUsersReader } from '../../server/auth/users';
import { createWorld } from '../../src/sim/world';
import { createProposed } from './proposed';
import { SiteError, siteAnswers, startSite, type Site, type SitePorts } from './site';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const HOST = '127.0.0.1';
const ANY_PORTS: SitePorts = {
  federator: 0,
  supervision: 0,
  operation: 0,
  slurm: 0,
  slurmrestd: 0,
  node: 0,
  dcgm: 0,
  ipmi: 0,
  slurmExporter: 0,
  supervisionExporter: 0,
  control: 0,
};
const LOGIN = { user: 'bbui-reader', token: 'site-test-token' };
const users = createUsersReader(join(__dirname, '../../server/auth/fixtures/users'), () => {});

// The HTTP servers the site makes, for a test that needs to reach one.
const { made } = vi.hoisted(() => ({ made: [] as HttpServer[] }));
vi.mock('node:http', async (importOriginal) => {
  const http = await importOriginal<typeof import('node:http')>();
  const createServer = (...args: Parameters<typeof http.createServer>) => {
    const server = http.createServer(...args);
    made.push(server);
    return server;
  };
  return { ...http, createServer };
});

const proposed = createProposed(true);
let running: Site | undefined;
let afterWrite: ReturnType<typeof vi.fn<() => void>>;
let logged: string[];
let printed: string[];

async function start(ports: SitePorts = ANY_PORTS): Promise<Site> {
  afterWrite = vi.fn();
  logged = [];
  printed = [];
  made.length = 0;
  proposed.set(true);
  const w = createWorld(NOW);
  running = await startSite({
    world: () => w,
    users,
    slurmrestd: LOGIN,
    proposed,
    control: (_req, res) => res.end('control'),
    host: HOST,
    ports,
    log: (line) => logged.push(line),
    print: (line) => printed.push(line),
    afterWrite,
  });
  return running;
}

async function stop(): Promise<void> {
  const site = running;
  running = undefined;
  await site?.stop();
}

afterEach(stop);

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve((server.address() as AddressInfo).port));
  });
}

const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

/** `n` ports nothing listens on, all different: held together, then let go. */
async function freePorts(n: number): Promise<number[]> {
  const servers = Array.from({ length: n }, () => createServer());
  const ports = await Promise.all(servers.map((s) => listen(s, 0)));
  await Promise.all(servers.map(close));
  return ports;
}

describe('the site', () => {
  it.each(['supervision', 'operation', 'slurm'] as const)(
    'serves the %s pack to a viewer on its port',
    async (pack) => {
      const { ports } = await start();
      const res = await fetch(`http://${HOST}:${ports[pack]}/webui/${pack}/api/summary`, {
        headers: { Authorization: basic('akim', 'akim-pw') },
      });
      expect(res.status).toBe(200);
    }
  );

  it('switches what BBUI proposes upstream, on the federator and on Supervision', async () => {
    const { ports } = await start();
    const hosts = `http://${HOST}:${ports.federator}/webui/cluster/api/hosts`;
    const groups = `http://${HOST}:${ports.supervision}/webui/supervision/api/groups`;
    const headers = { Authorization: basic('jdoe', 'jdoe-pw') };
    for (const on of [true, false, true]) {
      proposed.set(on);
      const list = await fetch(hosts, { headers });
      expect(list.status).toBe(200);
      expect((await list.text()).includes('"groups"')).toBe(on);
      expect((await fetch(groups, { headers })).status).toBe(on ? 200 : 404);
    }
  });

  it("prints the federator's AUDIT line of a refused write, and does not log it", async () => {
    const { ports } = await start();
    const res = await fetch(`http://${HOST}:${ports.federator}/webui/cluster/api/hosts`, {
      method: 'POST',
      headers: { Authorization: basic('jdoe', 'jdoe-pw'), 'Content-Type': 'text/plain' },
      body: 'a=b',
    });
    expect(res.status).toBe(415);
    expect(printed).toEqual([
      expect.stringMatching(/^AUDIT user="jdoe" pack="cluster" action="POST \/api\/hosts" /),
    ]);
    expect(logged).toEqual([]);
  });

  it('serves slurmrestd to its login', async () => {
    const { ports } = await start();
    const res = await fetch(`http://${HOST}:${ports.slurmrestd}/slurm/v0.0.46/jobs`, {
      headers: { 'X-SLURM-USER-NAME': LOGIN.user, 'X-SLURM-USER-TOKEN': LOGIN.token },
    });
    expect(res.status).toBe(200);
  });

  it('opens eleven listeners, and answers on them all', async () => {
    const { ports } = await start();
    const open = Object.values(ports);
    expect(open).toHaveLength(11);
    expect(new Set(open).size).toBe(11);
    expect(open.every((p) => p > 0)).toBe(true);
    expect(await siteAnswers(HOST, ports)).toBe(true);
  });

  it('calls afterWrite once for a write', async () => {
    const { ports } = await start();
    const res = await fetch(
      `http://${HOST}:${ports.supervision}/webui/supervision/api/hosts/c001/probe`,
      {
        method: 'POST',
        headers: { Authorization: basic('jdoe', 'jdoe-pw'), 'Content-Type': 'application/json' },
        body: '{}',
      }
    );
    expect(res.status).toBe(202);
    expect(afterWrite).toHaveBeenCalledTimes(1);
  });

  it('answers on every port until it stops', async () => {
    const { ports } = await start();
    expect(await siteAnswers(HOST, ports)).toBe(true);
    const [closed] = await freePorts(1);
    expect(await siteAnswers(HOST, { ...ports, slurmrestd: closed })).toBe(false);
    await stop();
    expect(await siteAnswers(HOST, ports)).toBe(false);
  });

  it('logs an error of a listener in one line, and keeps answering', async () => {
    const { ports } = await start();
    const supervision = made.find(
      (s) => (s.address() as AddressInfo | null)?.port === ports.supervision
    );
    // What Node emits when it cannot accept a connection (out of file descriptors).
    const error = Object.assign(new Error('accept EMFILE'), { code: 'EMFILE' });
    expect(supervision).toBeDefined();
    supervision?.emit('error', error);
    expect(logged).toEqual([
      `the listener on port ${ports.supervision} failed: Error: accept EMFILE`,
    ]);
    expect(await siteAnswers(HOST, ports)).toBe(true);
  });

  it('stops in under a second while a client holds a keep-alive connection', async () => {
    const { ports } = await start();
    const agent = new Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      const req = request({ host: HOST, port: ports.supervision, path: '/', agent }, (res) => {
        res.resume();
        res.on('end', resolve);
      });
      req.on('error', reject);
      req.end();
    });
    const started = Date.now();
    await stop();
    agent.destroy();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('closes what it opened when a port is taken', async () => {
    const holder = createServer();
    const taken = await listen(holder, 0);
    try {
      const [federator, supervision, operation, slurmrestd, ...exporters] = await freePorts(10);
      const [node, dcgm, ipmi, slurmExporter, supervisionExporter, control] = exporters;
      const error: unknown = await start({
        federator,
        supervision,
        operation,
        slurm: taken,
        slurmrestd,
        node,
        dcgm,
        ipmi,
        slurmExporter,
        supervisionExporter,
        control,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SiteError);
      expect((error as Error).message).toBe(`port ${taken} is already taken`);
      // Listening again on the site's other ports succeeds.
      for (const port of [federator, supervision, operation, slurmrestd, ...exporters]) {
        const again = createServer();
        await listen(again, port);
        await close(again);
      }
    } finally {
      await close(holder);
    }
  });

  it('names the address it cannot listen on', async () => {
    // 192.0.2.1 is a documentation address (RFC 5737): no machine has it.
    const w = createWorld(NOW);
    const error: unknown = await startSite({
      world: () => w,
      users,
      slurmrestd: LOGIN,
      proposed,
      control: () => {},
      host: '192.0.2.1',
      ports: ANY_PORTS,
      log: () => {},
      print: () => {},
      afterWrite: () => {},
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SiteError);
    expect((error as Error).message).toBe('cannot listen on 192.0.2.1:0: EADDRNOTAVAIL');
  });
});
