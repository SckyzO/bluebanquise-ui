import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SiteError } from '../site';
import { PAGE_FILES, readPage } from './page';
import { PAGE_CSP } from './page-headers';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = join(HERE, '..', 'control');
const FILES = Object.keys(PAGE_FILES).sort();

describe('readPage', () => {
  it('reads the five files, each with its type', () => {
    const page = readPage(DIR);
    expect([...page.keys()].sort()).toEqual(FILES);
    expect(FILES).toEqual(['control.css', 'index.html', 'main.js', 'page.js', 'view.js']);
    expect(page.get('index.html')?.type).toBe('text/html; charset=utf-8');
    expect(page.get('control.css')?.type).toBe('text/css; charset=utf-8');
    for (const name of ['main.js', 'page.js', 'view.js']) {
      expect(page.get(name)?.type).toBe('text/javascript; charset=utf-8');
    }
    expect(page.get('view.js')?.body.equals(readFileSync(join(DIR, 'view.js')))).toBe(true);
  });

  it('throws a SiteError that names a missing file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-'));
    try {
      for (const name of FILES.filter((f) => f !== 'view.js')) writeFileSync(join(dir, name), '');
      expect(() => readPage(dir)).toThrow(SiteError);
      expect(() => readPage(dir)).toThrow(`cannot read ${dir}/view.js: ENOENT`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('states the CSP of the Global Constraints', () => {
    expect(PAGE_CSP).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    );
  });
});

describe('the files of the page', () => {
  const text = (name: string) => readFileSync(join(DIR, name), 'utf8');

  it('are the ones index.html and the scripts name', () => {
    const html = text('index.html');
    const links = [...html.matchAll(/\b(?:src|href)="([^"#]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      if (/^[a-z]+:|^\//.test(link)) continue;
      expect(FILES, link).toContain(link);
    }
    for (const name of FILES.filter((f) => f.endsWith('.js'))) {
      for (const m of text(name).matchAll(/from '\.\/([^']+)'/g)) {
        expect(FILES, `${name} imports ${m[1]}`).toContain(m[1]);
      }
    }
  });

  it('are exactly the ones the Dockerfile copies into /app/dist-lab/control/', () => {
    const dockerfile = readFileSync(join(HERE, '..', 'Dockerfile'), 'utf8');
    const copies = dockerfile
      .replace(/\\\n/g, ' ')
      .split('\n')
      .filter(
        (line) => line.startsWith('COPY') && line.trimEnd().endsWith(' /app/dist-lab/control/')
      );
    expect(copies).toHaveLength(1);
    const sources = copies[0]
      .split(/\s+/)
      .filter((word) => word.startsWith('lab/site/control/'))
      .map((word) => word.slice('lab/site/control/'.length));
    expect(sources.sort()).toEqual(FILES);
  });
});
