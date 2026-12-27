import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

// The users files of the BlueBanquise packs, read the way `webui_auth.load_users` reads them:
// `users.yml`, then the `.yml` files of `users.d`, the first definition of a name winning.

export type Level = 'viewer' | 'operator' | 'admin';
/** The access levels, lowest first. */
export const LEVELS: readonly Level[] = ['viewer', 'operator', 'admin'];

export type StoredUser = { passwordHash: string; role: Level };
export type User = { name: string; role: Level };

/** The name that the Log out button of the packs sends (webui_auth's `LOGOUT_USER`): nobody's. */
export const LOGOUT_USER = 'logout';

/** `login` in `users.yml`: a client that fails `maxFailures` logins within `failureWindow` seconds waits. */
export type LoginLimit = { maxFailures: number; failureWindow: number };
/** The packs' own, for a value that is missing or wrong. */
export const DEFAULT_LIMIT: LoginLimit = { maxFailures: 10, failureWindow: 300 };

/** Where the roles put the users files. */
export const USERS_DIR = '/etc/bluebanquise/webui';

type Mapping = Record<string, unknown>;

function isMapping(value: unknown): value is Mapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLevel(value: unknown): value is Level {
  return LEVELS.includes(value as Level);
}

/** The files to read, in order: `users.yml`, then `users.d/*.yml` sorted, hidden files left out. */
function usersPaths(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(join(dir, 'users.d'));
  } catch {
    names = []; // no users.d, or not a directory: the packs add no file either
  }
  const extra = names
    .filter((name) => name.endsWith('.yml') && !name.startsWith('.'))
    .sort()
    .map((name) => join(dir, 'users.d', name));
  return [join(dir, 'users.yml'), ...extra];
}

/**
 * `[path, mtimeNs, ctimeNs, size]` of a file, or its path and why there is nothing to stamp.
 * ctime is what a `chmod` or a `chown` moves.
 */
function stamp(path: string): string {
  try {
    const st = statSync(path, { bigint: true, throwIfNoEntry: false });
    return st ? `${path}\0${st.mtimeNs}\0${st.ctimeNs}\0${st.size}` : `${path}\0missing`;
  } catch (error) {
    // A directory that cannot be entered: the read that follows logs it.
    return `${path}\0${(error as NodeJS.ErrnoException).code}`;
  }
}

export type UsersSource = {
  users(): ReadonlyMap<string, StoredUser>;
  /** The limit of failed logins, from `users.yml` alone: every pack shares it. */
  limit(): LoginLimit;
  /** Whether `users.yml` was read and parsed the last time the files changed. */
  readable(): boolean;
  /** Why it was not, on one line, or null. */
  fault(): string | null;
  /** Goes up by one each time the files are read again. */
  version(): number;
};

/**
 * The users files of a directory. Each call looks at the files' mtime, ctime and size and reads them
 * again only when one changed, so a broken file is logged once and not on every request.
 */
export function createUsersSource(dir: string, log: (line: string) => void): UsersSource {
  let signature: string | null = null;
  let users: ReadonlyMap<string, StoredUser> = new Map();
  let limit = DEFAULT_LIMIT;
  let fault: string | null = null;
  let version = 0;

  /** The parsed file, or why there is none: that is logged. */
  function readFile(path: string): { data: unknown } | { why: string } {
    const refuse = (why: string) => {
      log(`Can not read WebUI users file ${path}: ${why}`);
      return { why };
    };
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      return refuse((error as NodeJS.ErrnoException).code ?? String(error));
    }
    try {
      // PyYAML reads YAML 1.1 and keeps the last of two equal keys.
      return { data: parse(text, { version: '1.1', uniqueKeys: false }) };
    } catch (error) {
      return refuse((error instanceof Error ? error.message : String(error)).split('\n')[0]);
    }
  }

  /** `login` of `users.yml`, as `webui_auth.file_login_settings` reads it. */
  function readLimit(path: string, login: unknown): LoginLimit {
    if (login === undefined || login === null) return DEFAULT_LIMIT;
    if (!isMapping(login)) {
      log(`WebUI users file ${path}: "login" must be a mapping, defaults used`);
      return DEFAULT_LIMIT;
    }
    const positive = (key: string, fallback: number): number => {
      const value = login[key];
      if (value === undefined) return fallback;
      if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
      log(`WebUI users file ${path}: login ${key} must be a positive integer, ${fallback} used`);
      return fallback;
    };
    return {
      maxFailures: positive('max_failures', DEFAULT_LIMIT.maxFailures),
      failureWindow: positive('failure_window', DEFAULT_LIMIT.failureWindow),
    };
  }

  function load(paths: string[]): ReadonlyMap<string, StoredUser> {
    const found = new Map<string, StoredUser>();
    for (const [index, path] of paths.entries()) {
      const read = readFile(path);
      // The first path is users.yml.
      if (index === 0) {
        fault = 'why' in read ? read.why : null;
        const login = 'data' in read && isMapping(read.data) ? read.data.login : undefined;
        limit = readLimit(path, login);
      }
      if ('why' in read) continue;
      const section = isMapping(read.data) ? read.data.users : undefined;
      if (section === undefined || section === null) continue;
      if (!isMapping(section)) {
        log(`WebUI users file ${path}: "users" must be a mapping of user names`);
        continue;
      }
      for (const [name, entry] of Object.entries(section)) {
        if (found.has(name)) {
          log(`WebUI users file ${path}: user ${name} already defined, ignored`);
          continue;
        }
        if (name === LOGOUT_USER) {
          log(`WebUI users file ${path}: user name ${name} is reserved, ignored`);
          continue;
        }
        const hash = isMapping(entry) ? entry.password_hash : undefined;
        const role = isMapping(entry) ? entry.role : undefined;
        if (hash === undefined || hash === null || String(hash) === '' || !isLevel(role)) {
          log(
            `WebUI users file ${path}: user ${name} needs a password_hash and a role (viewer, operator, admin), ignored`
          );
          continue;
        }
        found.set(name, { passwordHash: String(hash), role });
      }
    }
    return found;
  }

  function refresh(): void {
    const paths = usersPaths(dir);
    const next = paths.map(stamp).join('\n');
    if (next !== signature) {
      signature = next;
      users = load(paths);
      version += 1;
    }
  }

  return {
    users() {
      refresh();
      return users;
    },
    limit() {
      refresh();
      return limit;
    },
    readable() {
      refresh();
      return fault === null;
    },
    fault() {
      refresh();
      return fault;
    },
    version() {
      refresh();
      return version;
    },
  };
}

/** The users alone, for a caller that has no use for the rest of the source. */
export function createUsersReader(
  dir: string,
  log: (line: string) => void
): () => ReadonlyMap<string, StoredUser> {
  return createUsersSource(dir, log).users;
}
