import { readFileSync, statSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { join } from 'node:path';
import { verifyPassword } from './auth/hash';
import { createLoginCache } from './auth/login';
import { createUsersSource, type UsersSource } from './auth/users';
import { healthcheck } from './healthcheck';
import {
  chooseTemplate,
  configEnv,
  LEGACY_TEMPLATE_PATH,
  renderTemplate,
  TEMPLATE_PATH,
} from './http/configJson';
import { createHandler } from './http/handler';
import { createLiveHandler } from './http/live';
import { createMetrics } from './http/metrics';
import { loadSite, makeAsset, SiteError, type Asset } from './http/site';
import { createRelay, RELAY_TIMEOUT_MS } from './relay/relay';
import { createSlurmJobs, TOKEN_TIMEOUT_MS } from './relay/slurmrestd';
import { ServeError, startServer } from './serve';
import { readAddress, readSettings, SettingsError, type LiveSettings } from './settings';

export type Paths = {
  dist: string;
  builtInTemplate: string;
  mountedTemplate: string;
  legacyTemplate: string;
};

export type Io = {
  out(line: string): void;
  err(line: string): void;
  waitForStop(): Promise<void>;
};

// existsSync reads EACCES as absent, which would skip a template the server cannot reach. Only
// ENOENT and ENOTDIR mean absent: the read that follows then names any other error.
function isPresent(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}

/**
 * The users files of a live site. Without `users.yml` nobody could log in: the server does not
 * start, and says why in one line. The source's own lines wait until then.
 */
function openUsers(dir: string, log: (line: string) => void): UsersSource {
  const held: string[] = [];
  let write = (line: string): void => void held.push(line);
  const users = createUsersSource(dir, (line) => write(line));
  const fault = users.fault();
  if (fault !== null) throw new SettingsError(`cannot read ${join(dir, 'users.yml')}: ${fault}`);
  for (const line of held) log(line);
  write = log;
  return users;
}

function demoHandler(dist: string, basePath: string, config: Asset): RequestListener {
  // The simulator plays every tool.
  const site = loadSite(dist, { basePath, mode: 'demo', tools: ['loki', 'slurmrestd'] });
  return createHandler({ site, config, basePath, metrics: createMetrics() });
}

function liveHandler(
  dist: string,
  { basePath, tools }: LiveSettings,
  config: Asset,
  users: UsersSource,
  stop: AbortSignal,
  io: Io
): RequestListener {
  const log = (line: string) => io.err(line);
  // A clock set back must not make a login, or Slurm's jobs, live longer.
  const now = () => performance.now();
  const optional = (['loki', 'slurmrestd'] as const).filter((tool) => tools[tool] !== null);
  const { verify } = createLoginCache({
    verify: (hash, password) => verifyPassword(hash, password, log),
    now,
    version: () => users.version(),
  });
  const asking = { fetch, timeoutMs: RELAY_TIMEOUT_MS, log };
  const slurmJobs =
    tools.slurmrestd &&
    createSlurmJobs({
      ...asking,
      settings: tools.slurmrestd,
      now,
      tokenTimeoutMs: TOKEN_TIMEOUT_MS,
      stop,
    });
  return createLiveHandler({
    site: loadSite(dist, { basePath, mode: 'live', tools: optional }),
    config,
    basePath,
    metrics: createMetrics(),
    users,
    verify,
    relay: createRelay({ ...asking, tools, slurmJobs }),
    audit: (line) => io.out(line),
    log,
  });
}

async function serve(env: NodeJS.ProcessEnv, io: Io, paths: Paths): Promise<number> {
  const settings = readSettings(env);
  const live =
    settings.mode === 'live'
      ? { settings, users: openUsers(settings.usersDir, (line) => io.err(line)) }
      : null;
  const chosen = chooseTemplate(
    {
      mounted: paths.mountedTemplate,
      legacy: paths.legacyTemplate,
      builtIn: paths.builtInTemplate,
    },
    isPresent
  );
  if (chosen.legacy) {
    io.err(
      `bbui: reading ${LEGACY_TEMPLATE_PATH}, the template path of the nginx image; mount the template at ${TEMPLATE_PATH}, as the old path stops being read two releases from now`
    );
  }
  let template: string;
  try {
    template = readFileSync(chosen.path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown error';
    io.err(`bbui: cannot read ${chosen.path}: ${code}`);
    return 1;
  }
  const rendered = renderTemplate(template, configEnv(settings.mode, env));
  const config = makeAsset(Buffer.from(rendered), 'application/json');
  const stop = new AbortController();
  const handler = live
    ? liveHandler(paths.dist, live.settings, config, live.users, stop.signal, io)
    : demoHandler(paths.dist, settings.basePath, config);
  const running = await startServer(settings, handler);
  const where = `on ${settings.host}:${running.port} under ${settings.basePath}`;
  // With no valid user in it, users.yml is still readable: the number tells why nobody can log in.
  if (live) io.out(`bbui: serving live ${where}, ${live.users.users().size} WebUI user(s)`);
  else io.out(`bbui: serving the demo ${where}`);
  await io.waitForStop();
  await running.stop();
  // Last: a reader who still waited had the time of the server's own stop to get an answer.
  stop.abort();
  return 0;
}

export async function main(
  argv: string[],
  env: NodeJS.ProcessEnv,
  io: Io,
  paths: Paths
): Promise<number> {
  const command = argv[0] ?? 'serve';
  try {
    if (command === 'serve') return await serve(env, io, paths);
    if (command === 'healthcheck') return (await healthcheck(readAddress(env))) ? 0 : 1;
  } catch (error) {
    if (
      error instanceof SettingsError ||
      error instanceof SiteError ||
      error instanceof ServeError
    ) {
      io.err(`bbui: ${error.message}`);
      return 1;
    }
    throw error;
  }
  io.err(`bbui: unknown command "${command}": the commands are serve and healthcheck`);
  return 2;
}
