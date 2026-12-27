import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createUsersReader, USERS_DIR } from '../../server/auth/users';
import { createWorld } from '../../src/sim/world';
import { printLine, resetCommand, scenarioCommand } from './cli';
import { startClock } from './clock';
import { bbuiStore, createLabDirector, labStore } from './director';
import { createControlHandler } from './http/control';
import { checkHealth, unhealthyMessage, waitHealthy } from './health';
import { readLinks } from './links';
import { readStepAlert } from './step-alert';
import { createNotifications } from './notifications';
import { readPage } from './http/page';
import { readSlurmrestdLogin, type SlurmrestdLogin } from './http/slurmrestd';
import { createJournalPrinter } from './journal';
import { createLogFollower } from './logs';
import { auditMessage, createSyslogSender, hostMessage, parseSyslogAddress } from './syslog';
import { createProposed } from './proposed';
import { SITE_PORTS, SiteError, siteAnswers, startSite } from './site';
import { createWorldRef } from './world';

// The lab's site: `serve` (the default) runs the world on the real clock behind the packs' ports,
// slurmrestd's, the exporters' and the control API's; `healthcheck` is the image's health check;
// `wait-healthy <seconds>` waits for the control API's health to be 200.

// The listeners go up first: as PID 1, Node drops a SIGTERM that nothing listens to, and
// `docker stop` while the site starts would end in a kill (exit 137). Before this line, while Node
// itself starts and loads the modules, a signal is still lost: only `docker run --init` covers that.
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

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new SiteError(`${name} is not set`);
  return value;
}

async function serve(): Promise<number> {
  const prometheus = required('LAB_PROMETHEUS_URL');
  const alertmanager = required('LAB_ALERTMANAGER_URL');
  const loki = required('LAB_LOKI_URL');
  const alloy = required('LAB_ALLOY_URL');
  const bbui = required('LAB_BBUI_URL');
  const prodRules = required('LAB_PROD_RULES')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  const syslogValue = required('LAB_SYSLOG_ADDRESS');
  const syslogAddress = parseSyslogAddress(syslogValue);
  if (syslogAddress === null) {
    throw new SiteError(`LAB_SYSLOG_ADDRESS must be <host>:<port>, got "${syslogValue}"`);
  }
  const slurmrestd = readLogin(join(USERS_DIR, 'slurmrestd.yml'));
  const ref = createWorldRef(createWorld(Date.now()));
  const world = ref.get;
  const users = createUsersReader(USERS_DIR, log);
  const syslog = createSyslogSender({ ...syslogAddress, log });
  const printJournal = createJournalPrinter(world, (entry) => {
    printLine(entry.line);
    syslog.send(auditMessage(entry));
  });
  const followLogs = createLogFollower(world);
  // Every change of the world: the new audit lines are printed and sent, the new host lines sent.
  const publish = (): void => {
    printJournal();
    for (const line of followLogs()) syslog.send(hostMessage(line));
  };
  // The clock starts once the site listens. A write that comes before has no clock to rearm: the
  // clock's first arming sees its timers.
  let rearm = (): void => {};
  const afterWrite = (): void => {
    rearm();
    publish();
  };
  const links = readLinks(process.env);
  const proposed = createProposed(process.env.LAB_PROPOSED !== '0');
  // Read before any listener starts: a missing file stops the site here, not at the first request.
  const page = readPage(fileURLToPath(new URL('./control/', import.meta.url)));
  const store = labStore(world, bbuiStore(bbui), log);
  const director = createLabDirector({ ref, now: Date.now, store, afterWrite });
  const control = createControlHandler({
    world,
    director,
    proposed,
    notifications: createNotifications(),
    health: () =>
      checkHealth({ world, now: Date.now, prometheus, alertmanager, loki, alloy, bbui, prodRules }),
    stepAlert: (alert) => readStepAlert({ prometheus, now: Date.now }, alert),
    links,
    page,
    now: Date.now,
    log,
    afterWrite,
  });
  const site = await startSite({
    world,
    users,
    slurmrestd,
    proposed,
    control,
    host: '0.0.0.0',
    ports: SITE_PORTS,
    log,
    print: printLine,
    afterWrite,
  });
  const clock = startClock(world, publish, log);
  rearm = clock.rearm;
  const { federator, supervision, operation, slurm, slurmrestd: rest } = site.ports;
  const { node, dcgm, ipmi, slurmExporter, supervisionExporter } = site.ports;
  const exporters = `${node}, ${dcgm}, ${ipmi}, ${slurmExporter} and ${supervisionExporter}`;
  log(
    `the federator on ${federator}, Supervision on ${supervision}, Operation on ${operation}, Slurm on ${slurm}, slurmrestd on ${rest}, exporters on ${exporters}, control on ${site.ports.control}, ${users().size} WebUI user(s)`
  );
  await stopped;
  clock.stop();
  await syslog.close();
  await site.stop();
  return 0;
}

const HEALTH_URL = `http://127.0.0.1:${SITE_PORTS.control}/lab/api/health`;

async function waitUntilHealthy(argument: string | undefined): Promise<number> {
  const seconds = Number(argument);
  if (argument === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    log('wait-healthy needs a number of seconds');
    return 2;
  }
  const report = await waitHealthy(HEALTH_URL, seconds * 1000, {
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    fetch,
  });
  if (report?.ok === true) return 0;
  log(unhealthyMessage(report, seconds));
  return 1;
}

const CONTROL_URL = `http://127.0.0.1:${SITE_PORTS.control}`;
const CLI_DEPS = { fetch, print: printLine };

async function scenarioFromArgv(id: string | undefined, third: string | undefined) {
  if (id === undefined || (third !== undefined && third !== 'auto')) {
    log('scenario needs a scenario id, then auto or nothing');
    return 2;
  }
  return scenarioCommand(CONTROL_URL, id, third === 'auto', CLI_DEPS);
}

async function run(command: string, argument: string | undefined): Promise<number> {
  try {
    if (command === 'serve') return await serve();
    if (command === 'wait-healthy') return await waitUntilHealthy(argument);
    if (command === 'scenario') return await scenarioFromArgv(argument, process.argv[4]);
    if (command === 'reset') return await resetCommand(CONTROL_URL, CLI_DEPS);
    if (command === 'healthcheck') return (await siteAnswers('127.0.0.1', SITE_PORTS)) ? 0 : 1;
  } catch (error) {
    if (error instanceof SiteError) {
      log(error.message);
      return 1;
    }
    throw error;
  }
  log(
    `unknown command "${command}": the commands are serve, healthcheck, wait-healthy, scenario and reset`
  );
  return 2;
}

process.exitCode = await run(process.argv[2] ?? 'serve', process.argv[3]);
