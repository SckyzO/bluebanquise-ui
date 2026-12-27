import { LEVELS, LOGOUT_USER, type Level, type StoredUser, type User } from './users';
import { UNKNOWN_USER_HASH } from './hash';

// The login check of the BlueBanquise packs, as `webui_auth.check_request` runs it. It does no
// I/O beyond its deps and returns the whole answer of a refusal, so the HTTP handler only sends it.

const REALM = 'BlueBanquise';
export const WRITE_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];

export type AuthRequest = {
  method: string;
  path: string;
  authorization: string | undefined;
  contentType: string | undefined;
  /** A POST that only reads, a search: its refusal is no refused write, and has nothing to audit. */
  reads?: boolean;
};

export type Refusal = {
  status: 401 | 403 | 415;
  headers: Record<string, string>;
  body: string;
  /** What to audit for a refused write, or null: the handler adds the pack, the job and the result. */
  audit: { user: string; action: string; message: string } | null;
  /** The 401 of the user `logout`: no login was checked, so it holds with `users.yml` unreadable. */
  final?: true;
};

export type AuthDeps = {
  users(): ReadonlyMap<string, StoredUser>;
  verify(hash: string, password: string, user: string): Promise<boolean>;
  log(line: string): void;
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const NOT_JSON =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Whether a request is the Log out button's, by its login and its `X-BlueBanquise-Logout` header.
 * Answer it 200: a browser then keeps that login in place of the real one. The header alone is not
 * enough: Chromium sends it first without the login, and sends that one only after a 401.
 */
export function isLogOut(authorization: string | undefined, header: unknown): boolean {
  return header === '1' && credentials(authorization)?.name === LOGOUT_USER;
}

function unauthorized(): { refusal: Refusal } {
  return {
    refusal: {
      status: 401,
      headers: {
        'WWW-Authenticate': `Basic realm="${REALM}"`,
        'Content-Type': 'text/html; charset=utf-8',
      },
      body: 'Authentication required\n',
      audit: null,
    },
  };
}

/** The user and password of a Basic header, or null. Buffer skips what is not base64, so check first. */
function credentials(header: string | undefined): { name: string; password: string } | null {
  const match = /^basic +(\S+)$/i.exec(header ?? '');
  if (!match || !BASE64.test(match[1])) return null;
  let text: string;
  try {
    text = utf8.decode(Buffer.from(match[1], 'base64'));
  } catch {
    return null; // not UTF-8
  }
  const colon = text.indexOf(':');
  return colon < 0
    ? { name: text, password: '' }
    : { name: text.slice(0, colon), password: text.slice(colon + 1) };
}

export function isJson(contentType: string | undefined): boolean {
  const media = (contentType ?? '').split(';')[0].trim().toLowerCase();
  return media === 'application/json' || /^application\/[^/]+\+json$/.test(media);
}

/** Checks the login, the JSON rule of the writes and the level of the route (null: no route matched). */
export async function checkRequest(
  req: AuthRequest,
  level: Level | null,
  deps: AuthDeps
): Promise<{ user: User } | { refusal: Refusal }> {
  const given = credentials(req.authorization);
  if (!given) return unauthorized();
  // What the browser keeps after a Log out: the login is asked again, and nothing has failed.
  if (given.name === LOGOUT_USER) return { refusal: { ...unauthorized().refusal, final: true } };
  const stored = deps.users().get(given.name);
  // An unknown user costs the same check as a known one, so the answer takes as long.
  const passed = await deps.verify(
    stored?.passwordHash ?? UNKNOWN_USER_HASH,
    given.password,
    given.name
  );
  if (!stored || !passed) {
    if (stored) deps.log(`Authentication failed for user '${given.name}'`);
    return unauthorized();
  }
  const user: User = { name: given.name, role: stored.role };
  const write = WRITE_METHODS.includes(req.method);
  const action = `${req.method} ${req.path}`;
  const audit = (message: string) =>
    write && !req.reads ? { user: user.name, action, message } : null;

  if (write && !isJson(req.contentType)) {
    return {
      refusal: {
        status: 415,
        headers: JSON_HEADERS,
        body: JSON.stringify({ error: NOT_JSON }),
        audit: audit(NOT_JSON),
      },
    };
  }
  if (level === null || LEVELS.indexOf(user.role) >= LEVELS.indexOf(level)) return { user };

  const error = `${level} level needed, ${user.name} is ${user.role}`;
  deps.log(`${action} refused to ${user.name}: ${level} level needed, user is ${user.role}`);
  return {
    refusal: {
      status: 403,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error }),
      audit: audit(error),
    },
  };
}
