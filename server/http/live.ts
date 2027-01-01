import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { auditLine, type AuditFields } from '../auth/audit';
import { checkRequest, isLogOut, type AuthDeps, type Refusal } from '../auth/check';
import { Throttled } from '../auth/failures';
import { TooManyLogins } from '../auth/login';
import type { Level, UsersSource } from '../auth/users';
import type { Database } from '../db/database';
import type { Repository } from '../db/repository';
import { oneLine } from '../oneLine';
import { relayRoute, type Tool } from '../relay/paths';
import { sendRelay, type createRelay } from '../relay/relay';
import type { Inventory } from '../store/inventory';
import type { ServerStore } from '../store/store';
import type { Worker } from '../worker/worker';
import { createApi, type ApiAnswer } from './api';
import { drain, readJson } from './body';
import { createFront, readTarget, type Target } from './front';
import { SECURITY_HEADERS } from './headers';
import type { Metrics, Route } from './metrics';
import { createPages } from './pages';
import type { Asset, Site } from './site';

type Deps = {
  site: Site;
  config: Asset;
  basePath: string;
  metrics: Metrics;
  users: UsersSource;
  verify(hash: string, password: string, user: string, client: string | null): Promise<boolean>;
  /** Whose failed logins a request counts for, or null when it is not known. */
  clientOf(req: IncomingMessage): string | null;
  relay: ReturnType<typeof createRelay>;
  repository: Pick<Repository, 'lastVisit' | 'check' | 'gapsSince' | 'worker'>;
  store: ServerStore;
  inventory: Inventory;
  /** The time of day, ms. */
  now(): number;
  /** What `/api/v1/status` answers, but for the worker. */
  status: { version: string; schema: number; engine: Database['engine'] };
  /** null on a site with no service account. */
  worker: Pick<Worker, 'state' | 'wake'> | null;
  /** An audit line, on stdout, as the packs print theirs. */
  audit(line: string): void;
  log(line: string): void;
};

/** Outside the base path and open to all: what watches the server has no login. */
const OPEN = ['/healthz', '/readyz', '/metrics'];
const RELAY = '/relay/';
/** The longest body, 1 MiB. */
const MAX_BODY = 1_048_576;
const NOT_ALLOWED = { error: 'Method not allowed' };
const UNCHECKED = 'BBUI cannot check logins at the moment. Try again later.';
const BUSY = 'BBUI is checking too many logins at once. Try again in a few seconds.';
/** In seconds. A line that stays full frees a place every 40 ms or so. */
const BUSY_RETRY = '5';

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
export function createLiveHandler(deps: Deps): {
  handler: RequestListener;
  /** Resolves once no request is being handled, its reader gone or not. */
  idle(): Promise<void>;
} {
  const { site, config, basePath, metrics, users, repository, log } = deps;
  const front = createFront({ basePath, metrics });
  const pages = createPages({ site, config, metrics, assets: 'private' });
  const authOf = (client: string | null): AuthDeps => ({
    users: () => users.users(),
    verify: (hash, password, user) => deps.verify(hash, password, user, client),
    log,
  });

  const api = createApi({
    store: deps.store,
    inventory: deps.inventory,
    lastVisit: (user) => repository.lastVisit(user),
    status: deps.status,
    worker: deps.worker,
    gapsSince: (at) => repository.gapsSince(at),
    workerRow: () => repository.worker(),
    now: deps.now,
  });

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

  /** The audit line of a request, with the job it says it belongs to. */
  function audit(req: IncomingMessage, fields: Omit<AuditFields, 'pack' | 'job'>): void {
    const job = req.headers['x-bluebanquise-job']?.toString() ?? '';
    deps.audit(auditLine({ ...fields, pack: 'bbui', job }));
  }

  function refuse(req: IncomingMessage, res: ServerResponse, rel: string, refusal: Refusal): void {
    const { status, headers, body } = refusal;
    if (refusal.audit !== null) audit(req, { ...refusal.audit, hosts: '', result: 'refused' });
    front.text(req, res, routeOf(rel), status, body, headers);
  }

  /** The answer to a login that BBUI did not check: it may well be a good one. */
  function unchecked(
    req: IncomingMessage,
    res: ServerResponse,
    rel: string,
    status: 429 | 503,
    why: string,
    extra?: Record<string, string>
  ): void {
    const route = routeOf(rel);
    if (route === 'other') front.text(req, res, route, status, `${why}\n`, extra);
    else json(req, res, route, status, { error: why }, extra);
  }

  /** Sends an answer of the API. One with no body gives no length: on a 304, it would be the board's. */
  async function reply(
    req: IncomingMessage,
    res: ServerResponse,
    { status, body, headers }: ApiAnswer
  ): Promise<void> {
    const text = body === undefined ? '' : JSON.stringify(body);
    const length = Buffer.byteLength(text);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Cache-Control': 'no-store',
      ...(length > 0 && { 'Content-Type': 'application/json', 'Content-Length': length }),
      ...headers,
    });
    metrics.count('api', status);
    if (status === 413) {
      // The whole answer goes now, and the connection closes once the client has stopped sending.
      res.write(text);
      await drain(req);
      res.end();
    } else res.end(req.method === 'HEAD' ? undefined : text);
  }

  async function forward(
    res: ServerResponse,
    route: { tool: Tool; path: string; reader: Level },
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
    // Whatever the path and the method, as the packs answer it: no login is checked.
    if (isLogOut(authorization, req.headers['x-bluebanquise-logout'])) {
      json(req, res, routeOf(rel), 200, { message: 'Logged out' });
      return;
    }
    // Before the check, which needs its level and whether it only reads.
    const route = api.match(method, rel);
    const { level: apiLevel = null, reads } = route !== null && 'level' in route ? route : {};
    const level = tool?.level ?? apiLevel;
    const request = { method, path: rel, authorization, contentType, reads };
    // Before the check: it reads the same users, and they may change while it runs.
    const readable = users.readable();
    let checked: Awaited<ReturnType<typeof checkRequest>>;
    try {
      checked = await checkRequest(request, level, authOf(deps.clientOf(req)));
    } catch (error) {
      if (error instanceof Throttled) {
        unchecked(req, res, rel, 429, error.message, { 'Retry-After': `${error.seconds}` });
      } else if (error instanceof TooManyLogins) {
        unchecked(req, res, rel, 503, BUSY, { 'Retry-After': BUSY_RETRY });
      } else throw error;
      return;
    }
    if ('refusal' in checked) {
      // users.yml is broken, so a good login may fail: an open page would take a 401 for the last
      // word and stop asking. The same answer to any login, known or not. Without one, the 401 is
      // still what makes a browser ask for it: the users of users.d can log in.
      const { status, final } = checked.refusal;
      if (status === 401 && !final && authorization !== undefined && !readable) {
        unchecked(req, res, rel, 503, UNCHECKED);
        return;
      }
      refuse(req, res, rel, checked.refusal);
      return;
    }

    if (tool !== null) {
      if (method === 'GET') await forward(res, { ...tool, reader: checked.user.role }, query);
      else json(req, res, 'relay', 405, NOT_ALLOWED, { Allow: 'GET' });
    } else if (route !== null && 'allow' in route) {
      json(req, res, 'api', 405, NOT_ALLOWED, { Allow: route.allow });
    } else if (route !== null) {
      const { name: user, role } = checked.user;
      const answer = await route.run({
        // A login passed: there is a header.
        who: { user, role, authorization: authorization ?? '' },
        query,
        ifNoneMatch: req.headers['if-none-match'],
        body: () => readJson(req, MAX_BODY),
      });
      // Even for a reader who left: what is written is written.
      if (answer.audit) audit(req, { ...answer.audit, user });
      await answer.after?.();
      if (!res.closed) await reply(req, res, answer);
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

  // The work of each request, not its connection: a write goes on without its reader.
  const underWay = new Set<Promise<void>>();
  const handler: RequestListener = (req, res) => {
    const target = readTarget(req.url ?? '');
    if (target === null) {
      front.badRequest(req, res);
      return;
    }
    // A throw in a request listener ends the process: answer() turns every one into a rejection.
    const work = answer(req, res, target)
      .catch((error: unknown) => {
        const { path } = target;
        const shown = path.startsWith(basePath) ? path.slice(basePath.length - 1) : path;
        log(`${req.method} ${shown} failed: ${oneLine(error)}`);
        // Too late for a 500: a cut connection tells the reader that the answer is not whole.
        if (res.headersSent) res.destroy();
        else json(req, res, routeOf(shown), 500, { error: 'BBUI had an internal error' });
      })
      .finally(() => underWay.delete(work));
    underWay.add(work);
  };

  return {
    handler,
    async idle() {
      while (underWay.size > 0) await Promise.all(underWay);
    },
  };
}
