import { Agent, createServer, request, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { power } from '../../../src/sim/operation';
import {
  dcgmMetrics,
  nodeExporterMetrics,
  TEXT_FORMAT,
} from '../../../src/sim/serialize/exporters';
import { advance, createWorld, type World } from '../../../src/sim/world';
import { createProposed } from '../proposed';
import { createExporterHandler, type ExporterKind } from './exporters';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const HOST = '127.0.0.1';

const servers: Server[] = [];
let logged: string[] = [];
const proposed = createProposed(true);

async function serve(kind: ExporterKind, world: () => World): Promise<number> {
  const server = createServer(
    createExporterHandler(kind, { world, proposed, log: (l) => logged.push(l) })
  );
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  logged = [];
  proposed.set(true);
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((resolve) => {
          s.closeAllConnections();
          s.close(() => resolve());
        })
    )
  );
});

type Answer = { status: number; headers: Record<string, unknown>; body: string };

function get(
  port: number,
  path: string,
  host: string | undefined,
  options: { method?: string; agent?: Agent } = {}
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: HOST,
        port,
        path,
        method: options.method ?? 'GET',
        agent: options.agent,
        headers: host === undefined ? {} : { Host: host },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString(),
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

describe('the node exporter', () => {
  it('answers a host by its Host header', async () => {
    const w = createWorld(NOW);
    const port = await serve('node', () => w);
    const res = await get(port, '/metrics', `c001:${port}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(res.headers['content-type']).toBe(TEXT_FORMAT);
    expect(res.body).toBe(nodeExporterMetrics(w, 'c001'));
  });

  it('lower-cases the host', async () => {
    const w = createWorld(NOW);
    const port = await serve('node', () => w);
    expect((await get(port, '/metrics', 'C001:9100')).status).toBe(200);
  });

  it('cuts the connection of a host that does not answer', async () => {
    const w = createWorld(NOW);
    expect(nodeExporterMetrics(w, 'c212')).toBeNull();
    const port = await serve('node', () => w);
    const error = await get(port, '/metrics', 'c212:9100').then(
      () => null,
      (e: NodeJS.ErrnoException) => e
    );
    expect(error).not.toBeNull();
    expect(
      ['ECONNRESET', 'UND_ERR_SOCKET'].includes(error?.code ?? '') ||
        /hang up/.test(error?.message ?? '')
    ).toBe(true);

    // On the wire: not a byte before the end.
    const bytes = await new Promise<number>((resolve) => {
      let n = 0;
      const socket = connect(port, HOST, () =>
        socket.write(`GET /metrics HTTP/1.1\r\nHost: c212:9100\r\n\r\n`)
      );
      socket.on('data', (d) => (n += d.length));
      socket.on('error', () => {});
      socket.on('close', () => resolve(n));
    });
    expect(bytes).toBe(0);
  });

  it('cuts a dead host on a kept-alive connection, then serves the next', async () => {
    const w = createWorld(NOW);
    const port = await serve('node', () => w);
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    try {
      expect((await get(port, '/metrics', 'c001:9100', { agent })).status).toBe(200);
      power(w, ['c001'], 'off', 'jdoe');
      advance(w, w.now + 60_000);
      await expect(get(port, '/metrics', 'c001:9100', { agent })).rejects.toThrow();
      expect((await get(port, '/metrics', 'c002:9100', { agent })).status).toBe(200);
    } finally {
      agent.destroy();
    }
  });

  it('answers 404 for a host the inventory does not have', async () => {
    const port = await serve('node', () => createWorld(NOW));
    const res = await get(port, '/metrics', 'nope:9100');
    expect(res.status).toBe(404);
    expect(res.body).toBe('unknown host nope\n');
  });

  it('answers 404 for any other path', async () => {
    const port = await serve('node', () => createWorld(NOW));
    const res = await get(port, '/', 'c001:9100');
    expect(res.status).toBe(404);
    expect(res.body).toBe('Not found\n');
  });
});

describe('the dcgm exporter', () => {
  it('answers a GPU host', async () => {
    const w = createWorld(NOW);
    const port = await serve('dcgm', () => w);
    const res = await get(port, '/metrics', 'g042:9400');
    expect(res.status).toBe(200);
    expect(res.body).toBe(dcgmMetrics(w, 'g042'));
  });

  it('answers 404 for a host with no GPU', async () => {
    const port = await serve('dcgm', () => createWorld(NOW));
    const res = await get(port, '/metrics', 'c001:9400');
    expect(res.status).toBe(404);
    expect(res.body).toBe('unknown host c001\n');
  });
});

describe('the ipmi exporter', () => {
  it('answers a BMC that is down with four ipmi_up at 0', async () => {
    const port = await serve('ipmi', () => createWorld(NOW));
    const res = await get(
      port,
      '/ipmi?module=hw_supermicro_as2125&target=c330-bmc',
      `127.0.0.1:${port}`
    );
    expect(res.status).toBe(200);
    expect(res.body.match(/^ipmi_up\{collector="\w+"\} 0$/gm)).toHaveLength(4);
  });

  it('refuses a module of no hardware group', async () => {
    const port = await serve('ipmi', () => createWorld(NOW));
    const res = await get(port, '/ipmi?module=nope&target=c001-bmc', undefined);
    expect(res.status).toBe(400);
    expect(res.body).toBe('unknown module "nope"\n');
  });

  it('needs a target', async () => {
    const port = await serve('ipmi', () => createWorld(NOW));
    const res = await get(port, '/ipmi?module=hw_supermicro_as2125', undefined);
    expect(res.status).toBe(400);
    expect(res.body).toBe('target is needed\n');
  });

  it('answers 404 on /metrics', async () => {
    const port = await serve('ipmi', () => createWorld(NOW));
    expect((await get(port, '/metrics', undefined)).status).toBe(404);
  });
});

describe('the cluster exporters', () => {
  it.each(['slurm', 'supervision'] as const)('serves /metrics of the %s exporter', async (kind) => {
    const port = await serve(kind, () => createWorld(NOW));
    const res = await get(port, '/metrics', undefined);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(TEXT_FORMAT);
    expect(res.body.length).toBeGreaterThan(0);
  });
});

describe('the supervision exporter', () => {
  it('follows the proposals at each scrape', async () => {
    const w = createWorld(NOW);
    const port = await serve('supervision', () => w);
    const scrape = async () => (await get(port, '/metrics', undefined)).body;
    expect(await scrape()).toContain('probe="check_prometheus@node_temperature"');
    proposed.set(false);
    expect(await scrape()).not.toContain('check_prometheus');
    proposed.set(true);
    expect(await scrape()).toContain('check_prometheus');
  });
});

describe('every exporter', () => {
  it.each(['node', 'dcgm', 'ipmi', 'slurm', 'supervision'] as const)(
    'refuses POST on the %s exporter with 405',
    async (kind) => {
      const port = await serve(kind, () => createWorld(NOW));
      const res = await get(port, '/metrics', 'c001:9100', { method: 'POST' });
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('GET');
    }
  );

  it('answers 500 and logs one line when world() throws, and again the next time', async () => {
    const port = await serve('node', () => {
      throw new Error('the world is gone\nsecond line');
    });
    for (let i = 1; i <= 2; i++) {
      const res = await get(port, '/metrics', 'c001:9100');
      expect(res.status).toBe(500);
      expect(logged).toHaveLength(i);
    }
    expect(logged[0]).toContain('the world is gone second line');
    expect(logged[0]).not.toContain('\n');
  });
});
