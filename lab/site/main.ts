import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createUsersReader, USERS_DIR } from '../../server/auth/users';
import { createWorld } from '../../src/sim/world';
import { startClock } from './clock';
import { readSlurmrestdLogin, type SlurmrestdLogin } from './http/slurmrestd';
import { createJournalPrinter } from './journal';
import { SITE_PORTS, SiteError, siteAnswers, startSite } from './site';
import { createWorldRef } from './world';

// The lab's site: `serve` (the default) runs the world on the real clock behind the packs' ports
// and slurmrestd's; `healthcheck` is the image's health check.

// The listeners go up first: as PID 1, Node drops a SIGTERM that arrives while the site starts,
// and `docker stop` right after `docker run` would end in a kill (exit 137).
const stopped = new Promise<void>((resolve) => {
  process.once('SIGTERM', () => resolve());
  process.once('SIGINT', () => resolve());
});

// A request's failure is logged from a catch: writing a line must not throw.
const log = (line: string): void => {
  process.stderr.write(`site: ${line}\n`);
};

function readLogin(path: string): SlurmrestdLogin {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown error';
    throw new SiteError(`cannot read ${path}: ${code}`);
  }
  try {
    return readSlurmrestdLogin(text);
  } catch (error) {
    // The parser's message runs on with the lines around the error: its first line says it.
    const first = (error instanceof Error ? error.message : String(error)).split('\n')[0];
    throw new SiteError(`${path}: ${first}`);
  }
}

async function serve(): Promise<number> {
  const slurmrestd = readLogin(join(USERS_DIR, 'slurmrestd.yml'));
  const ref = createWorldRef(createWorld(Date.now()));
  const world = ref.get;
  const users = createUsersReader(USERS_DIR, log);
  const print = createJournalPrinter(world, (line) => process.stdout.write(`${line}\n`));
  // The clock starts once the site listens. A write that comes before has no clock to rearm: the
  // clock's first arming sees its timers.
  let rearm = (): void => {};
  const site = await startSite({
    world,
    users,
    slurmrestd,
    host: '0.0.0.0',
    ports: SITE_PORTS,
    log,
    afterWrite() {
      rearm();
      print();
    },
  });
  const clock = startClock(world, print, log);
  rearm = clock.rearm;
  const { supervision, operation, slurm, slurmrestd: rest } = site.ports;
  const { node, dcgm, ipmi, slurmExporter, supervisionExporter } = site.ports;
  const exporters = `${node}, ${dcgm}, ${ipmi}, ${slurmExporter} and ${supervisionExporter}`;
  log(
    `Supervision on ${supervision}, Operation on ${operation}, Slurm on ${slurm}, slurmrestd on ${rest}, exporters on ${exporters}, ${users().size} WebUI user(s)`
  );
  await stopped;
  clock.stop();
  await site.stop();
  return 0;
}

async function run(command: string): Promise<number> {
  try {
    if (command === 'serve') return await serve();
    if (command === 'healthcheck') return (await siteAnswers('127.0.0.1', SITE_PORTS)) ? 0 : 1;
  } catch (error) {
    if (error instanceof SiteError) {
      log(error.message);
      return 1;
    }
    throw error;
  }
  log(`unknown command "${command}": the commands are serve and healthcheck`);
  return 2;
}

process.exitCode = await run(process.argv[2] ?? 'serve');
