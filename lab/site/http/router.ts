import type { Level, User } from '../../../server/auth/users';
import type { World } from '../../../src/sim/world';

// The routes of a pack's API, matched segment by segment as Flask matches its rules: a parameter
// takes one whole segment. The first route that matches the path and the method wins.

/** What a route works with. */
export type Ctx = {
  world: World;
  /** The user the login check let in. */
  user: User;
  /** The parameters of the path, percent-decoded. */
  params: Readonly<Record<string, string>>;
  query: URLSearchParams;
  /** The JSON body of a write; undefined when it does not parse, and for a read. */
  body: unknown;
};

/** The answer of a route, sent as JSON. */
export type Reply = { status: number; body: unknown };

export type Route = {
  method: 'GET' | 'POST' | 'DELETE';
  /** Relative to the pack's prefix, `:name` for a parameter: `api/hosts/:host/probe`. */
  path: string;
  /** The lowest level that may call it. */
  level: Level;
  run(ctx: Ctx): Reply;
};

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    if (error instanceof URIError) return null; // a malformed escape
    throw error;
  }
}

/** The parameters of `pattern` in these segments, or null when it does not match them. */
function paramsOf(pattern: string, segments: readonly string[]): Record<string, string> | null {
  const parts = pattern.split('/');
  if (parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of parts.entries()) {
    if (!part.startsWith(':')) {
      if (part !== segments[i]) return null;
      continue;
    }
    const value = segments[i] === '' ? null : decode(segments[i]);
    if (value === null) return null;
    params[part.slice(1)] = value;
  }
  return params;
}

/**
 * The route for `method` on `path` (relative to the pack's prefix, as it came: only parameters
 * are decoded) with its parameters; the methods of the routes on that path when none is for
 * `method`, for a 405; null when no route has that path.
 */
export function matchRoute(
  routes: readonly Route[],
  method: string,
  path: string
): { route: Route; params: Record<string, string> } | { allow: string[] } | null {
  const segments = path.split('/');
  const allow: string[] = [];
  for (const route of routes) {
    const params = paramsOf(route.path, segments);
    if (params === null) continue;
    if (route.method === method) return { route, params };
    if (!allow.includes(route.method)) allow.push(route.method);
  }
  return allow.length > 0 ? { allow } : null;
}
