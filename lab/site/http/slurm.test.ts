import { describe, expect, it } from 'vitest';
import { slurmHosts, slurmSummary } from '../../../src/sim/serialize/slurm';
import { SLURM_ROUTES } from './slurm';
import { packServer } from './testing';

const pack = packServer('slurm', SLURM_ROUTES);

const NO_REASON =
  'A reason is needed: one line of text, at most 193 characters, not starting with "-"';

describe('reads', () => {
  it('gives a viewer the summary', async () => {
    const res = await pack.call('GET', 'api/summary', { as: 'akim' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(slurmSummary(pack.world, pack.world.now));
  });

  it('gives the nodes', async () => {
    const res = await pack.call('GET', 'api/hosts');
    expect(res.json()).toEqual(slurmHosts(pack.world));
  });
});

describe('drain and resume', () => {
  it('drains a node, and refuses a second request for it with 409', async () => {
    const res = await pack.call('POST', 'api/drain', {
      json: { hosts: 'c001', reason: ' disk swap ' },
    });
    expect(res.status).toBe(202);
    const { job, url, message } = res.json() as { job: string; url: string; message: string };
    expect(url).toBe(`api/jobs/${job}`);
    expect(message).toBe('drain requested on c001');
    expect(pack.lines()[0]).toContain('reason: disk swap');

    const resumed = await pack.call('POST', 'api/resume', { json: { hosts: 'c001' } });
    expect(resumed.status).toBe(409);
    expect(resumed.json()).toEqual({
      error: 'Already in a running job, wait for its end: c001',
    });
    expect(pack.log).toEqual([]);

    const one = await pack.call('GET', `api/jobs/${job}`);
    expect(one.status).toBe(200);
    const list = (await pack.call('GET', 'api/jobs?host=c001')).json() as {
      jobs: { job: string }[];
    };
    expect(list.jobs.map((j) => j.job)).toEqual([job]);
  });

  it('drains the nodes in the order of ClusterShell, whatever the order of the request', async () => {
    const res = await pack.call('POST', 'api/drain', {
      json: { hosts: 'g001,c002,c001', reason: 'disk swap' },
    });
    const { job, message } = res.json() as { job: string; message: string };
    expect(message).toBe('drain requested on c[001-002],g001');
    expect(pack.lines()[0]).toContain('hosts="c[001-002],g001"');
    const one = (await pack.call('GET', `api/jobs/${job}`)).json() as { hosts: string };
    expect(one.hosts).toBe('c[001-002],g001');
    expect(pack.world.actions[0].hosts).toEqual(['c001', 'c002', 'g001']);
  });

  it('resumes a node that no job holds', async () => {
    const res = await pack.call('POST', 'api/resume', { json: { hosts: 'c001' } });
    expect(res.status).toBe(202);
    expect((res.json() as { message: string }).message).toBe('resume requested on c001');
  });

  it('answers 500, not 409, when the world throws for a node that is not busy', async () => {
    Object.freeze(pack.world.actions);
    const res = await pack.call('POST', 'api/resume', { json: { hosts: 'c001' } });
    expect(res.status).toBe(500);
    expect(pack.log).toHaveLength(1);
  });

  it.each([
    [{ hosts: 'c001' }, NO_REASON],
    [{ hosts: 'c001', reason: '-x' }, NO_REASON],
    [{ hosts: 'c001', reason: 'a\nb' }, NO_REASON],
    [{ hosts: 'login1', reason: 'x' }, 'not Slurm nodes: login1'],
    [{ hosts: 'c[1-99999999]', reason: 'x' }, 'hosts gives 99999999 nodes, Slurm has 448'],
  ])('answers 400 for the drain %j', async (json, error) => {
    const res = await pack.call('POST', 'api/drain', { json });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error });
  });

  it('answers 400 for a body that is not an object', async () => {
    const res = await pack.call('POST', 'api/resume', { body: '[]' });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error: 'The body must be a JSON object' });
  });
});
