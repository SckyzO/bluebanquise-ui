import { randomUUID } from 'node:crypto';
import { SUPERVISION_MAX, validateReason } from '../../../src/data/validate';
import type { SupervisionTestJob } from '../../../src/data/wire';
import { audit } from '../../../src/sim/jobs';
import { startProbeTest, TestRefused } from '../../../src/sim/probeTest';
import { packJobs } from '../../../src/sim/serialize/jobs';
import {
  supervisionConfig,
  supervisionEvents,
  supervisionGroups,
  supervisionHost,
  supervisionHosts,
  supervisionProbes,
  supervisionSummary,
} from '../../../src/sim/serialize/supervision';
import { ack, maintStart, maintStop, probe } from '../../../src/sim/supervision';
import type { World } from '../../../src/sim/world';
import type { Proposed } from '../proposed';
import type { Ctx, Reply, Route } from './router';

// The routes of bluebanquise-supervision-api, under /webui/supervision/. A host in the path that
// the inventory does not have is a 404, before the body is looked at. Acknowledge and maintenance
// are done at once and answer 200 or 409 (`result()` in the pack): only the probe has a job to
// follow. The configuration of a host and of the groups are two routes proposed to the pack
// (proposal 6 of lab/reference/README.md), the test of one probe a third (proposal 11), and the
// scripts installed a fourth (proposal 12): with the proposals off, the pack does not have them.
// The probe on a Prometheus query, and what was not checked (proposals 9 and 10), leave its answers
// then.

const NO_REASON = 'A reason is needed (one line of text, at most 1000 characters)';

const ok = (body: unknown): Reply => ({ status: 200, body });

/** A route on the host of its path: `run` gets only a host the world has. */
function onHost(run: (ctx: Ctx, host: string) => Reply): (ctx: Ctx) => Reply {
  return (ctx) => {
    const { host } = ctx.params;
    if (!ctx.world.byName.has(host)) {
      return { status: 404, body: { error: `${host} is not a supervised host` } };
    }
    return run(ctx, host);
  };
}

/** The reason of a write: a string of the body's `reason` the pack takes, else null. */
function reasonOf(body: unknown): string | null {
  const reason =
    typeof body === 'object' && body !== null ? (body as { reason?: unknown }).reason : undefined;
  return typeof reason === 'string' && validateReason(reason, SUPERVISION_MAX) === null
    ? reason
    : null;
}

/**
 * Acknowledge, or the start or end of a maintenance (the world functions share `ack`'s shape):
 * 200 with `done` when the host took it, 409 with the host's refusal otherwise.
 */
function change(action: typeof ack, done: (host: string) => string): (ctx: Ctx) => Reply {
  return onHost(({ world, user, body }, host) => {
    const reason = reasonOf(body);
    if (reason === null) return { status: 400, body: { error: NO_REASON } };
    const result = action(world, [host], reason, user.name).results[host];
    return result.ok
      ? ok({ message: done(host) })
      : { status: 409, body: { error: result.detail } };
  });
}

// The jobs of the tests, beside the world: they are no action of the pack, and go with it on a reset.
const testJobs = new WeakMap<World, Map<string, SupervisionTestJob>>();
/** As many as the actions of a world. */
const MAX_TESTS = 60;

function testJobsOf(world: World): Map<string, SupervisionTestJob> {
  const known = testJobs.get(world) ?? new Map<string, SupervisionTestJob>();
  testJobs.set(world, known);
  return known;
}

/** The probe and the arguments of a test: a line each, the second may be left out; else null. */
function askedOf(body: unknown): { probe: string; args: string } | null {
  if (typeof body !== 'object' || body === null) return null;
  const { probe, args = '' } = body as { probe?: unknown; args?: unknown };
  const isLine = (text: unknown): text is string =>
    typeof text === 'string' && !/[\r\n]/.test(text);
  return isLine(probe) && isLine(args) ? { probe, args } : null;
}

/** Runs one probe alone: 202 with its job, whose end has the `result`. The AUDIT line is its only trace. */
const test = onHost(({ world, user, body }, host) => {
  const asked = askedOf(body);
  if (asked === null) {
    const error = 'A probe and its arguments are needed, as one line each';
    return { status: 400, body: { error } };
  }
  const { probe } = asked;
  const jobs = testJobsOf(world);
  const id = randomUUID();
  const started = world.now / 1000;
  const own = { job: id, action: 'test' as const, host, by: user.name, started };
  try {
    startProbeTest(world, host, asked, (result) => {
      const said = result.error ? 'failed' : result.exit_code === 0 ? 'passed' : 'not checked';
      const message = `${host}: ${probe} ${said}`;
      const ended = world.now / 1000;
      // The test itself went well, whatever the probe found.
      if (jobs.has(id)) jobs.set(id, { ...own, state: 'success', message, ended, result });
    });
  } catch (error) {
    if (!(error instanceof TestRefused)) throw error;
    return { status: error.status, body: { error: error.message } };
  }
  jobs.set(id, { ...own, state: 'running', message: 'Test running', ended: null });
  if (jobs.size > MAX_TESTS) jobs.delete(jobs.keys().next().value!);
  audit(world, {
    user: user.name,
    pack: 'supervision',
    action: 'test',
    hosts: [host],
    result: 'ok',
    message: `Test of ${probe} requested, job ${id}`,
  });
  const message = `Test of ${probe} on ${host} requested`;
  return { status: 202, body: { job: id, url: `api/jobs/${id}`, message } };
});

const routes = (proposed: boolean): readonly Route[] => [
  {
    method: 'GET',
    path: 'api/summary',
    level: 'viewer',
    run: ({ world }) => ok(supervisionSummary(world, supervisionHosts(world, proposed), world.now)),
  },
  {
    method: 'GET',
    path: 'api/hosts',
    level: 'operator',
    run: ({ world }) => ok(supervisionHosts(world, proposed)),
  },
  {
    method: 'GET',
    path: 'api/hosts/:host',
    level: 'operator',
    run: onHost(({ world }, host) => ok(supervisionHost(world, host, proposed))),
  },
  {
    method: 'GET',
    path: 'api/hosts/:host/events',
    level: 'operator',
    run: onHost(({ world }, host) =>
      ok(supervisionEvents(world, proposed)[host] ?? { events: [] })
    ),
  },
  {
    method: 'GET',
    path: 'api/jobs/:job',
    level: 'operator',
    run: ({ world, params }) => {
      const job =
        packJobs(world, proposed).supervision.find((j) => j.job === params.job) ??
        (proposed ? testJobsOf(world).get(params.job) : undefined);
      return job ? ok(job) : { status: 404, body: { error: `No job ${params.job}` } };
    },
  },
  {
    method: 'POST',
    path: 'api/hosts/:host/probe',
    level: 'operator',
    // The body is not read.
    run: onHost(({ world, user }, host) => {
      const job = probe(world, [host], user.name);
      const body = {
        job: job.id,
        url: `api/jobs/${job.id}`,
        message: `Probe of ${host} requested`,
      };
      return { status: 202, body };
    }),
  },
  {
    method: 'POST',
    path: 'api/hosts/:host/acknowledge',
    level: 'operator',
    run: change(ack, (host) => `${host} acknowledged`),
  },
  {
    method: 'POST',
    path: 'api/hosts/:host/maintenance',
    level: 'operator',
    run: change(maintStart, (host) => `${host} is now in maintenance`),
  },
  {
    method: 'DELETE',
    path: 'api/hosts/:host/maintenance',
    level: 'operator',
    run: change(maintStop, (host) => `${host} is no longer in maintenance`),
  },
];

const TODAY = routes(false);

const WITH_PROPOSED: readonly Route[] = [
  ...routes(true),
  {
    method: 'GET',
    path: 'api/hosts/:host/config',
    level: 'operator',
    run: onHost(({ world }, host) => ok(supervisionConfig(world, host))),
  },
  {
    method: 'GET',
    path: 'api/groups',
    level: 'operator',
    run: ({ world }) => ok(supervisionGroups(world)),
  },
  {
    method: 'GET',
    path: 'api/probes',
    level: 'operator',
    run: () => ok(supervisionProbes()),
  },
  { method: 'POST', path: 'api/hosts/:host/test', level: 'operator', run: test },
];

export const supervisionRoutes = (proposed: Proposed): readonly Route[] =>
  proposed.on() ? WITH_PROPOSED : TODAY;
