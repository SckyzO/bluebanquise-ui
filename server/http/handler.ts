import type { RequestListener } from 'node:http';
import { createFront, readTarget } from './front';
import type { Metrics } from './metrics';
import { createPages } from './pages';
import type { Asset, Site } from './site';

type Deps = { site: Site; config: Asset; basePath: string; metrics: Metrics };

/** The demo's handler: the pages, for anyone. The login page of the demo is the browser's alone. */
export function createHandler({ site, config, basePath, metrics }: Deps): RequestListener {
  const front = createFront({ basePath, metrics });
  const pages = createPages({ site, config, metrics, assets: 'public' });

  return (req, res) => {
    if (!front.reads(req, res)) return;
    const target = readTarget(req.url ?? '');
    if (target === null) {
      front.badRequest(req, res);
      return;
    }
    if (front.status(req, res, target.path)) return;
    const rel = front.under(req, res, target);
    if (rel !== null) pages(req, res, rel);
  };
}
