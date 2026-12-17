export type Settings = { host: string; port: number; basePath: string };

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

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  return {
    ...readListen(env.BBUI_LISTEN ?? '0.0.0.0:8080'),
    basePath: readBasePath(env.BBUI_BASE_PATH ?? '/'),
  };
}
