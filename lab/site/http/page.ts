import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SiteError } from '../site';

// The control page's files, read once at start. The list is closed: a path that is not one of
// these is a 404, so no request names a file on disk.

const JS = 'text/javascript; charset=utf-8';

export const PAGE_FILES: Readonly<Record<string, string>> = {
  'index.html': 'text/html; charset=utf-8',
  'control.css': 'text/css; charset=utf-8',
  'main.js': JS,
  'page.js': JS,
  'view.js': JS,
};

export const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export type Page = ReadonlyMap<string, { type: string; body: Buffer }>;

/** The files of `PAGE_FILES` in `dir`; a file it cannot read is a SiteError, at start. */
export function readPage(dir: string): Page {
  const page = new Map<string, { type: string; body: Buffer }>();
  for (const [name, type] of Object.entries(PAGE_FILES)) {
    const path = join(dir, name);
    try {
      page.set(name, { type, body: readFileSync(path) });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? String(error);
      throw new SiteError(`cannot read ${path}: ${code}`);
    }
  }
  return page;
}
