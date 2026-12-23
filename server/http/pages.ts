import type { IncomingMessage, ServerResponse } from 'node:http';
import { createText } from './front';
import { SECURITY_HEADERS } from './headers';
import type { Metrics, Route } from './metrics';
import type { Asset, Site } from './site';

type Deps = {
  site: Site;
  config: Asset;
  metrics: Metrics;
  /** Who may keep the hashed assets: `private` when they are behind a login. */
  assets: 'public' | 'private';
};

function matches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  const weak = (tag: string) => tag.trim().replace(/^W\//, '');
  return header.split(',').some((tag) => weak(tag) === weak(etag));
}

/** The built app: its assets, `config.json`, and the page for any other path. GET and HEAD only. */
export function createPages({
  site,
  config,
  metrics,
  assets,
}: Deps): (req: IncomingMessage, res: ServerResponse, rel: string) => void {
  const text = createText(metrics);
  const immutable = `${assets}, max-age=31536000, immutable`;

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
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return (req, res, rel) => {
    if (rel === '/config.json') {
      serve(req, res, 'config', config, 'no-store', false);
    } else if (rel.startsWith('/assets/')) {
      const asset = site.files.get(rel);
      if (asset) serve(req, res, 'asset', asset, immutable, true);
      else text(req, res, 'other', 404, 'Not found\n');
    } else {
      const file = site.files.get(rel);
      serve(req, res, 'page', file ?? site.index, 'no-cache', true);
    }
  };
}
