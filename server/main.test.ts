import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type Io, type Paths } from './main';
import { freePort } from './testing/port';
import { writeFixtureDist } from './testing/site';

let appDir: string;
let paths: Paths;
let out: string[];
let err: string[];

function makeIo(waitForStop: () => Promise<void> = () => Promise.resolve()): Io {
  return { out: (l) => out.push(l), err: (l) => err.push(l), waitForStop };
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
    expect(err).toEqual(['bbui: unknown command "nope": the commands are serve and healthcheck']);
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
