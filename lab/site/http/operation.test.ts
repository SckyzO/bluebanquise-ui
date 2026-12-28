import { describe, expect, it } from 'vitest';
import type { OperationConsole } from '../../../src/data/wire';
import { consolePush } from '../../../src/sim/operation';
import { packJobs } from '../../../src/sim/serialize/jobs';
import { consoleWire } from '../../../src/sim/serialize/console';
import { operationSummary } from '../../../src/sim/serialize/operation';
import { OPERATION_ROUTES } from './operation';
import { packServer } from './testing';

const pack = packServer('operation', OPERATION_ROUTES);

describe('reads', () => {
  it('gives a viewer the summary', async () => {
    const res = await pack.call('GET', 'api/summary', { as: 'akim' });
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(operationSummary(pack.world, pack.world.now));
  });

  it('refuses a viewer the jobs', async () => {
    expect((await pack.call('GET', 'api/jobs', { as: 'akim' })).status).toBe(403);
  });
});

describe('the console', () => {
  it('gives the whole log of a host', async () => {
    const res = await pack.call('GET', 'api/hosts/c001/console');
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(consoleWire(pack.world.byName.get('c001')!));
  });

  it('gives nothing new for the current offset and inode', async () => {
    const { offset, inode } = consoleWire(pack.world.byName.get('c001')!);
    const res = await pack.call('GET', `api/hosts/c001/console?offset=${offset}&inode=${inode}`);
    expect(res.json()).toEqual({ offset, inode, reset: false, text: '' });
  });

  it('gives what was written since the offset of the last answer', async () => {
    const first = (await pack.call('GET', 'api/hosts/c001/console')).json() as OperationConsole;
    consolePush(pack.world, pack.world.byName.get('c001')!, 'root', Date.UTC(2026, 11, 24, 9, 30));
    const res = await pack.call(
      'GET',
      `api/hosts/c001/console?offset=${first.offset}&inode=${first.inode}`
    );
    // The line feed ends the prompt, which was still open.
    const text = '\n2026-12-24 09:30:00 root';
    expect(res.json()).toEqual({
      offset: first.offset + text.length,
      inode: first.inode,
      reset: false,
      text,
    });
  });

  it('takes an inode without an offset for a first call', async () => {
    const res = await pack.call('GET', 'api/hosts/c001/console?inode=1');
    expect(res.status).toBe(200);
    expect(res.json()).toEqual(consoleWire(pack.world.byName.get('c001')!));
  });

  it.each(['offset=x&inode=1', 'offset=&inode=1', 'offset=1.5&inode=1', 'offset=1'])(
    'answers 400 for ?%s',
    async (query) => {
      const res = await pack.call('GET', `api/hosts/c001/console?${query}`);
      expect(res.status).toBe(400);
      expect(res.json()).toEqual({ error: 'offset and inode must be numbers' });
    }
  );

  it('answers 404 for a host with no BMC', async () => {
    const res = await pack.call('GET', 'api/hosts/nope/console');
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: 'nope has no BMC in the inventory' });
  });
});

describe('power', () => {
  it('starts the job on the hosts in the order of ClusterShell', async () => {
    const json = { hosts: 'g001,c001', action: 'on' };
    const res = await pack.call('POST', 'api/power', { json });
    expect((res.json() as { message: string }).message).toBe('power on requested on c001,g001');
  });

  const reset = { hosts: 'c[001-002]', action: 'reset' };

  it('starts a job, then refuses a busy host with 409 and not 500 (Review Focus 1)', async () => {
    const first = await pack.call('POST', 'api/power', { json: reset });
    expect(first.status).toBe(202);
    const body = first.json() as { job: string; url: string; message: string };
    expect(body.url).toBe(`api/jobs/${body.job}`);
    expect(body.message).toBe('power reset requested on c[001-002]');
    expect(
      pack.lines().some((l) => l.includes('action="power.reset"') && l.includes('result="ok"'))
    ).toBe(true);

    const second = await pack.call('POST', 'api/power', { json: reset });
    expect(second.status).toBe(409);
    expect(second.json()).toEqual({
      error: 'Already in a running job, wait for its end: c[001-002]',
    });
    expect(pack.lines()[0]).toContain('action="power.reset"');
    expect(pack.lines()[0]).toContain('result="failed"');
    expect(pack.log).toEqual([]);
  });

  it('boots a host from a device', async () => {
    const res = await pack.call('POST', 'api/boot', { json: { hosts: 'c003', device: 'pxe' } });
    expect(res.status).toBe(202);
    expect((res.json() as { message: string }).message).toBe('boot pxe requested on c003');
  });

  it('answers 500 and logs it when the world throws for a host that is not busy', async () => {
    // startJob cannot add to a frozen list: a throw that is not the pack's refusal.
    Object.freeze(pack.world.actions);
    const res = await pack.call('POST', 'api/power', { json: { hosts: 'c001', action: 'on' } });
    expect(res.status).toBe(500);
    expect(pack.log).toHaveLength(1);
    expect(pack.log[0]).toContain('POST /api/power failed: TypeError');
  });

  it.each([
    ['api/power', { hosts: 'c001', action: 'explode' }, 'action must be one of: on, off, reset'],
    ['api/boot', { hosts: 'c001', device: 'usb' }, 'device must be one of: pxe, disk, bios'],
    [
      'api/power',
      { hosts: 'c001;rm', action: 'on' },
      'hosts must be host names, ranges and lists, for example c[001-004],login1',
    ],
    [
      'api/power',
      { hosts: 'c999', action: 'on' },
      'not hosts of this pack (no BMC in the inventory): c999',
    ],
    [
      'api/power',
      { hosts: 'c[5-2]', action: 'on' },
      'hosts is not a valid nodeset: The range 5-2 goes backwards in "c[5-2]"',
    ],
    [
      'api/power',
      { hosts: 'c[1-99999999]', action: 'off' },
      'hosts gives 99999999 hosts, this pack knows 488',
    ],
  ])('answers 400 for %s %j', async (path, json, error) => {
    const res = await pack.call('POST', path, { json });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error });
  });

  it.each([['[]'], ['null'], ['not json']])('answers 400 for the body %s', async (body) => {
    const res = await pack.call('POST', 'api/power', { body });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ error: 'The body must be a JSON object' });
  });
});

describe('jobs', () => {
  it('lists the jobs of a host, newest first, and gives one', async () => {
    const seeded = packJobs(pack.world, true).operation.length;
    await pack.call('POST', 'api/power', { json: { hosts: 'c002', action: 'on' } });
    const started = await pack.call('POST', 'api/power', {
      json: { hosts: 'c001', action: 'off' },
    });
    const { job } = started.json() as { job: string };

    const list = (await pack.call('GET', 'api/jobs?host=c001')).json() as {
      jobs: { job: string }[];
    };
    expect(list.jobs.map((j) => j.job)).toEqual([job]);
    const all = (await pack.call('GET', 'api/jobs')).json() as { jobs: { job: string }[] };
    expect(all.jobs).toHaveLength(seeded + 2);
    expect(all.jobs[0].job).toBe(job);

    const one = await pack.call('GET', `api/jobs/${job}`);
    expect(one.json()).toEqual(packJobs(pack.world, true).operation.find((j) => j.job === job));
    const none = await pack.call('GET', 'api/jobs/nope');
    expect(none.status).toBe(404);
    expect(none.json()).toEqual({ error: 'No job nope' });
  });
});
