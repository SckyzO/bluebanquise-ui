import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createFailures } from './auth/failures';
import { hashPassword, verifyPassword } from './auth/hash';
import { createLoginCache } from './auth/login';
import { createUsersSource, type UsersSource } from './auth/users';
import { DbError, openDatabase, Outage, type Database } from './db/database';
import { createRepository, type Repository } from './db/repository';
import { backupSqlite } from './db/sqlite';
import { healthcheck } from './healthcheck';
import { createClientOf } from './http/client';
import {
  chooseTemplate,
  configEnv,
  LEGACY_TEMPLATE_PATH,
  renderTemplate,
  TEMPLATE_PATH,
} from './http/configJson';
import { createHandler } from './http/handler';
import { createLiveHandler } from './http/live';
import { createMetrics, type Metrics } from './http/metrics';
import { loadSite, makeAsset, SiteError, type Asset, type Site } from './http/site';
import { createStartingHandler } from './http/starting';
import { oneLine } from './oneLine';
import { createRelay, RELAY_TIMEOUT_MS } from './relay/relay';
import { createSlurmJobs, TOKEN_TIMEOUT_MS } from './relay/slurmrestd';
import { ServeError, startServer, type Running } from './serve';
import {
  readAddress,
  readDatabase,
  readSettings,
  SettingsError,
  type Address,
  type DemoSettings,
  type LiveSettings,
} from './settings';
import { createInventory, createSlurmNodes } from './store/inventory';
import { createServerStore } from './store/store';
import { APP_VERSION } from './version';
import { createSiteWorker } from './worker/site';
import type { Worker } from './worker/worker';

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
  input: {
    /** Whether a person types the input. */
    terminal: boolean;
    /** Shows nothing of what is typed, and gives null when the person gives up. */
    ask(prompt: string): Promise<string | null>;
    all(): Promise<string>;
  };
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

/**
 * The repository, which shows in the metrics each revision that is read: at the start, by the board,
 * then after each write that moves it. A write does not wait for that read, which may fail without it.
 */
export function showRevision(
  repository: Repository,
  metrics: Metrics,
  stop: AbortSignal,
  log: (line: string) => void
): Repository {
  let started = 0;
  let shown = 0;
  const revision = async () => {
    const read = ++started;
    const value = await repository.revision();
    // PostgreSQL answers on several connections: an older read may come back last. The value itself
    // does not tell, as a database that is restored goes back.
    if (read > shown) {
      shown = read;
      metrics.setRevision(value);
    }
    return value;
  };
  const show = () => {
    // During the stop, the database may close first.
    if (stop.aborted) return;
    revision().catch((error: unknown) => {
      // The repository has logged an outage.
      if (!(error instanceof Outage)) log(`cannot read the store's revision: ${oneLine(error)}`);
    });
  };
  show();
  return {
    ...repository,
    revision,
    async write(work) {
      let moved = false;
      const result = await repository.write((rows) =>
        work({
          ...rows,
          moveRevision() {
            moved = true;
            return rows.moveRevision();
          },
        })
      );
      if (moved) show();
      return result;
    },
  };
}

/**
 * Clears from the files of a SQLite database the texts that were removed before a stop that left no
 * time for it. BBUI serves all the same when it cannot tell whether there is one.
 */
export async function dropRemovedTexts(
  repository: Repository,
  log: (line: string) => void
): Promise<void> {
  try {
    if (!(await repository.hasRemovedText())) return;
    // Before it, not after: the rewrite takes the memory of the whole database.
    log('texts were removed from the database: writing it again, so that its files hold none');
    await repository.forgetOverwritten();
  } catch (error) {
    // The repository has logged an outage.
    if (error instanceof Outage) return;
    log(`cannot tell whether a removed text is still in the files: ${oneLine(error)}`);
  }
}

async function liveHandler(
  { basePath, packsUrl, tools, trustedProxies, service }: LiveSettings,
  parts: { site: Site; config: Asset; metrics: Metrics; users: UsersSource; database: Database },
  /** `closed` comes last: until then, a write under way may still need the packs. */
  { stop, closed }: { stop: AbortSignal; closed: AbortSignal },
  io: Io
): Promise<ReturnType<typeof createLiveHandler> & { worker: Worker | null }> {
  const { database, ...served } = parts;
  const log = (line: string) => io.err(line);
  // A clock set back must not make a login, a refusal or Slurm's jobs live longer.
  const now = () => performance.now();
  const { users } = served;
  const { verify } = createLoginCache({
    verify: (hash, password) => verifyPassword(hash, password, log),
    now,
    version: () => users.version(),
    readable: () => users.readable(),
    failures: trustedProxies && createFailures({ limit: () => users.limit(), now, log }),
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
  const repository = showRevision(createRepository(database, log), served.metrics, stop, log);
  if (database.engine === 'sqlite') await dropRemovedTexts(repository, log);
  const asWriter = { packsUrl, fetch, log, stop: closed };
  const inventory = createInventory({ ...asWriter, now });
  const timeOfDay = () => Date.now();
  const audit = (line: string) => io.out(line);
  const siteWorker =
    service &&
    createSiteWorker({
      settings: { packsUrl, tools, service },
      config: parts.config.body.toString('utf8'),
      repository,
      holder: randomUUID(),
      audit,
      log,
      stop,
    });
  if (siteWorker) served.metrics.watchWorker(siteWorker.metrics);
  const worker = siteWorker && siteWorker.worker;
  const live = createLiveHandler({
    ...served,
    basePath,
    verify,
    clientOf: trustedProxies ? createClientOf(trustedProxies, log) : () => null,
    relay: createRelay({ ...asking, tools, slurmJobs }),
    repository,
    store: createServerStore({
      repository,
      inventory,
      plans: { isRun: worker !== null, slurmNodes: createSlurmNodes(asWriter) },
      now: timeOfDay,
    }),
    inventory,
    now: timeOfDay,
    status: { version: APP_VERSION, schema: database.opened.schema, engine: database.engine },
    worker,
    audit,
    log,
  });
  return { ...live, worker };
}

const ENGINES = { sqlite: 'SQLite', postgresql: 'PostgreSQL' };

/** The database in the start line: whether it is new, and what a migration did. */
export function describeDatabase({
  engine,
  opened: { from, schema, copy },
}: Pick<Database, 'engine' | 'opened'>): string {
  const name = `${ENGINES[engine]} database`;
  if (from === 0) return `new ${name} at schema ${schema}`;
  if (from === schema) return `${name} at schema ${schema}`;
  return `${name} moved from schema ${from} to ${schema}${copy === null ? '' : `, copy in ${copy}`}`;
}

const where = ({ host, basePath }: Address, { port }: Running) =>
  `on ${host}:${port} under ${basePath}`;

/** How long a stop waits for the requests that go on without their reader. */
const IDLE_WAIT_MS = 3000;

/** Waits for `work`, for `ms` at most. */
async function atMost(ms: number, work: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)));
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function serveDemo(
  settings: DemoSettings,
  dist: string,
  config: Asset,
  io: Io
): Promise<void> {
  const { basePath, login } = settings;
  // The simulator plays every tool.
  const site = loadSite(dist, {
    basePath,
    mode: 'demo',
    tools: ['loki', 'slurmrestd'],
    plans: true,
    demoLogin: login,
  });
  const handler = createHandler({ site, config, basePath, metrics: createMetrics() });
  const running = await startServer(settings, handler);
  io.out(`bbui: serving the demo ${where(settings, running)}`);
  await io.waitForStop();
  await running.stop();
}

async function serveLive(
  settings: LiveSettings,
  users: UsersSource,
  dist: string,
  config: Asset,
  io: Io
): Promise<void> {
  const { basePath, tools } = settings;
  const optional = (['loki', 'slurmrestd'] as const).filter((tool) => tools[tool] !== null);
  const plans = settings.service !== null;
  const site = loadSite(dist, { basePath, mode: 'live', tools: optional, plans, demoLogin: false });
  const metrics = createMetrics();
  let handler = createStartingHandler({ metrics });
  // Before the database opens: a second BBUI, whose port is taken, must not migrate the first one's.
  const running = await startServer(settings, (req, res) => handler(req, res));
  let database: Database;
  try {
    database = await openDatabase(settings.database, {
      appVersion: APP_VERSION,
      now: () => Date.now(),
      log: (line) => io.err(line),
    });
  } catch (error) {
    await running.stop();
    throw error;
  }
  const stop = new AbortController();
  const closed = new AbortController();
  const parts = { site, config, metrics, users, database };
  const signals = { stop: stop.signal, closed: closed.signal };
  const live = await liveHandler(settings, parts, signals, io);
  handler = live.handler;
  // With no valid user in it, users.yml is still readable: the number tells why nobody can log in.
  const logins = `${users.users().size} WebUI user(s)`;
  io.out(
    `bbui: serving live ${where(settings, running)}, ${logins}, ${describeDatabase(database)}`
  );
  if (settings.trustedProxies === null) {
    io.err(
      'bbui: failed logins are not limited: BBUI cannot tell its clients apart. Set BBUI_TRUSTED_PROXY to the address of your proxy'
    );
  }
  if (live.worker === null) {
    io.err(
      'bbui: BBUI_SERVICE_PASSWORD_FILE is not set: assignments do not end by themselves, and nobody can plan a maintenance'
    );
  }
  live.worker?.start();
  await io.waitForStop();
  // Before the server's own stop, which waits for the readers this lets go, and the worker's.
  stop.abort();
  // 5 s at most for both.
  await Promise.all([running.stop(), live.worker?.stop()]);
  // The server waits for its connections: a write whose reader has left still needs the database.
  // With the server's 5 s and the close, this stays under the 10 s that Docker gives.
  await atMost(IDLE_WAIT_MS, live.idle());
  await database.close();
  // A read of the packs' lists would hold the process until its limit, and no write can use it any
  // more.
  closed.abort();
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
  if (live) await serveLive(live.settings, live.users, paths.dist, config, io);
  else if (settings.mode === 'demo') await serveDemo(settings, paths.dist, config, io);
  return 0;
}

/**
 * Prints the hash of one password, typed twice in a terminal or read from a pipe. The password is
 * never an argument, which the process list would show, and no message quotes it.
 */
async function printHash(io: Io): Promise<number> {
  const refuse = (reason: string): number => {
    io.err(`bbui: ${reason}`);
    return 1;
  };
  let password: string;
  if (io.input.terminal) {
    const first = await io.input.ask('Password: ');
    if (first === null) return 130;
    if (first === '') return refuse('the password is empty');
    const again = await io.input.ask('Again: ');
    if (again === null) return 130;
    if (again !== first) return refuse('the two passwords differ');
    password = first;
  } else {
    // The end of line that `echo` adds is not part of the password.
    password = (await io.input.all()).replace(/\r?\n$/, '');
    if (password === '') return refuse('the password is empty');
    if (/[\r\n]/.test(password)) return refuse('the password must be one line');
  }
  io.out(await hashPassword(password));
  return 0;
}

/** Copies the database of live mode, which BBUI may be serving. Nothing else of the site is read. */
async function backUp(files: string[], env: NodeJS.ProcessEnv, io: Io): Promise<number> {
  const [file] = files;
  if (files.length !== 1 || !file) {
    io.err('bbui: usage: bbui backup <file>');
    return 2;
  }
  const database = readDatabase(env);
  if (database.engine !== 'sqlite') {
    io.err('bbui: backup copies a SQLite database: use pg_dump for PostgreSQL');
    return 1;
  }
  await backupSqlite(database.path, file);
  io.out(`bbui: backup written to ${file}`);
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
    if (command === 'hash-password') return await printHash(io);
    if (command === 'backup') return await backUp(argv.slice(1), env, io);
  } catch (error) {
    if (
      error instanceof SettingsError ||
      error instanceof SiteError ||
      error instanceof ServeError ||
      error instanceof DbError
    ) {
      io.err(`bbui: ${error.message}`);
      return 1;
    }
    throw error;
  }
  io.err(
    `bbui: unknown command "${command}": the commands are serve, healthcheck, hash-password and backup`
  );
  return 2;
}
