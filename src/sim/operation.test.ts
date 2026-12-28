import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { expand } from '../data/nodeset';
import { appendConsole, NO_CONSOLE } from '../data/normalize/console';
import type { PowerAction } from '../data/model';
import { powerPackState } from '../data/rules';
import { bootSequence, consolePush, initialConsole, NO_BMC, power } from './operation';
import { serialize } from './serialize';
import { consoleWire } from './serialize/console';
import { operationSummary } from './serialize/operation';
import { slurmState } from './slurm';
import { resume } from './slurm-actions';
import { advance, createWorld, freezeOperation, host, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const snapshot = (w: World) => readWire(serialize(w, w.now), w.now);
const hostOf = (w: World, name: string) => snapshot(w).hosts.find((h) => h.name === name)!;
// The console of a host, read whole through the console JSON of the pack.
const consoleOf = (w: World, name: string) =>
  appendConsole(NO_CONSOLE, consoleWire(host(w, name))).lines;
// The lines of a console, without the date conman puts in front of them.
const written = (w: World, name: string) =>
  consoleOf(w, name).map((l) => l.text.replace(/^[\d-]{10} [\d:]{8} /, ''));
const last = (w: World, name: string) => written(w, name).at(-1)!;
const bytes = (text: string) => new TextEncoder().encode(text).length;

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

  it('puts the jobs back in the queue and marks a node that is not drained down "Not responding"', () => {
    const w = createWorld(NOW);
    expect(w.running.has(48107)).toBe(true);
    power(w, ['g042'], 'off', 'jdoe');
    run(w);
    expect(w.running.has(48107)).toBe(false);
    expect(w.pending.at(-1)!.id).toBe(48107);
    expect(host(w, 'g042').slurm).toMatchObject({
      alloc: 0,
      jobs: [],
      down: true,
      reason: 'Not responding',
    });
    expect(slurmState(host(w, 'g042').slurm!)).toBe('down');
  });

  it('writes nothing in the console', () => {
    const w = createWorld(NOW);
    const before = consoleOf(w, 'g042');
    power(w, ['g042'], 'off', 'jdoe');
    run(w);
    expect(hostOf(w, 'g042').power).toBe('off');
    expect(consoleOf(w, 'g042')).toEqual(before);
  });

  it('keeps the drain of a node that is drained, which no longer responds', () => {
    const w = createWorld(NOW);
    power(w, ['c098'], 'off', 'jdoe');
    run(w);
    expect(host(w, 'c098').slurm).toMatchObject({
      drain: true,
      down: true,
      reason: '[mlefevre] IB link flapping, investigating : Not responding',
    });
    expect(slurmState(host(w, 'c098').slurm!)).toBe('drain');
    expect(hostOf(w, 'c098')).toMatchObject({
      slurm: 'drain',
      notResponding: true,
      slurmReason: '[mlefevre] IB link flapping, investigating',
      packs: { slurm: 'error' },
    });
  });
});

describe('power reset and on', () => {
  it('reset appends the boot sequence ending with "<host> login: "', () => {
    const w = createWorld(NOW);
    const before = consoleOf(w, 'c001');
    power(w, ['c001'], 'reset', 'jdoe');
    run(w);
    expect(consoleOf(w, 'c001')).toEqual(before);
    run(w, 1000);
    expect(last(w, 'c001')).not.toBe('c001 login: ');
    run(w, 10_000);
    const lines = written(w, 'c001');
    expect(lines.at(-1)).toBe('c001 login: ');
    expect(lines[before.length]).toBe('Supermicro AS-2125HS-TNR: BIOS initialization');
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
    expect(last(w, 'c001')).toBe('Initializing system memory: 256 GB ... OK');
  });

  it('on writes the boot alone, each line with its own date, the first 260 ms after the action', () => {
    const w = createWorld(NOW);
    const before = consoleOf(w, 'c212').length;
    advance(w, NOW + 500);
    power(w, ['c212'], 'on', 'jdoe');
    // The action runs at 09:00:01.800.
    run(w, 1300 + 259);
    expect(consoleOf(w, 'c212')).toHaveLength(before);
    run(w, 10_000);
    const lines = consoleOf(w, 'c212').map((l) => l.text);
    expect(lines[before]).toBe('2026-12-11 09:00:02 Supermicro AS-2125HS-TNR: BIOS initialization');
    // An empty line has its date too.
    expect(lines[before + 4]).toBe('2026-12-11 09:00:03 ');
    expect(lines.at(-1)).toBe('2026-12-11 09:00:06 c212 login: ');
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

  it('reset puts the jobs of the node back in the queue, and the node stays in production', () => {
    const w = createWorld(NOW);
    power(w, ['g042'], 'reset', 'jdoe');
    run(w);
    expect(w.running.has(48107)).toBe(false);
    expect(w.pending.at(-1)!.id).toBe(48107);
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

  it('writes no reason field where there is none, and nor does Supervision', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    const { operation, supervision } = serialize(w, w.now).packJobs;
    for (const job of [...operation, ...supervision]) expect(job).not.toHaveProperty('reason');
    expect(supervision).not.toEqual([]);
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
  it('starts with the notes of conman, then the banner and the login prompt of the last boot', () => {
    const w = createWorld(NOW);
    host(w, 'c001').console = initialConsole('c001', Date.UTC(2026, 11, 24, 9, 30, 33));
    expect(consoleOf(w, 'c001').map((l) => l.text)).toEqual([
      '',
      '<ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.',
      '',
      '<ConMan> Console [c001] connected to "ssh.exp" (pid 1106).',
      '2026-12-24 09:30:33 Rocky Linux 9.6 (Blue Onyx)',
      '2026-12-24 09:30:33 Kernel 5.14.0-570.17.1.el9_6.x86_64 on x86_64',
      '2026-12-24 09:30:33 ',
      '2026-12-24 09:30:33 c001 login: ',
    ]);
  });

  it('is dated from the last boot of the host', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    expect(h.console).toEqual(initialConsole('c001', h.upAt));
  });

  it('shows the disk error of c017', () => {
    const w = createWorld(NOW);
    expect(consoleOf(w, 'c017').at(-1)).toMatchObject({ tone: 'err' });
    // Three hours before the start, with the error of the host.
    expect(consoleOf(w, 'c017').at(-1)!.text).toMatch(
      /^2026-12-11 06:00:00 \[10834\.551902\] EXT4-fs error/
    );
  });

  it('leaves c212, powered off, on its login prompt', () => {
    const w = createWorld(NOW);
    expect(last(w, 'c212')).toBe('c212 login: ');
  });

  it('keeps the last 400 lines of a host', () => {
    const w = createWorld(NOW);
    for (let i = 0; i < 30; i++) {
      bootSequence(w, host(w, 'c001'), 0);
      run(w, 10_000);
    }
    expect(consoleOf(w, 'c001')).toHaveLength(400);
    expect(last(w, 'c001')).toBe('c001 login: ');
  });

  it('is read through the console JSON of the pack', () => {
    const w = createWorld(NOW);
    const answer = consoleWire(host(w, 'c001'));
    expect(answer).toMatchObject({ reset: true, inode: expect.any(Number) });
    expect(answer.text.endsWith('c001 login: ')).toBe(true);
    expect(answer.offset).toBe(bytes(answer.text));
  });
});

describe('a console read on from the last answer', () => {
  // c001 of a new world, and `push`, which writes n numbered lines in its console.
  function setup() {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    let n = 0;
    const push = (count: number) => {
      for (let i = 0; i < count; i++) consolePush(w, h, `line ${++n}`);
    };
    return { w, h, push };
  }

  it('gives nothing when nothing was written', () => {
    const { h } = setup();
    const first = consoleWire(h);
    expect(consoleWire(h, first)).toEqual({ ...first, reset: false, text: '' });
  });

  it('gives answers that make the whole text, put end to end, after a prompt left open', () => {
    const { w, h } = setup();
    let answer = consoleWire(h);
    let read = answer.text;
    expect(read.endsWith('c001 login: ')).toBe(true);
    for (const text of ['root', 'PCIe: 4 × NVIDIA H100 80GB HBM3', 'c001 login: ']) {
      consolePush(w, h, text);
      answer = consoleWire(h, answer);
      expect(answer).toMatchObject({ reset: false, text: `\n2026-12-11 09:00:00 ${text}` });
      read += answer.text;
    }
    expect(read).toBe(consoleWire(h).text);
    expect(answer.offset).toBe(bytes(read));
  });

  it('starts again for a reader the cap has left behind, and reads on for one it has not', () => {
    const { h, push } = setup();
    const before = consoleWire(h);
    push(100);
    const later = consoleWire(h);
    push(350);
    const whole = consoleWire(h);
    expect(whole.text.split('\n')).toHaveLength(400);
    // The offset counts the lines dropped too.
    expect(whole.offset).toBeGreaterThan(bytes(whole.text));
    expect(consoleWire(h, before)).toEqual(whole);

    const rest = consoleWire(h, later);
    expect(rest).toMatchObject({ offset: whole.offset, reset: false });
    const lines = rest.text.split('\n');
    expect(lines).toHaveLength(351);
    expect(lines[0]).toBe('');
    expect(lines[1]).toBe('2026-12-11 09:00:00 line 101');
    expect(lines.at(-1)).toBe('2026-12-11 09:00:00 line 450');
  });

  it('reads on after the cap has dropped a line with a character of several bytes', () => {
    const { w, h, push } = setup();
    consolePush(w, h, 'PCIe: 4 × NVIDIA H100 80GB HBM3');
    push(5);
    const at = consoleWire(h);
    expect(at.text).toContain('×');
    push(395);
    expect(h.console.filter((line) => line.includes('×'))).toEqual([]);
    const rest = consoleWire(h, at);
    expect(rest.reset).toBe(false);
    const added = Array.from({ length: 395 }, (_, i) => `\n2026-12-11 09:00:00 line ${i + 6}`);
    expect(rest.text).toBe(added.join(''));
  });

  it('starts again once the line the reader stopped at is dropped, its line feed unread', () => {
    const { h, push } = setup();
    push(1);
    const at = consoleWire(h);
    push(399);
    expect(consoleWire(h, at).reset).toBe(false);
    push(1);
    expect(consoleWire(h, at)).toEqual(consoleWire(h));
    expect(consoleWire(h).reset).toBe(true);
  });

  it('starts again for another inode, and for an offset past the end', () => {
    const { h } = setup();
    const whole = consoleWire(h);
    expect(consoleWire(h, { ...whole, inode: whole.inode + 1 })).toEqual(whole);
    expect(consoleWire(h, { ...whole, offset: whole.offset + 1 })).toEqual(whole);
  });

  it('starts again in a world made later, whose log is another one', () => {
    const { h: old } = setup();
    const w = createWorld(NOW + 60_000);
    const h = host(w, 'c001');
    // Longer than the old log: the offset alone would read on.
    consolePush(w, h, 'root');
    expect(consoleWire(h, consoleWire(old))).toEqual(consoleWire(h));
    expect(consoleWire(h).reset).toBe(true);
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
