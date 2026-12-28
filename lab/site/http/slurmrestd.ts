import { timingSafeEqual } from 'node:crypto';
import type { RequestListener } from 'node:http';
import { parse } from 'yaml';
import type { SlurmrestdJobs } from '../../../src/data/wire';
import { slurmrestdJobs } from '../../../src/sim/serialize/slurmrestd';
import type { World } from '../../../src/sim/world';
import { guard } from './pack';

// slurmrestd of the simulated site: the jobs, for a user and a token given as headers. It has no
// Basic login. Its exact refusals are not documented where I read: 401 with no body for a wrong
// pair, 404 with no body for any other path.

export type SlurmrestdLogin = { user: string; token: string };

/** The login of `lab/users/slurmrestd.yml`: `user` and `token`, both text. */
export function readSlurmrestdLogin(text: string): SlurmrestdLogin {
  const doc: unknown = parse(text);
  const fields = typeof doc === 'object' && doc !== null ? (doc as Record<string, unknown>) : {};
  const field = (name: 'user' | 'token'): string => {
    const value = fields[name];
    if (typeof value !== 'string' || value === '') {
      throw new Error(`The slurmrestd login has no ${name}`);
    }
    return value;
  };
  return { user: field('user'), token: field('token') };
}

/** Equal text, in a time that does not say where it differs; unequal lengths are unequal. */
function same(given: string | string[] | undefined, wanted: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(wanted);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A job that slurmctld still remembers: the simulator forgets one as soon as it is over. */
const OVER: SlurmrestdJobs['jobs'][number] = {
  job_id: 1,
  name: 'wrf_run',
  user_name: 'adupont',
  account: 'climate',
  partition: 'cpu',
  nodes: 'c001',
  cpus: { set: true, infinite: false, number: 128 },
  job_state: ['COMPLETED'],
  start_time: { set: true, infinite: false, number: 1_794_700_000 },
  submit_time: { set: true, infinite: false, number: 1_794_699_000 },
  state_reason: 'None',
};

/** The simulator's jobs, with what BBUI's server keeps from the browser. */
function answerOf(world: World) {
  const jobs = [...slurmrestdJobs(world).jobs, OVER];
  return {
    jobs: jobs.map((job) => ({
      ...job,
      current_working_directory: `/home/${job.user_name}/${job.name}`,
    })),
  };
}

const JOBS_PATH = '/slurm/v0.0.46/jobs';

export function createSlurmrestdHandler(deps: {
  world(): World;
  login: SlurmrestdLogin;
  log(line: string): void;
}): RequestListener {
  return (req, res) => {
    const target = req.url ?? '';
    const cut = target.indexOf('?');
    const path = cut < 0 ? target : target.slice(0, cut);
    const world = deps.world();
    // A throw in a request listener ends the process: the work is a promise guard() settles.
    guard(
      (async () => {
        if (req.method !== 'GET' || path !== JOBS_PATH) {
          res.writeHead(404, { 'Content-Length': 0 }).end();
          return;
        }
        const { user, token } = deps.login;
        if (
          !same(req.headers['x-slurm-user-name'], user) ||
          !same(req.headers['x-slurm-user-token'], token)
        ) {
          res.writeHead(401, { 'Content-Length': 0 }).end();
          return;
        }
        const body = JSON.stringify(answerOf(world));
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        });
        res.end(body);
      })(),
      res,
      `${req.method ?? ''} ${path}`,
      deps.log
    );
  };
}
