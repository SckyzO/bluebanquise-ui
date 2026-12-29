import type { ActionJob } from '../../../src/data/model';
import { expand } from '../../../src/data/nodeset';
import { busyHosts } from '../../../src/sim/jobs';
import type { PackJob } from '../../../src/data/wire';
import type { SimAction, World } from '../../../src/sim/world';
import type { Reply } from './router';

// What the Operation and Slurm routes share: the body of a write, the jobs they list, and the
// start of a job that a busy host may refuse.

/** The JSON object of a write, or the 400. */
export function writeBody(body: unknown): { body: Record<string, unknown> } | { error: Reply } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { error: { status: 400, body: { error: 'The body must be a JSON object' } } };
  }
  return { body: body as Record<string, unknown> };
}

/** The most jobs a list gives. */
const MAX_JOBS = 50;

/** The jobs of the pack, newest first as the world keeps them, holding `host` when given. */
export function jobList(jobs: readonly PackJob[], host: string | null): { jobs: PackJob[] } {
  const held = host === null ? jobs : jobs.filter((j) => expand(j.hosts ?? '').includes(host));
  return { jobs: held.slice(0, MAX_JOBS) };
}

/** The job, or the 404. */
export function jobOf(jobs: readonly PackJob[], id: string): Reply {
  const job = jobs.find((j) => j.job === id);
  return job ? { status: 200, body: job } : { status: 404, body: { error: `No job ${id}` } };
}

/**
 * Starts the job of a write: 202 with the job to follow. A host that a running job of the pack
 * holds makes `start` throw after it wrote its `failed` audit line: that is the 409. Whatever else
 * `start` throws is not a refusal of the pack and goes on to the handler's 500.
 */
export function startsJob(
  world: World,
  pack: ActionJob['pack'],
  hosts: string[],
  start: () => SimAction,
  message: string
): Reply {
  const busy = busyHosts(world, pack, hosts).length > 0;
  let job: SimAction;
  try {
    job = start();
  } catch (error) {
    if (busy && error instanceof Error) return { status: 409, body: { error: error.message } };
    throw error;
  }
  return { status: 202, body: { job: job.id, url: `api/jobs/${job.id}`, message } };
}
