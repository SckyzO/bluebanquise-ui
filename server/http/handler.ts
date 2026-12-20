import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import type { Metrics, Route } from './metrics';
import type { Asset, Site } from './site';

// The headers nginx sent before this server, value for value, except `blob:` in
// img-src: the Cosmos avatar crop loads the picked photo from a blob: URL.
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';

type Deps = { site: Site; config: Asset; basePath: string; metrics: Metrics };

function matches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  const weak = (tag: string) => tag.trim().replace(/^W\//, '');
  return header.split(',').some((tag) => weak(tag) === weak(etag));
}

export function createHandler({ site, config, basePath, metrics }: Deps): RequestListener {
  const head = (req: IncomingMessage) => req.method === 'HEAD';

  function text(
    req: IncomingMessage,
    res: ServerResponse,
    route: Route,
    status: number,
    body: string,
    extra: Record<string, string> = {}
  ): void {
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      ...extra,
    });
    metrics.count(route, status);
    res.end(head(req) ? undefined : body);
  }

  function serve(
    req: IncomingMessage,
    res: ServerResponse,
    route: Route,
    asset: Asset,
    cacheControl: string,
    revalidate: boolean
  ): void {
    const headers: Record<string, string | number> = {
      ...SECURITY_HEADERS,
      'Cache-Control': cacheControl,
    };
    if (asset.gzip) headers['Vary'] = 'Accept-Encoding';
    if (revalidate) {
      headers['ETag'] = asset.etag;
      if (matches(req.headers['if-none-match'], asset.etag)) {
        res.writeHead(304, headers);
        metrics.count(route, 304);
        res.end();
        return;
      }
    }
    const zipped = asset.gzip !== null && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = zipped && asset.gzip ? asset.gzip : asset.body;
    if (zipped) headers['Content-Encoding'] = 'gzip';
    headers['Content-Type'] = asset.type;
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    metrics.count(route, 200);
    res.end(head(req) ? undefined : body);
  }

  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      text(req, res, 'other', 405, 'Method not allowed\n', { Allow: 'GET, HEAD' });
      return;
    }
    const target = req.url ?? '';
    if (!target.startsWith('/')) {
      text(req, res, 'other', 400, 'Bad request\n');
      return;
    }
    const cut = target.search(/[?#]/);
    const path = cut === -1 ? target : target.slice(0, cut);
    if (path === '/healthz') {
      text(req, res, 'healthz', 200, 'ok\n');
      return;
    }
    if (path === '/metrics') {
      text(req, res, 'metrics', 200, metrics.render(), {
        'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      });
      return;
    }
    if (basePath !== '/' && path === basePath.slice(0, -1)) {
      // The target is the configured base plus the query, never built from the path.
      const query = target.startsWith('?', path.length)
        ? target.slice(path.length).split('#')[0]
        : '';
      text(req, res, 'other', 301, 'Moved permanently\n', { Location: basePath + query });
      return;
    }
    if (!path.startsWith(basePath)) {
      text(req, res, 'other', 404, 'Not found\n');
      return;
    }
    const rel = `/${path.slice(basePath.length)}`;
    if (rel === '/config.json') {
      serve(req, res, 'config', config, 'no-store', false);
    } else if (rel.startsWith('/assets/')) {
      const asset = site.files.get(rel);
      if (asset) serve(req, res, 'asset', asset, IMMUTABLE, true);
      else text(req, res, 'other', 404, 'Not found\n');
    } else {
      const file = site.files.get(rel);
      serve(req, res, 'page', file ?? site.index, 'no-cache', true);
    }
  };
}
