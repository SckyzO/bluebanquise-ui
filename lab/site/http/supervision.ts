import { SUPERVISION_MAX, validateReason } from '../../../src/data/validate';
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
import type { Proposed } from '../proposed';
import type { Ctx, Reply, Route } from './router';

// The routes of bluebanquise-supervision-api, under /webui/supervision/. A host in the path that
// the inventory does not have is a 404, before the body is looked at. Acknowledge and maintenance
// are done at once and answer 200 or 409 (`result()` in the pack): only the probe has a job to
// follow. The configuration of a host and of the groups are two routes proposed to the pack
// (proposal 6 of lab/reference/README.md), and the scripts installed a third (proposal 12): with the
// proposals off, the pack does not have them. The probe on a Prometheus query, and what was not
// checked (proposals 9 and 10), leave its answers then.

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
      const job = packJobs(world, proposed).supervision.find((j) => j.job === params.job);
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
];

export const supervisionRoutes = (proposed: Proposed): readonly Route[] =>
  proposed.on() ? WITH_PROPOSED : TODAY;
