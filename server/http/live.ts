import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { auditLine } from '../auth/audit';
import { checkRequest, type AuthDeps, type Refusal } from '../auth/check';
import type { User, UsersSource } from '../auth/users';
import type { Database } from '../db/database';
import type { Repository } from '../db/repository';
import { oneLine } from '../oneLine';
import { relayRoute, type Tool } from '../relay/paths';
import { sendRelay, type createRelay } from '../relay/relay';
import { createFront, readTarget, type Target } from './front';
import type { Metrics, Route } from './metrics';
import { createPages } from './pages';
import type { Asset, Site } from './site';

type Deps = {
  site: Site;
  config: Asset;
  basePath: string;
  metrics: Metrics;
  users: UsersSource;
  verify(hash: string, password: string, user: string): Promise<boolean>;
  relay: ReturnType<typeof createRelay>;
  repository: Pick<Repository, 'lastVisit' | 'check'>;
  /** What `/api/v1/status` answers. */
  status: { version: string; schema: number; engine: Database['engine'] };
  /** An audit line, on stdout, as the packs print theirs. */
  audit(line: string): void;
  log(line: string): void;
};

/** Outside the base path and open to all: what watches the server has no login. */
const OPEN = ['/healthz', '/readyz', '/metrics'];
const RELAY = '/relay/';
const NOT_ALLOWED = { error: 'Method not allowed' };
const UNCHECKED = 'BBUI cannot check logins at the moment. Try again later.';

/** What an answer of this file counts as. The pages count their own. */
function routeOf(rel: string): Route {
  if (rel.startsWith('/api/')) return 'api';
  return rel.startsWith(RELAY) ? 'relay' : 'other';
}

/**
 * Live mode's handler: everything under the base path asks for the packs' login first, then come
 * the path, its method and its answer. Nothing a request does may end the process: whatever throws
 * is a 500 and one log line.
 */
export function createLiveHandler(deps: Deps): RequestListener {
  const { site, config, basePath, metrics, users, repository, log } = deps;
  const front = createFront({ basePath, metrics });
  const pages = createPages({ site, config, metrics, assets: 'private' });
  const auth: AuthDeps = {
    users: () => users.users(),
    verify: (hash, password, user) => deps.verify(hash, password, user),
    log,
  };

  /** The API's routes by path, each with what it answers to a read. */
  const api = new Map<string, (user: User) => Promise<unknown>>([
    ['/api/v1/me', me],
    ['/api/v1/status', async () => deps.status],
  ]);

  async function me({ name, role }: User): Promise<unknown> {
    let visit: number | null;
    try {
      visit = await repository.lastVisit(name);
    } catch {
      // The pages need the user and the level, not the database. The repository has logged why.
      return { user: name, role };
    }
    return { user: name, role, last_visit: visit === null ? null : new Date(visit).toISOString() };
  }

  function json(
    req: IncomingMessage,
    res: ServerResponse,
    route: Route,
    status: number,
    body: unknown,
    extra: Record<string, string> = {}
  ): void {
    const headers = { 'Content-Type': 'application/json', ...extra };
    front.text(req, res, route, status, JSON.stringify(body), headers);
  }

  function refuse(req: IncomingMessage, res: ServerResponse, rel: string, refusal: Refusal): void {
    const { status, headers, body, audit } = refusal;
    if (audit !== null) {
      const job = req.headers['x-bluebanquise-job']?.toString() ?? '';
      deps.audit(auditLine({ ...audit, pack: 'bbui', hosts: '', result: 'refused', job }));
    }
    front.text(req, res, routeOf(rel), status, body, headers);
  }

  async function forward(
    res: ServerResponse,
    route: { tool: Tool; path: string },
    query: string
  ): Promise<void> {
    // Left during the login: its `close` has passed, and nothing would stop the tool's request.
    if (res.closed) return;
    const gone = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) gone.abort();
    });
    const answer = await deps.relay(route, query, gone.signal);
    // The relay answers a 502 to a reader who left: the tool did not fail.
    if (!gone.signal.aborted) {
      metrics.count('relay', answer.status);
      metrics.countRelay(route.tool, answer.status);
    }
    await sendRelay(res, answer, log);
  }

  /** `rel` is the path under the base, `query` the request's without its question mark. */
  async function guarded(
    req: IncomingMessage,
    res: ServerResponse,
    rel: string,
    query: string
  ): Promise<void> {
    const method = req.method ?? '';
    const tool = rel.startsWith(RELAY) ? relayRoute(rel.slice(RELAY.length)) : null;
    const { authorization, 'content-type': contentType } = req.headers;
    const request = { method, path: rel, authorization, contentType };
    // Before the check: it reads the same users, and they may change while it runs.
    const readable = users.readable();
    const checked = await checkRequest(request, tool?.level ?? null, auth);
    if ('refusal' in checked) {
      // users.yml is broken, so a good login may fail: an open page would take a 401 for the last
      // word and stop asking. The same answer to any login, known or not. Without one, the 401 is
      // still what makes a browser ask for it: the users of users.d can log in.
      if (checked.refusal.status === 401 && authorization !== undefined && !readable) {
        if (routeOf(rel) === 'other') front.text(req, res, 'other', 503, `${UNCHECKED}\n`);
        else json(req, res, routeOf(rel), 503, { error: UNCHECKED });
        return;
      }
      refuse(req, res, rel, checked.refusal);
      return;
    }

    const read = api.get(rel);
    if (tool !== null) {
      if (method === 'GET') await forward(res, tool, query);
      else json(req, res, 'relay', 405, NOT_ALLOWED, { Allow: 'GET' });
    } else if (read) {
      if (method === 'GET' || method === 'HEAD') {
        json(req, res, 'api', 200, await read(checked.user));
      } else json(req, res, 'api', 405, NOT_ALLOWED, { Allow: 'GET, HEAD' });
    } else if (routeOf(rel) !== 'other') {
      json(req, res, routeOf(rel), 404, { error: 'Not found' });
    } else if (front.reads(req, res)) {
      pages(req, res, rel);
    }
  }

  async function ready(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const refuse = (reason: string) => front.text(req, res, 'readyz', 503, `${reason}\n`);
    if (!users.readable()) return refuse('users.yml cannot be read');
    try {
      await repository.check();
    } catch {
      return refuse('the database does not answer'); // The repository has logged why.
    }
    front.text(req, res, 'readyz', 200, 'ok\n');
  }

  async function answer(req: IncomingMessage, res: ServerResponse, target: Target): Promise<void> {
    if (OPEN.includes(target.path)) {
      if (!front.reads(req, res) || front.status(req, res, target.path)) return;
      await ready(req, res);
      return;
    }
    const rel = front.under(req, res, target);
    if (rel !== null) await guarded(req, res, rel, target.search.slice(1));
  }

  return (req, res) => {
    const target = readTarget(req.url ?? '');
    if (target === null) {
      front.badRequest(req, res);
      return;
    }
    // A throw in a request listener ends the process: answer() turns every one into a rejection.
    answer(req, res, target).catch((error: unknown) => {
      const { path } = target;
      const shown = path.startsWith(basePath) ? path.slice(basePath.length - 1) : path;
      log(`${req.method} ${shown} failed: ${oneLine(error)}`);
      // Too late for a 500: a cut connection tells the reader that the answer is not whole.
      if (res.headersSent) res.destroy();
      else json(req, res, routeOf(shown), 500, { error: 'Internal error' });
    });
  };
}
