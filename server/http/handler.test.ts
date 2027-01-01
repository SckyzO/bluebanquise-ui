import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { send } from '../testing/http';
import { writeFixtureDist } from '../testing/site';
import { createHandler } from './handler';
import { createMetrics } from './metrics';
import { loadSite, makeAsset } from './site';

let dir: string;
let server: Server;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-handler-'));
  writeFixtureDist(dir);
});
afterEach(async () => {
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

async function start(basePath: string): Promise<void> {
  const site = loadSite(dir, {
    basePath,
    mode: 'demo',
    tools: ['loki', 'slurmrestd'],
    plans: true,
    demoLogin: false,
  });
  const config = makeAsset(Buffer.from('{"clusterName":"zephyr"}'), 'application/json');
  server = createServer(createHandler({ site, config, basePath, metrics: createMetrics() }));
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
}

const SECURITY: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

function expectSecurity(res: { headers: Record<string, unknown> }): void {
  for (const [name, value] of Object.entries(SECURITY)) expect(res.headers[name]).toBe(value);
}

describe('under /', () => {
  beforeEach(() => start('/'));

  it('serves the page with revalidation, security headers and an ETag', async () => {
    const res = await send(server, '/');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers.etag).toBeTruthy();
    expectSecurity(res);
    expect(res.body.toString()).toContain('src="/assets/index-abc.js"');
  });

  it('falls back to the page for client routes, even with a bad escape', async () => {
    const page = (await send(server, '/')).body;
    expect((await send(server, '/hosts/c017')).body).toEqual(page);
    const bad = await send(server, '/hosts/%E0%A4%A');
    expect(bad.status).toBe(200);
    expect(bad.body).toEqual(page);
  });

  it('serves the page for /index.html', async () => {
    const page = (await send(server, '/')).body;
    expect((await send(server, '/index.html')).body).toEqual(page);
  });

  it('caches assets for good and 404s unknown ones', async () => {
    const asset = await send(server, '/assets/index-abc.js');
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const gone = await send(server, '/assets/gone.js');
    expect(gone.status).toBe(404);
    expect(gone.headers['cache-control']).toBe('no-store');
    expect(gone.body.toString()).toBe('Not found\n');
  });

  it('serves config.json uncached', async () => {
    const res = await send(server, '/config.json');
    expect(res.body.toString()).toBe('{"clusterName":"zephyr"}');
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.etag).toBeUndefined();
  });

  it('negotiates gzip', async () => {
    const plain = (await send(server, '/assets/index-abc.js')).body;
    const zipped = await send(server, '/assets/index-abc.js', {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(zipped.headers.vary).toBe('Accept-Encoding');
    expect(gunzipSync(zipped.body)).toEqual(plain);
    const none = await send(server, '/assets/index-abc.js');
    expect(none.headers['content-encoding']).toBeUndefined();
    expect(none.headers.vary).toBe('Accept-Encoding');
  });

  it('answers 304 when the ETag matches', async () => {
    const first = await send(server, '/');
    const res = await send(server, '/', { headers: { 'If-None-Match': first.headers.etag ?? '' } });
    expect(res.status).toBe(304);
    expect(res.body.length).toBe(0);
  });

  it('answers HEAD with the headers of GET and no body', async () => {
    const get = await send(server, '/');
    const head = await send(server, '/', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(get.headers['content-length']);
    expect(head.body.length).toBe(0);
  });

  it('refuses other methods', async () => {
    const res = await send(server, '/', { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, HEAD');
    expect(res.body.toString()).toBe('Method not allowed\n');
  });

  it('answers /healthz and counts in /metrics', async () => {
    expect((await send(server, '/healthz')).body.toString()).toBe('ok\n');
    await send(server, '/');
    const res = await send(server, '/metrics');
    expect(res.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(res.body.toString()).toContain('bbui_http_requests_total{route="page",code="200"} 1');
  });

  it('carries the security headers on every answer', async () => {
    const etag = (await send(server, '/')).headers.etag ?? '';
    const answers = [
      await send(server, '/'),
      await send(server, '/', { headers: { 'If-None-Match': etag } }),
      await send(server, '/assets/gone.js'),
      await send(server, '/healthz'),
      await send(server, '/metrics'),
      await send(server, '/', { method: 'POST' }),
    ];
    expect(answers[1]?.status).toBe(304);
    for (const res of answers) expectSecurity(res);
  });

  it('refuses the absolute form', async () => {
    const { port } = server.address() as AddressInfo;
    const text = await new Promise<string>((resolve, reject) => {
      const socket = connect(port, '127.0.0.1', () => {
        socket.write('GET http://evil.example/ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      });
      let data = '';
      socket.on('data', (chunk) => (data += chunk.toString()));
      socket.on('end', () => resolve(data));
      socket.on('error', reject);
    });
    expect(text).toMatch(/^HTTP\/1\.1 400 /);
  });
});

describe('under /webui/bbui/', () => {
  beforeEach(() => start('/webui/bbui/'));

  it('serves the page, assets and config under the base', async () => {
    const page = await send(server, '/webui/bbui/hosts/c017');
    expect(page.body.toString()).toContain('src="/webui/bbui/assets/index-abc.js"');
    expect((await send(server, '/webui/bbui/index.html')).body).toEqual(page.body);
    expect((await send(server, '/webui/bbui/assets/index-abc.js')).headers['cache-control']).toBe(
      'public, max-age=31536000, immutable'
    );
    expect((await send(server, '/webui/bbui/config.json')).body.toString()).toBe(
      '{"clusterName":"zephyr"}'
    );
  });

  it('redirects the base without its slash, keeping the query', async () => {
    const res = await send(server, '/webui/bbui?director=1');
    expect(res.status).toBe(301);
    expect(res.body.toString()).toBe('Moved permanently\n');
    expect(res.headers.location).toBe('/webui/bbui/?director=1');
    expect(res.headers['cache-control']).toBe('no-store');
    expectSecurity(res);
  });

  it('404s outside the base and never redirects to a request-built URL', async () => {
    expect((await send(server, '/hosts/c017')).status).toBe(404);
    const res = await send(server, '//evil.example/webui/bbui');
    expect(res.status).toBe(404);
    expect(res.headers.location).toBeUndefined();
  });

  it('still answers /healthz and /metrics', async () => {
    expect((await send(server, '/healthz')).status).toBe(200);
    expect((await send(server, '/metrics')).status).toBe(200);
  });
});
