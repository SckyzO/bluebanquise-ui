import { readFileSync } from 'node:fs';
import { createRanges, isRange, LOOPBACK } from './addresses';
import { USERS_DIR } from './auth/users';

export type Address = { host: string; port: number; basePath: string };
export type SlurmrestdSettings = { url: string; version: string; user: string; tokenFile: string };
export type ToolSettings = {
  alertmanager: string;
  prometheus: string;
  loki: string | null;
  slurmrestd: SlurmrestdSettings | null;
};
export type DatabaseSettings =
  { engine: 'sqlite'; path: string } | { engine: 'postgresql'; url: string };
export type LiveSettings = Address & {
  mode: 'live';
  usersDir: string;
  tools: ToolSettings;
  /** Where the packs' web UI is, for the federator's host list. */
  packsUrl: string;
  database: DatabaseSettings;
  /** The addresses whose X-Forwarded-For names the client, or null when BBUI cannot tell. */
  trustedProxies: readonly string[] | null;
  /** The worker's account in the packs, or null: the worker does not run. */
  service: { passwordFile: string } | null;
};
export type DemoSettings = Address & {
  mode: 'demo';
  /** Whether it opens on its login page. */
  login: boolean;
};
export type Settings = DemoSettings | LiveSettings;

export class SettingsError extends Error {}

function readListen(value: string): { host: string; port: number } {
  const refuse = () => new SettingsError(`BBUI_LISTEN must be <host>:<port>, got "${value}"`);
  const colon = value.lastIndexOf(':');
  if (colon < 1) throw refuse();
  let host = value.slice(0, colon);
  // An IPv6 address is bracketed so that its own colons are not taken for the port's.
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  const digits = value.slice(colon + 1);
  const port = Number(digits);
  if (host === '' || !/^\d+$/.test(digits) || port < 1 || port > 65535) throw refuse();
  return { host, port };
}

function readBasePath(value: string): string {
  const withSlash = value.endsWith('/') ? value : `${value}/`;
  // Only plain segments: the base path is spliced into the HTML and compared to request paths.
  const valid =
    /^\/(?:[A-Za-z0-9._~-]+\/)*$/.test(withSlash) &&
    !withSlash.split('/').some((segment) => segment === '.' || segment === '..');
  if (!valid) {
    throw new SettingsError(`BBUI_BASE_PATH must be a path such as /webui/bbui/, got "${value}"`);
  }
  return withSlash;
}

export function readAddress(env: NodeJS.ProcessEnv): Address {
  return {
    ...readListen(env.BBUI_LISTEN ?? '0.0.0.0:8080'),
    basePath: readBasePath(env.BBUI_BASE_PATH ?? '/'),
  };
}

/**
 * Who may name the client of a request. Only the machine itself reaches a loopback address: its proxy
 * does. On another one, a peer may be the proxy as well as a client, and BBUI does not guess.
 */
function readTrustedProxies(env: NodeJS.ProcessEnv, host: string): readonly string[] | null {
  const loopback = host === 'localhost' || createRanges(LOOPBACK)(host);
  const value = env.BBUI_TRUSTED_PROXY;
  if (!value) return loopback ? LOOPBACK : null;
  const ranges = value.split(',').map((range) => range.trim());
  if (!ranges.every(isRange)) {
    throw new SettingsError(
      `BBUI_TRUSTED_PROXY must be IP addresses or ranges such as 172.17.0.1 or 10.0.0.0/8, separated by commas, got "${value}"`
    );
  }
  const isTrusted = createRanges(ranges);
  // Where the machine's own connections come from: 127.0.0.1 for any address of 127.0.0.0/8.
  const own =
    host === 'localhost' ? ['127.0.0.1', '::1'] : host === '::1' ? ['::1'] : ['127.0.0.1'];
  if (loopback && !own.some(isTrusted)) {
    throw new SettingsError(
      `BBUI_TRUSTED_PROXY must have ${own.join(' or ')} when BBUI listens on ${host}, got "${value}"`
    );
  }
  return ranges;
}

/** The base URL of a tool, without its last slash. */
function readUrl(name: string, value: string): string {
  // Any "@", not only where the parser finds a login: it takes `http://user:12/secret@loki:3100`
  // for the host "user". The value may hold a password: never quote it here.
  if (value.includes('@')) throw new SettingsError(`${name} must not carry a login`);
  let url: URL | null;
  try {
    url = new URL(value);
  } catch {
    url = null; // refused below
  }
  if (url === null || !['http:', 'https:'].includes(url.protocol) || url.search + url.hash !== '') {
    throw new SettingsError(`${name} must be an http or https URL, got "${value}"`);
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

function readSlurmrestd(env: NodeJS.ProcessEnv): SlurmrestdSettings | null {
  const api = env.BBUI_SLURMRESTD_API;
  if (!api) return null;
  const url = readUrl('BBUI_SLURMRESTD_API', api);
  const user = env.BBUI_SLURMRESTD_USER;
  if (!user) throw new SettingsError('BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_USER');
  const tokenFile = env.BBUI_SLURMRESTD_TOKEN_FILE;
  if (!tokenFile) {
    throw new SettingsError('BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_TOKEN_FILE');
  }
  const version = env.BBUI_SLURMRESTD_VERSION || 'v0.0.46';
  // The version is spliced into the path of the request.
  if (!/^v\d+\.\d+\.\d+$/.test(version)) {
    throw new SettingsError(`BBUI_SLURMRESTD_VERSION must look like v0.0.46, got "${version}"`);
  }
  return { url, version, user, tokenFile };
}

function parseDatabase(value: string): DatabaseSettings | null {
  // An absolute path to a file: `sqlite://…` would read as a host, and a last slash as a directory.
  // No white space at the end: the line break of an env file would become part of the name.
  const path = /^sqlite:(\/(?!\/).*[^/\s])$/.exec(value)?.[1];
  if (path !== undefined) return { engine: 'sqlite', path };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const whole = url.username !== '' && url.hostname !== '' && url.pathname.length > 1;
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !whole) return null;
  return { engine: 'postgresql', url: value };
}

/** `a@b/c` as a password: the parser takes `b` for the host, and a message would show it. */
function hasLateAt(url: string): boolean {
  const { pathname, search, hash } = new URL(url);
  return (pathname + search + hash).includes('@');
}

/** The database of live mode. Its URL may hold a password: no message quotes it. */
export function readDatabase(env: NodeJS.ProcessEnv): DatabaseSettings {
  const file = env.BBUI_DATABASE_URL_FILE;
  let value = env.BBUI_DATABASE_URL;
  if (file) {
    if (value) {
      throw new SettingsError('set BBUI_DATABASE_URL or BBUI_DATABASE_URL_FILE, not both');
    }
    try {
      value = readFileSync(file, 'utf8').trim();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'unknown error';
      throw new SettingsError(`cannot read BBUI_DATABASE_URL_FILE (${file}): ${code}`);
    }
  } else {
    value ||= 'sqlite:/var/lib/bluebanquise-ui/bbui.db';
  }
  const database = parseDatabase(value);
  const name = file ? 'BBUI_DATABASE_URL_FILE' : 'BBUI_DATABASE_URL';
  if (database === null) {
    throw new SettingsError(
      `${name} must ${file ? 'hold' : 'be'} sqlite:/<path> or postgresql://<user>@<host>/<database>`
    );
  }
  if (database.engine === 'postgresql' && hasLateAt(database.url)) {
    throw new SettingsError(
      `${name} has an "@" after the host: write it as %40, and "/", "?" and "#" as %2F, %3F and %23 in a password`
    );
  }
  return database;
}

function readDemoLogin(env: NodeJS.ProcessEnv, mode: Settings['mode']): boolean {
  const value = env.BBUI_DEMO_LOGIN || 'no';
  if (value !== 'yes' && value !== 'no') {
    throw new SettingsError(`BBUI_DEMO_LOGIN must be yes or no, got "${value}"`);
  }
  if (value === 'yes' && mode === 'live') {
    throw new SettingsError(
      'BBUI_DEMO_LOGIN is for the demo: a live site logs in with the accounts of the packs'
    );
  }
  return value === 'yes';
}

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const mode = env.BBUI_MODE || 'demo';
  if (mode !== 'demo' && mode !== 'live') {
    throw new SettingsError(`BBUI_MODE must be demo or live, got "${mode}"`);
  }
  const address = readAddress(env);
  const login = readDemoLogin(env, mode);
  if (mode === 'demo') return { ...address, mode, login };
  return {
    ...address,
    mode,
    usersDir: env.BBUI_USERS_DIR || USERS_DIR,
    tools: {
      alertmanager: readUrl(
        'BBUI_ALERTMANAGER_API',
        env.BBUI_ALERTMANAGER_API || 'http://127.0.0.1:9093'
      ),
      prometheus: readUrl(
        'BBUI_PROMETHEUS_API',
        env.BBUI_PROMETHEUS_API || 'http://127.0.0.1:9090'
      ),
      loki: env.BBUI_LOKI_API ? readUrl('BBUI_LOKI_API', env.BBUI_LOKI_API) : null,
      slurmrestd: readSlurmrestd(env),
    },
    packsUrl: readUrl('BBUI_PACKS_URL', env.BBUI_PACKS_URL || 'http://127.0.0.1/webui'),
    database: readDatabase(env),
    trustedProxies: readTrustedProxies(env, address.host),
    service: env.BBUI_SERVICE_PASSWORD_FILE
      ? { passwordFile: env.BBUI_SERVICE_PASSWORD_FILE }
      : null,
  };
}
