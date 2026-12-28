import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { send } from '../../../server/testing/http';
import type { SlurmrestdJobs } from '../../../src/data/wire';
import { slurmrestdJobs } from '../../../src/sim/serialize/slurmrestd';
import { createWorld, type World } from '../../../src/sim/world';
import { createSlurmrestdHandler, readSlurmrestdLogin } from './slurmrestd';
import { createWorldRef } from '../world';
import { NOW } from './testing';

const LOGIN = { user: 'bbui-reader', token: 'secret-token' };
const RIGHT = { 'X-SLURM-USER-NAME': 'bbui-reader', 'X-SLURM-USER-TOKEN': 'secret-token' };
const PATH = '/slurm/v0.0.46/jobs';

let w: World;
let log: string[];
let server: Server;

async function listen(world: () => World): Promise<void> {
  server = createServer(createSlurmrestdHandler({ world, login: LOGIN, log: (l) => log.push(l) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
}

beforeEach(async () => {
  w = createWorld(NOW);
  log = [];
  await listen(() => w);
});

afterEach(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

type Job = SlurmrestdJobs['jobs'][number] & { current_working_directory: string };
const jobsOf = (body: Buffer) => (JSON.parse(body.toString('utf8')) as { jobs: Job[] }).jobs;
/** The simulator's part of the answer: without what the handler adds. */
const simulated = (body: Buffer) => ({
  jobs: jobsOf(body)
    .filter((j) => !j.job_state.includes('COMPLETED'))
    .map(({ current_working_directory: _, ...job }) => job),
});

describe('the jobs', () => {
  it('answers the right headers with the jobs', async () => {
    const res = await send(server, PATH, { headers: RIGHT });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(simulated(res.body)).toEqual(slurmrestdJobs(w));
  });

  it('gives what BBUI keeps back: a job that is over, and the directory of each', async () => {
    const jobs = jobsOf((await send(server, PATH, { headers: RIGHT })).body);
    expect(jobs.filter((j) => j.job_state.includes('COMPLETED'))).toHaveLength(1);
    for (const job of jobs) {
      expect(job.current_working_directory).toBe(`/home/${job.user_name}/${job.name}`);
    }
  });

  it('answers the jobs of the world a reset renewed', async () => {
    const ref = createWorldRef(w);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await listen(ref.get);
    const renewed = ref.renew(NOW + 5000);
    const res = await send(server, PATH, { headers: RIGHT });
    expect(simulated(res.body)).toEqual(slurmrestdJobs(renewed));
    expect(simulated(res.body)).not.toEqual(slurmrestdJobs(w));
  });

  it.each([
    ['no headers', {}],
    ['a wrong token', { ...RIGHT, 'X-SLURM-USER-TOKEN': 'secret-tokeX' }],
    ['a shorter token', { ...RIGHT, 'X-SLURM-USER-TOKEN': 'secret' }],
    ['a wrong user', { ...RIGHT, 'X-SLURM-USER-NAME': 'root' }],
    ['only the user', { 'X-SLURM-USER-NAME': 'bbui-reader' }],
  ])('answers %s with 401 and no body', async (_name, headers) => {
    const res = await send(server, PATH, { headers });
    expect(res.status).toBe(401);
    expect(res.body.length).toBe(0);
  });

  it('answers any other path with 404 and no body', async () => {
    const res = await send(server, '/slurm/v0.0.46/nodes', { headers: RIGHT });
    expect(res.status).toBe(404);
    expect(res.body.length).toBe(0);
  });

  it('answers 500 and one log line when the world throws, and keeps serving', async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await listen(() => ({}) as World);
    const first = await send(server, PATH, { headers: RIGHT });
    expect(first.status).toBe(500);
    expect((await send(server, PATH, { headers: RIGHT })).status).toBe(500);
    expect(log).toHaveLength(2);
    expect(log[0]).toContain(`GET ${PATH} failed: TypeError`);
  });
});

describe('readSlurmrestdLogin', () => {
  it('reads the two fields', () => {
    expect(readSlurmrestdLogin('user: bbui-reader\ntoken: t')).toEqual({
      user: 'bbui-reader',
      token: 't',
    });
  });

  it.each([
    ['user: bbui-reader', 'token'],
    ['token: t', 'user'],
    ['user: bbui-reader\ntoken: ""', 'token'],
    ['', 'user'],
    ['- a', 'user'],
  ])('throws for %j, naming %s', (text, field) => {
    expect(() => readSlurmrestdLogin(text)).toThrow(`no ${field}`);
  });
});

describe("the lab's login", () => {
  const read = (name: string) =>
    readFileSync(new URL(`../../users/${name}`, import.meta.url), 'utf8');

  it('is a reader of its own, and its token is the one BBUI reads from slurmrestd.token', () => {
    const login = readSlurmrestdLogin(read('slurmrestd.yml'));
    expect(login.user).toBe('bbui-reader');
    expect(read('slurmrestd.token').trim()).toBe(login.token);
  });
});
