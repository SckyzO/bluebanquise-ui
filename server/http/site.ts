import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

export type Asset = { body: Buffer; gzip: Buffer | null; type: string; etag: string };
export type Site = { files: Map<string, Asset>; index: Asset };

export class SiteError extends Error {}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export function contentType(file: string): string {
  return TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
}

const compressible = (type: string) =>
  type.startsWith('text/') || type === 'application/json' || type === 'image/svg+xml';

// Compressed once at load: the handler only picks a copy.
export function makeAsset(body: Buffer, type: string): Asset {
  const digest = createHash('sha256').update(body).digest('base64url').slice(0, 27);
  return {
    body,
    gzip: compressible(type) ? gzipSync(body) : null,
    type,
    etag: `W/"${digest}"`,
  };
}

/** What the server tells the page through the meta tags of index.html. */
type Page = {
  basePath: string;
  mode: 'demo' | 'live';
  /** The optional tools the site has. */
  tools: readonly ('loki' | 'slurmrestd')[];
  /** Whether the server runs the planned maintenances. */
  plans: boolean;
  /** Whether the demo opens on its login page. */
  demoLogin: boolean;
};

/** Writes a value of the server's own, never a request's: it is not escaped. */
function setMeta(html: string, name: string, content: string): string {
  const meta = new RegExp(`(<meta name="${name}" content=")[^"]*(")`);
  if (!meta.test(html)) {
    throw new SiteError(
      `dist/index.html has no <meta name="${name}">: was it built from this repository?`
    );
  }
  return html.replace(meta, (_, open: string, close: string) => `${open}${content}${close}`);
}

function rewriteIndex(html: string, { basePath, mode, tools, plans, demoLogin }: Page): string {
  let page = setMeta(html, 'bbui-base-path', basePath);
  page = setMeta(page, 'bbui-mode', mode);
  page = setMeta(page, 'bbui-tools', tools.join(' '));
  page = setMeta(page, 'bbui-plans', plans ? 'yes' : 'no');
  page = setMeta(page, 'bbui-demo-login', demoLogin ? 'yes' : 'no');
  if (!/(?:src|href)="\.\/assets\//.test(page)) {
    throw new SiteError('dist/index.html has no ./assets/ reference: build it with base "./"');
  }
  return page
    .replaceAll('src="./assets/', `src="${basePath}assets/`)
    .replaceAll('href="./assets/', `href="${basePath}assets/`);
}

function walk(root: string, rel: string, into: Map<string, Asset>): void {
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const path = `${rel}/${entry.name}`;
    if (entry.isDirectory()) walk(root, path, into);
    else if (path !== '/index.html') {
      into.set(path, makeAsset(readFileSync(join(root, path)), contentType(entry.name)));
    }
  }
}

// The built app, read once. index.html is kept apart: it is rewritten for the page's settings.
export function loadSite(distDir: string, page: Page): Site {
  const indexPath = join(distDir, 'index.html');
  let html: string;
  try {
    html = readFileSync(indexPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown error';
    throw new SiteError(`cannot read ${indexPath}: ${code}`);
  }
  const index = makeAsset(Buffer.from(rewriteIndex(html, page)), contentType('index.html'));
  const files = new Map<string, Asset>();
  walk(distDir, '', files);
  return { files, index };
}
