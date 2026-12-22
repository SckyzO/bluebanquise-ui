import type { IncomingMessage, ServerResponse } from 'node:http';
import { SECURITY_HEADERS } from './headers';
import type { Metrics, Route } from './metrics';

// What the handlers of the two modes share: how a request's target is read, the answers that stay
// outside the base path, and the plain text ones.

/** A request's target as it came: nothing is decoded. `search` keeps its question mark. */
export type Target = { path: string; search: string };

/** null for a target that is not a path: the absolute form, or `*`. */
export function readTarget(target: string): Target | null {
  if (!target.startsWith('/')) return null;
  const [sent = ''] = target.split('#');
  const cut = sent.indexOf('?');
  return cut === -1
    ? { path: sent, search: '' }
    : { path: sent.slice(0, cut), search: sent.slice(cut) };
}

/** Sends an answer of the server's own, `no-store`, and counts it. */
export function createText(metrics: Metrics) {
  return (
    req: IncomingMessage,
    res: ServerResponse,
    route: Route,
    status: number,
    body: string,
    extra: Record<string, string> = {}
  ): void => {
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      ...extra,
    });
    metrics.count(route, status);
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

export function createFront({ basePath, metrics }: { basePath: string; metrics: Metrics }) {
  const text = createText(metrics);
  return {
    text,

    badRequest(req: IncomingMessage, res: ServerResponse): void {
      text(req, res, 'other', 400, 'Bad request\n');
    },

    /** Whether the method is GET or HEAD. Any other gets its 405. */
    reads(req: IncomingMessage, res: ServerResponse): boolean {
      if (req.method === 'GET' || req.method === 'HEAD') return true;
      text(req, res, 'other', 405, 'Method not allowed\n', { Allow: 'GET, HEAD' });
      return false;
    },

    /** Answers `/healthz` and `/metrics`; false for any other path. */
    status(req: IncomingMessage, res: ServerResponse, path: string): boolean {
      if (path === '/healthz') {
        text(req, res, 'healthz', 200, 'ok\n');
        return true;
      }
      if (path === '/metrics') {
        text(req, res, 'metrics', 200, metrics.render(), {
          'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
        });
        return true;
      }
      return false;
    },

    /** The path under the base, its `/` kept. null outside it, once redirected or refused. */
    under(req: IncomingMessage, res: ServerResponse, { path, search }: Target): string | null {
      if (basePath !== '/' && path === basePath.slice(0, -1)) {
        // The target is the configured base plus the query, never built from the path.
        text(req, res, 'other', 301, 'Moved permanently\n', { Location: basePath + search });
        return null;
      }
      if (!path.startsWith(basePath)) {
        text(req, res, 'other', 404, 'Not found\n');
        return null;
      }
      return `/${path.slice(basePath.length)}`;
    },
  };
}
