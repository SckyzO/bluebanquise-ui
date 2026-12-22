import { USERS_DIR } from './auth/users';

export type Address = { host: string; port: number; basePath: string };
export type SlurmrestdSettings = { url: string; version: string; user: string; tokenFile: string };
export type ToolSettings = {
  alertmanager: string;
  prometheus: string;
  loki: string | null;
  slurmrestd: SlurmrestdSettings | null;
};
export type LiveSettings = Address & { mode: 'live'; usersDir: string; tools: ToolSettings };
export type Settings = (Address & { mode: 'demo' }) | LiveSettings;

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

/** The base URL of a tool, without its last slash. */
function readUrl(name: string, value: string): string {
  let url: URL | null;
  try {
    url = new URL(value);
  } catch {
    url = null; // refused below
  }
  const login = url !== null && (url.username !== '' || url.password !== '');
  const valid =
    url !== null && ['http:', 'https:'].includes(url.protocol) && url.search + url.hash === '';
  // A refused value with an "@" may hold a password the parser did not see as one: never quote it.
  if (login || (!valid && value.includes('@'))) {
    throw new SettingsError(`${name} must not carry a login`);
  }
  if (url === null || !valid) {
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

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const mode = env.BBUI_MODE || 'demo';
  if (mode !== 'demo' && mode !== 'live') {
    throw new SettingsError(`BBUI_MODE must be demo or live, got "${mode}"`);
  }
  const address = readAddress(env);
  if (mode === 'demo') return { ...address, mode };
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
  };
}
