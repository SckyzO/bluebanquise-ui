import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFixtureDist } from '../testing/site';
import { loadSite, SiteError } from './site';

const demo = (basePath: string) =>
  ({
    basePath,
    mode: 'demo',
    tools: ['loki', 'slurmrestd'],
    plans: true,
    demoLogin: false,
  }) as const;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-site-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('loadSite', () => {
  it('rewrites the page under a base path', () => {
    writeFixtureDist(dir);
    const html = loadSite(dir, demo('/webui/bbui/')).index.body.toString();
    expect(html).toContain('content="/webui/bbui/"');
    expect(html).toContain('src="/webui/bbui/assets/index-abc.js"');
    expect(html).toContain('href="/webui/bbui/assets/index-abc.css"');
  });

  it('rewrites the page under the root', () => {
    writeFixtureDist(dir);
    expect(loadSite(dir, demo('/')).index.body.toString()).toContain('src="/assets/index-abc.js"');
  });

  it('types, gzips and keeps index.html out of the files', () => {
    writeFixtureDist(dir);
    const { files } = loadSite(dir, demo('/'));
    const js = files.get('/assets/index-abc.js');
    expect(js?.type).toBe('text/javascript; charset=utf-8');
    expect(js?.gzip).not.toBeNull();
    expect(js?.etag).toMatch(/^W\/"[A-Za-z0-9_-]{27}"$/);
    const font = files.get('/assets/font.woff2');
    expect(font?.type).toBe('font/woff2');
    expect(font?.gzip).toBeNull();
    expect(files.has('/index.html')).toBe(false);
  });

  it('serves the licenses as text, which a browser shows', () => {
    writeFixtureDist(dir);
    writeFileSync(join(dir, 'licenses.txt'), 'Copyright (c) Hannes Hörl\n');
    const file = loadSite(dir, demo('/')).files.get('/licenses.txt');
    expect(file?.type).toBe('text/plain; charset=utf-8');
  });

  it('tells the page its mode and the optional tools of the site', () => {
    writeFixtureDist(dir);
    const page = (mode: 'demo' | 'live', tools: ('loki' | 'slurmrestd')[], plans = false) =>
      loadSite(dir, { basePath: '/', mode, tools, plans, demoLogin: false }).index.body.toString();
    const live = page('live', ['loki']);
    expect(live).toContain('<meta name="bbui-mode" content="live" />');
    expect(live).toContain('<meta name="bbui-tools" content="loki" />');
    expect(live).toContain('<meta name="bbui-plans" content="no" />');
    expect(page('live', [], true)).toContain('<meta name="bbui-plans" content="yes" />');
    expect(page('live', [])).toContain('<meta name="bbui-tools" content="" />');
    const both = page('demo', ['loki', 'slurmrestd']);
    expect(both).toContain('<meta name="bbui-mode" content="demo" />');
    expect(both).toContain('<meta name="bbui-tools" content="loki slurmrestd" />');
  });

  it.each([
    [true, 'yes'],
    [false, 'no'],
  ])('tells the page whether the demo has its login page: %s', (demoLogin, content) => {
    writeFixtureDist(dir);
    // Neither value can come from the build.
    const index = join(dir, 'index.html');
    const html = readFileSync(index, 'utf8');
    writeFileSync(index, html.replace('login" content="no"', 'login" content=""'));
    const page = loadSite(dir, { ...demo('/'), demoLogin }).index.body.toString();
    expect(page).toContain(`<meta name="bbui-demo-login" content="${content}" />`);
  });

  it.each(['bbui-base-path', 'bbui-mode', 'bbui-tools', 'bbui-plans', 'bbui-demo-login'])(
    'refuses a page without the %s meta',
    (name) => {
      writeFixtureDist(dir);
      const index = join(dir, 'index.html');
      const html = readFileSync(index, 'utf8');
      writeFileSync(index, html.replace(`<meta name="${name}"`, '<meta name="other"'));
      expect(() => loadSite(dir, demo('/'))).toThrow(SiteError);
      expect(() => loadSite(dir, demo('/'))).toThrow(`has no <meta name="${name}">`);
    }
  );

  it('refuses a page without ./assets/', () => {
    writeFixtureDist(dir);
    const index = join(dir, 'index.html');
    writeFileSync(index, readFileSync(index, 'utf8').replaceAll('./assets/', '/assets/'));
    expect(() => loadSite(dir, demo('/'))).toThrow(/base "\.\/"/);
  });
});
