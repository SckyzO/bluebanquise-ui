import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { expand } from '../data/nodeset';
import type { PowerAction } from '../data/model';
import { powerPackState } from '../data/rules';
import { bootSequence, consoleOf, NO_BMC, power } from './operation';
import { serialize } from './serialize';
import { consoleWire } from './serialize/console';
import { operationSummary } from './serialize/operation';
import { slurmState } from './slurm';
import { resume } from './slurm-actions';
import { advance, createWorld, freezeOperation, host, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const snapshot = (w: World) => readWire(serialize(w, w.now), w.now);
const hostOf = (w: World, name: string) => snapshot(w).hosts.find((h) => h.name === name)!;
const last = (w: World, name: string) => consoleOf(w, name).at(-1)!.text;

// A world where the first batch of a job has run.
function run(w: World, ms = 1300): void {
  advance(w, w.now + ms);
}

describe('Operation frozen', () => {
  it('a power action does not refresh what the stuck worker read', () => {
    const w = createWorld(NOW);
    freezeOperation(w, true);
    const asOf = w.packs.operation.asOf;
    advance(w, NOW + 5000);
    power(w, ['c001'], 'off', 'jdoe');
    run(w);
    expect(w.packs.operation.asOf).toBe(asOf);
  });
});

describe('power off', () => {
  it('is not an Operation error: a host off is ok, and shown off', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    run(w);
    expect(powerPackState('off', false)).toBe('ok');
    expect(hostOf(w, 'c001')).toMatchObject({ power: 'off', packs: { operation: 'ok' } });
  });

  it('kills the jobs and marks a node that is not drained down "Not responding"', () => {
    const w = createWorld(NOW);
    expect(w.running.has(48107)).toBe(true);
    power(w, ['g042'], 'off', 'jdoe');
    run(w);
    expect(w.running.has(48107)).toBe(false);
    expect(host(w, 'g042').slurm).toMatchObject({
      alloc: 0,
      jobs: [],
      down: true,
      reason: 'Not responding',
    });
    expect(slurmState(host(w, 'g042').slurm!)).toBe('down');
    expect(last(w, 'g042')).toBe('[conman] power off through bluebanquise-power');
  });

  it('keeps the drain of a node that is drained', () => {
    const w = createWorld(NOW);
    power(w, ['c098'], 'off', 'jdoe');
    run(w);
    expect(host(w, 'c098').slurm).toMatchObject({
      drain: true,
      down: false,
      reason: '[mlefevre] IB link flapping, investigating',
    });
  });
});

describe('power reset and on', () => {
  it('reset appends the boot sequence ending with "<host> login: "', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'reset', 'jdoe');
    run(w);
    expect(consoleOf(w, 'c001').some((l) => l.text.includes('power reset through'))).toBe(false);
    run(w, 1000);
    expect(last(w, 'c001')).not.toBe('c001 login: ');
    run(w, 10_000);
    const lines = consoleOf(w, 'c001').map((l) => l.text);
    expect(lines.at(-1)).toBe('c001 login: ');
    expect(lines).toContain('[conman] power reset through bluebanquise-power');
    expect(lines.some((l) => l.includes('Supermicro AS-2125HS-TNR'))).toBe(true);
    expect(lines.some((l) => l.includes('NVIDIA'))).toBe(false);
  });

  it('a GPU node boots with its GPUs', () => {
    const w = createWorld(NOW);
    bootSequence(w, host(w, 'g001'), 0);
    run(w, 10_000);
    const lines = consoleOf(w, 'g001').map((l) => l.text);
    expect(lines.some((l) => l.includes('Dell Inc. PowerEdge XE8640'))).toBe(true);
    expect(lines.some((l) => l.includes('NVIDIA H100'))).toBe(true);
  });

  it('waits delayMs before the first line', () => {
    const w = createWorld(NOW);
    const before = consoleOf(w, 'c001').length;
    bootSequence(w, host(w, 'c001'), 5000);
    run(w, 5000);
    expect(consoleOf(w, 'c001')).toHaveLength(before);
    run(w, 600);
    expect(last(w, 'c001')).toBe('[conman] power on through bluebanquise-power');
  });

  it('on powers a host off back on, and the node it left down comes back after its boot', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    run(w);
    expect(host(w, 'c001').slurm!.down).toBe(true);
    power(w, ['c001'], 'on', 'jdoe');
    run(w);
    expect(hostOf(w, 'c001').power).toBe('on');
    expect(host(w, 'c001').slurm!.down).toBe(true);
    run(w, 10_000);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, reason: '' });
    expect(last(w, 'c001')).toBe('c001 login: ');
  });

  // c145's slurmd failed in the baseline: Slurm still hears nothing from it once it has booted.
  it.each([[['reset']], [['off', 'on']]] as PowerAction[][][])(
    '%j leaves a node whose slurmd fails down "Not responding" after its boot',
    (actions) => {
      const w = createWorld(NOW);
      expect(host(w, 'c145').faults.ssh_check_services).toContain('slurmd inactive (failed)');
      for (const action of actions) {
        power(w, ['c145'], action, 'jdoe');
        run(w);
      }
      run(w, 10_000);
      expect(last(w, 'c145')).toBe('c145 login: ');
      expect(host(w, 'c145').slurm).toMatchObject({ down: true, reason: 'Not responding' });
      expect(hostOf(w, 'c145').slurm).toBe('down');
    }
  );

  // A resume puts c145 back to idle without an answer from its slurmd (slurm.test.ts); the reset's
  // boot does not bring one either. Slurm's SlurmdTimeout is 300 s by default.
  it('after a resume, a reset leaves a node whose slurmd fails down "Not responding" once SlurmdTimeout has passed', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    run(w);
    power(w, ['c145'], 'reset', 'jdoe');
    run(w);
    run(w, 10_000);
    expect(last(w, 'c145')).toBe('c145 login: ');
    advance(w, NOW + 300_000 + 160);
    expect(host(w, 'c145').slurm).toMatchObject({ down: true, reason: 'Not responding' });
    expect(hostOf(w, 'c145').slurm).toBe('down');
  });

  it('brings a node back after its boot once its slurmd works again', () => {
    const w = createWorld(NOW);
    delete host(w, 'c145').faults.ssh_check_services;
    power(w, ['c145'], 'reset', 'jdoe');
    run(w);
    run(w, 10_000);
    expect(host(w, 'c145').slurm).toMatchObject({ down: false, reason: '' });
    expect(hostOf(w, 'c145').slurm).not.toMatch(/down|drain/);
  });

  it('on a host already on does nothing to its jobs and console', () => {
    const w = createWorld(NOW);
    const before = consoleOf(w, 'g042');
    const job = power(w, ['g042'], 'on', 'jdoe');
    run(w);
    expect(job).toMatchObject({ state: 'success' });
    expect(w.running.has(48107)).toBe(true);
    expect(consoleOf(w, 'g042')).toEqual(before);
  });

  it('reset kills the jobs of the node, which stays in production', () => {
    const w = createWorld(NOW);
    power(w, ['g042'], 'reset', 'jdoe');
    run(w);
    expect(w.running.has(48107)).toBe(false);
    expect(host(w, 'g042').slurm).toMatchObject({ alloc: 0, down: false });
  });

  it('stops writing the boot sequence when the host is powered off meanwhile', () => {
    const w = createWorld(NOW);
    bootSequence(w, host(w, 'c001'), 0);
    run(w, 600);
    host(w, 'c001').power = { state: 'off', detail: '' };
    const seen = consoleOf(w, 'c001').length;
    run(w, 10_000);
    expect(consoleOf(w, 'c001')).toHaveLength(seen);
  });
});

describe('boot device', () => {
  it('pxe, disk and bios do not change the power', () => {
    const w = createWorld(NOW);
    const job = power(w, ['c001', 'c212'], 'pxe', 'jdoe');
    run(w);
    expect(job).toMatchObject({ action: 'boot pxe', state: 'success' });
    expect(hostOf(w, 'c001').power).toBe('on');
    expect(hostOf(w, 'c212').power).toBe('off');
  });
});

describe('the job', () => {
  it('reports each host as the worker does: what it did, or that nothing was to do', () => {
    const w = createWorld(NOW);
    // c001 is on, c212 is off.
    const detailsOf = (action: PowerAction) => {
      const job = power(w, ['c001', 'c212'], action, 'jdoe');
      run(w);
      return [job.results.c001.detail, job.results.c212.detail];
    };
    expect(detailsOf('pxe')).toEqual(['next boot: pxe', 'next boot: pxe']);
    expect(detailsOf('disk')).toEqual(['next boot: disk', 'next boot: disk']);
    expect(detailsOf('bios')).toEqual(['next boot: bios', 'next boot: bios']);
    expect(detailsOf('on')).toEqual(['already on', 'powered on']);
    expect(detailsOf('off')).toEqual(['powered off', 'powered off']);
    expect(detailsOf('off')).toEqual(['already off', 'already off']);
    expect(detailsOf('reset')).toEqual(['reset', 'reset']);
  });

  it('a BMC error host fails the job with what the BMC answered', () => {
    const w = createWorld(NOW);
    const job = power(w, ['c001', 'c330'], 'on', 'jdoe');
    run(w);
    expect(job.state).toBe('failed');
    expect(NO_BMC).toBe('could not discover Redfish system');
    expect(job.results.c330).toEqual({ ok: false, detail: NO_BMC });
    expect(job.results.c001.ok).toBe(true);
    expect(hostOf(w, 'c330').power).toBe('bmc');
  });

  it('32 hosts run in 2 batches, 1.3 s apart', () => {
    const w = createWorld(NOW);
    const job = power(w, expand('c[001-032]'), 'pxe', 'jdoe');
    advance(w, NOW + 1299);
    expect(job).toMatchObject({ state: 'running', done: 0 });
    advance(w, NOW + 1300);
    expect(job).toMatchObject({ state: 'running', done: 16 });
    advance(w, NOW + 2599);
    expect(job.done).toBe(16);
    advance(w, NOW + 2600);
    expect(job).toMatchObject({ state: 'success', done: 32, ended: NOW + 2600 });
  });

  it('is read back from the Operation pack job JSON, with a uuid', () => {
    const w = createWorld(NOW);
    const job = power(w, ['c001', 'c002'], 'off', 'jdoe');
    expect(job.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const wire = () => serialize(w, w.now).packJobs.operation[0];
    expect(wire()).toMatchObject({
      job: job.id,
      action: 'power',
      parameter: 'off',
      hosts: 'c[001-002]',
      by: 'jdoe',
      state: 'running',
      message: 'Running bluebanquise-power',
      ended: null,
    });
    run(w);
    expect(wire()).toMatchObject({
      state: 'success',
      message: '2 hosts: all ok',
      results: {
        c001: { ok: true, detail: 'powered off' },
        c002: { ok: true, detail: 'powered off' },
      },
    });
    expect(snapshot(w).actions.find((a) => a.id === job.id)).toMatchObject({
      pack: 'operation',
      action: 'power off',
      hosts: ['c001', 'c002'],
      by: 'jdoe',
      state: 'success',
    });
  });

  it('shows no result while it runs, as the worker writes them once every host is done', () => {
    const w = createWorld(NOW);
    const job = power(w, expand('c[001-033]'), 'off', 'jdoe');
    const wire = () => serialize(w, w.now).packJobs.operation[0];
    run(w);
    expect(job).toMatchObject({ state: 'running', done: 16 });
    expect(wire().results).toEqual({});
    run(w, 2600);
    expect(job.state).toBe('success');
    expect(Object.keys(wire().results!)).toHaveLength(33);
  });

  it('says how many hosts failed, as the worker does', () => {
    const w = createWorld(NOW);
    power(w, ['c001', 'c002', 'c330'], 'on', 'jdoe');
    run(w);
    expect(serialize(w, w.now).packJobs.operation[0].message).toBe('3 hosts: 2 ok, 1 failed');
  });

  it('writes the AUDIT line of the pack API at the request', () => {
    const w = createWorld(NOW);
    const job = power(w, ['c002', 'c001'], 'off', 'jdoe');
    expect(w.journal[0]).toMatchObject({ pack: 'operation' });
    expect(w.journal[0].line).toBe(
      `AUDIT user="jdoe" pack="operation" action="power.off" hosts="c[001-002]" result="ok" job="" message="Job ${job.id}"`
    );
    expect(snapshot(w).events[0]).toMatchObject({
      src: 'operation',
      kind: 'AUDIT',
      text: `power.off: Job ${job.id}`,
      user: 'jdoe',
    });
  });

  it('refuses a host a running job holds, and writes a failed AUDIT line', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    expect(() => power(w, ['c001', 'c002'], 'on', 'jdoe')).toThrow(
      'Already in a running job, wait for its end: c001'
    );
    expect(w.journal[0].line).toContain(
      'action="power.on" hosts="c[001-002]" result="failed" job="" message="Already in a running job, wait for its end: c001"'
    );
    run(w);
    expect(() => power(w, ['c001'], 'on', 'jdoe')).not.toThrow();
  });
});

describe('the summary', () => {
  it('says why a BMC is in error', () => {
    const w = createWorld(NOW);
    expect(operationSummary(w, w.now).hosts.c330.text).toBe(
      'BMC error: could not discover Redfish system'
    );
  });
});

describe('a request the pack refuses', () => {
  const trace = (w: World) =>
    JSON.stringify([w.actions, w.journal, w.timers.length, w.hosts.map((h) => [h.power, h.slurm])]);

  it.each([
    ['an unknown action', ['c001'], 'halt', 'jdoe'],
    ['an unknown host', ['c001', 'zz9'], 'on', 'jdoe'],
    ['no host', [], 'on', 'jdoe'],
    ['no user', ['c001'], 'on', ' '],
  ])('throws for %s and changes nothing', (_, hosts, action, user) => {
    const w = createWorld(NOW);
    const before = trace(w);
    expect(() => power(w, hosts, action as 'on', user)).toThrow();
    expect(trace(w)).toBe(before);
  });
});

describe('the console', () => {
  it('starts with the conman banner and the login prompt', () => {
    const w = createWorld(NOW);
    const lines = consoleOf(w, 'c001').map((l) => l.text);
    expect(lines[0]).toContain('console of c001');
    expect(lines.at(-1)).toBe('c001 login: ');
  });

  it('shows the disk error of c017', () => {
    const w = createWorld(NOW);
    expect(consoleOf(w, 'c017').at(-1)).toMatchObject({ tone: 'err' });
    expect(last(w, 'c017')).toContain('EXT4-fs error');
  });

  it('shows c212 powered off', () => {
    const w = createWorld(NOW);
    expect(last(w, 'c212')).toBe('[conman] power off through bluebanquise-power');
  });

  it('keeps the last 400 lines of a host', () => {
    const w = createWorld(NOW);
    for (let i = 0; i < 30; i++) {
      bootSequence(w, host(w, 'c001'), 0);
      run(w, 10_000);
    }
    const lines = consoleOf(w, 'c001');
    expect(lines).toHaveLength(400);
    expect(lines.at(-1)?.text).toBe('c001 login: ');
  });

  it('is read through the console JSON of the pack', () => {
    const w = createWorld(NOW);
    const answer = consoleWire(host(w, 'c001'));
    expect(answer).toMatchObject({ reset: true, inode: expect.any(Number) });
    expect(answer.text.endsWith('c001 login: ')).toBe(true);
    expect(answer.offset).toBe(new TextEncoder().encode(answer.text).length);
  });
});

describe('upAt', () => {
  it.each([
    ['c001', 5600],
    ['g001', 6380],
  ])('a reset of %s sets upAt at the end of its boot', (name, bootMs) => {
    const w = createWorld(NOW);
    const t0 = w.now;
    power(w, [name], 'reset', 'jdoe');
    advance(w, t0 + 1300);
    expect(host(w, name).upAt).toBe(t0 + 1300 + bootMs);
  });

  it('a power on of c212 sets its upAt the same way', () => {
    const w = createWorld(NOW);
    const t0 = w.now;
    power(w, ['c212'], 'on', 'jdoe');
    advance(w, t0 + 1300);
    expect(host(w, 'c212').upAt).toBe(t0 + 1300 + 5600);
  });

  it('a power off leaves upAt as it was', () => {
    const w = createWorld(NOW);
    const before = host(w, 'c002').upAt;
    power(w, ['c002'], 'off', 'jdoe');
    run(w);
    expect(host(w, 'c002').upAt).toBe(before);
  });
});
