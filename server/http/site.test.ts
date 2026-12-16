import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFixtureDist } from '../testing/site';
import { loadSite, SiteError } from './site';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-site-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('loadSite', () => {
  it('rewrites the page under a base path', () => {
    writeFixtureDist(dir);
    const html = loadSite(dir, '/webui/bbui/').index.body.toString();
    expect(html).toContain('content="/webui/bbui/"');
    expect(html).toContain('src="/webui/bbui/assets/index-abc.js"');
    expect(html).toContain('href="/webui/bbui/assets/index-abc.css"');
  });

  it('rewrites the page under the root', () => {
    writeFixtureDist(dir);
    expect(loadSite(dir, '/').index.body.toString()).toContain('src="/assets/index-abc.js"');
  });

  it('types, gzips and keeps index.html out of the files', () => {
    writeFixtureDist(dir);
    const { files } = loadSite(dir, '/');
    const js = files.get('/assets/index-abc.js');
    expect(js?.type).toBe('text/javascript; charset=utf-8');
    expect(js?.gzip).not.toBeNull();
    expect(js?.etag).toMatch(/^W\/"[A-Za-z0-9_-]{27}"$/);
    const font = files.get('/assets/font.woff2');
    expect(font?.type).toBe('font/woff2');
    expect(font?.gzip).toBeNull();
    expect(files.has('/index.html')).toBe(false);
  });

  it('refuses a page without the meta', () => {
    writeFixtureDist(dir);
    writeFileSync(join(dir, 'index.html'), '<script src="./assets/a.js"></script>');
    expect(() => loadSite(dir, '/')).toThrow(/bbui-base-path/);
    expect(() => loadSite(dir, '/')).toThrow(SiteError);
  });

  it('refuses a page without ./assets/', () => {
    writeFixtureDist(dir);
    writeFileSync(join(dir, 'index.html'), '<meta name="bbui-base-path" content="/" />');
    expect(() => loadSite(dir, '/')).toThrow(/base "\.\/"/);
  });
});
