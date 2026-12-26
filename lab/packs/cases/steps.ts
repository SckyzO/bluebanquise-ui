// The steps and the waits that Operation's cases and Slurm's share: both packs give a summary, jobs,
// and a 409 for a host that a running job holds.
import { until, type Client, type Job, type Step } from '../client.ts';
import type { Seen } from '../seen.ts';

const JOB_MS = 30_000;

type Path = Step['path'];
export type Hosts = (host: string) => string;

export const to = (
  method: string,
  path: string | Path,
  status: number,
  more: Partial<Step> = {}
): Step => ({
  method,
  path: typeof path === 'string' ? () => path : path,
  status,
  ...more,
});
export const get = (path: string | Path, status: number, more: Partial<Step> = {}): Step =>
  to('GET', path, status, more);
/** A path under the case's host. */
export const ofHost =
  (rest = ''): Path =>
  (host) =>
    `/api/hosts/${host}${rest}`;

/** The body of an answer that this side has given. */
export const given = (seen: readonly Seen[], name: string): unknown =>
  seen.find((one) => one.case === name && one.part === 'answer')!.body;

/** Leaves out the other hosts of a summary: the lab has hundreds. */
const onlyOwn = (body: unknown, host: string): unknown => {
  const { hosts, ...rest } = body as { hosts: Record<string, unknown> };
  return { ...rest, hosts: Object.hasOwn(hosts, host) ? { [host]: hosts[host] } : {} };
};

// What a viewer reads.
export const SUMMARY = get('/api/summary', 200, { user: 'akim', keep: onlyOwn });
/** The jobs of the host, the newest first. */
export const JOBS = get((host) => `/api/jobs?host=${host}`, 200, {
  keep: (body) => ({ jobs: (body as { jobs: Job[] }).jobs.slice(0, 1) }),
});

const newestJob = async (c: Client, host: string): Promise<Job | undefined> =>
  ((await c.get(host, JOBS)) as { jobs: Job[] }).jobs[0];

/**
 * Starts the job of `step`, which holds c001 for longer than the requests of `busy`, and waits until
 * its message is `running`: it waits for the worker first, for a second at most.
 */
export async function occupy(c: Client, step: Step, running: string): Promise<void> {
  await c.write('c001', step);
  await until(
    'the job that holds c001 to run',
    async () => (await newestJob(c, 'c001'))?.message === running,
    JOB_MS
  );
}

export const freed = (c: Client): Promise<void> =>
  until('c001 to be free', async () => (await newestJob(c, 'c001'))?.state !== 'running', JOB_MS);
