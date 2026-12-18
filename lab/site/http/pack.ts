import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { inspect } from 'node:util';
import { checkRequest, WRITE_METHODS, type AuthDeps } from '../../../server/auth/check';
import { verifyPassword } from '../../../server/auth/hash';
import type { StoredUser } from '../../../server/auth/users';
import { audit } from '../../../src/sim/jobs';
import type { World } from '../../../src/sim/world';
import { matchRoute, type Reply, type Route } from './router';

// A pack's API on the simulated site, as waitress and the pack's Flask app answer it: a path
// outside `/webui/<pack>/` is refused before any login, then come the login check of webui_auth
// (401, 415), the route (404, 405), the level (403), and the route's own answer. Nothing a request
// does may end the process: whatever throws is a 500 and one log line, and the site keeps serving.

export type PackDeps = {
  pack: 'supervision' | 'operation' | 'slurm';
  routes: readonly Route[];
  /** The world, read once by each request as it starts: a reset may renew it between two. */
  world(): World;
  users(): ReadonlyMap<string, StoredUser>;
  log(line: string): void;
  /** Called once a write or an audited refusal may have changed the world. */
  afterWrite(): void;
};

/** The longest body a write may send: the packs' writes are a few hundred bytes. */
const MAX_BODY = 64 * 1024;
const JSON_TYPE = { 'Content-Type': 'application/json' };
const TEXT_TYPE = { 'Content-Type': 'text/plain; charset=utf-8' };
// Python's json.loads takes UTF-8 bytes, a BOM first or not, and nothing that does not decode.
const utf8 = new TextDecoder('utf-8', { fatal: true });

function send(
  res: ServerResponse,
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string
): void {
  res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendJson(
  res: ServerResponse,
  { status, body }: Reply,
  headers: Readonly<Record<string, string>> = {}
): void {
  send(res, status, { ...JSON_TYPE, ...headers }, JSON.stringify(body));
}

/**
 * The body of a write, or null when it is longer than MAX_BODY. A longer body is still read to its
 * end, unkept: an answer sent before would leave it unread, and the connection would be reset.
 */
async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  return size <= MAX_BODY ? Buffer.concat(chunks) : null;
}

/** The JSON of a body, or undefined when it does not parse, as Flask's get_json(silent=True). */
function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(utf8.decode(body));
  } catch (error) {
    // Not UTF-8 (TypeError), or not JSON (SyntaxError).
    if (error instanceof TypeError || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** What was thrown, on one line. */
export function oneLine(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : inspect(error);
  return text.replace(/\s*[\r\n]\s*/g, ' ');
}

/**
 * Turns a rejection of `work`, an answer in the making, into a 500 (unless one was sent) and one
 * log line, so that nothing a request does ends the process.
 */
export function guard(
  work: Promise<void>,
  res: ServerResponse,
  what: string,
  log: (line: string) => void
): void {
  void work.catch((error: unknown) => {
    if (!res.headersSent) sendJson(res, { status: 500, body: { error: 'Internal error' } });
    log(`${what} failed: ${oneLine(error)}`);
  });
}

export function createPackHandler(deps: PackDeps): RequestListener {
  const prefix = `/webui/${deps.pack}`;
  const auth: AuthDeps = {
    users: () => deps.users(),
    verify: (hash, password) => verifyPassword(hash, password, deps.log),
    log: (line) => deps.log(line),
  };

  /**
   * `path` is the path under the prefix, its `/` kept and nothing decoded, as waitress gives
   * PATH_INFO; null outside the prefix.
   */
  async function answer(
    req: IncomingMessage,
    res: ServerResponse,
    world: World,
    method: string,
    path: string | null,
    query: string
  ): Promise<void> {
    if (path === null) {
      send(res, 404, TEXT_TYPE, 'Not found\n');
      return;
    }
    const match = matchRoute(deps.routes, method, path.slice(1));
    // With no route for the method, the check still runs, with no level: 401 and 415 come first.
    const level = match !== null && 'route' in match ? match.route.level : null;
    const request = {
      method,
      path,
      authorization: req.headers.authorization,
      contentType: req.headers['content-type'],
    };
    const checked = await checkRequest(request, level, auth);
    if ('refusal' in checked) {
      const { refusal } = checked;
      if (refusal.audit !== null) {
        audit(world, {
          user: refusal.audit.user,
          pack: deps.pack,
          action: refusal.audit.action,
          hosts: [],
          result: 'refused',
          job: req.headers['x-bluebanquise-job']?.toString() ?? '',
          message: refusal.audit.message,
        });
        deps.afterWrite();
      }
      send(res, refusal.status, refusal.headers, refusal.body);
      return;
    }
    if (match === null) {
      sendJson(res, { status: 404, body: { error: 'Not found' } });
      return;
    }
    if ('allow' in match) {
      const reply = { status: 405, body: { error: 'Method not allowed' } };
      sendJson(res, reply, { Allow: match.allow.join(', ') });
      return;
    }

    const write = WRITE_METHODS.includes(method);
    let body: unknown;
    if (write) {
      const raw = await readBody(req);
      if (raw === null) {
        sendJson(res, { status: 413, body: { error: 'The body is over 64 KiB' } });
        return;
      }
      body = parseJson(raw);
    }
    let reply: Reply;
    try {
      reply = match.route.run({
        world,
        user: checked.user,
        params: match.params,
        query: new URLSearchParams(query),
        body,
      });
    } finally {
      // A write that threw may have changed the world before it did.
      if (write) deps.afterWrite();
    }
    sendJson(res, reply);
  }

  return (req, res) => {
    const method = req.method ?? '';
    const target = req.url ?? '';
    const cut = target.indexOf('?');
    const full = cut < 0 ? target : target.slice(0, cut);
    const path = full.startsWith(`${prefix}/`) ? full.slice(prefix.length) : null;
    const query = cut < 0 ? '' : target.slice(cut + 1);
    const world = deps.world();
    // A throw in a request listener ends the process: answer() turns every one into a rejection.
    guard(answer(req, res, world, method, path, query), res, `${method} ${path ?? full}`, deps.log);
  };
}
