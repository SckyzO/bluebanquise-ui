import { readFileSync, statSync } from 'node:fs';
import { healthcheck } from './healthcheck';
import {
  chooseTemplate,
  LEGACY_TEMPLATE_PATH,
  renderTemplate,
  TEMPLATE_PATH,
} from './http/configJson';
import { createHandler } from './http/handler';
import { createMetrics } from './http/metrics';
import { loadSite, makeAsset, SiteError } from './http/site';
import { ServeError, startServer } from './serve';
import { readAddress, readSettings, SettingsError } from './settings';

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

async function serve(env: NodeJS.ProcessEnv, io: Io, paths: Paths): Promise<number> {
  const settings = readSettings(env);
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
  const config = makeAsset(Buffer.from(renderTemplate(template, env)), 'application/json');
  const site = loadSite(paths.dist, settings.basePath);
  const handler = createHandler({
    site,
    config,
    basePath: settings.basePath,
    metrics: createMetrics(),
  });
  const running = await startServer(settings, handler);
  io.out(`bbui: serving the demo on ${settings.host}:${running.port} under ${settings.basePath}`);
  await io.waitForStop();
  await running.stop();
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
