import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { serialize } from './serialize';
import { slurmSummary } from './serialize/slurm';
import { endJob, loseNode, schedule, spawnJob, slurmState } from './slurm';
import { power } from './operation';
import { drain, notDown, resume } from './slurm-actions';
import { STEPS } from './steps';
import { probePass } from './supervision';
import { advance, createWorld, host, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

const snapshot = (w: World) => readWire(serialize(w, w.now), w.now);
const slurmText = (w: World, name: string) => slurmSummary(w, w.now).hosts[name].text;
const slurmNodes = (w: World) => w.hosts.filter((h) => h.slurm !== null);
const utilisation = (w: World) => {
  const nodes = slurmNodes(w);
  return (
    nodes.reduce((a, h) => a + h.slurm!.alloc, 0) / nodes.reduce((a, h) => a + h.slurm!.cpus, 0)
  );
};

// Ends every job of a node, so a test starts from a node with no job.
function empty(w: World, name: string): void {
  for (const id of [...host(w, name).slurm!.jobs]) endJob(w, w.running.get(id)!);
}

// Runs the world for a while, a tick a second.
function play(w: World, seconds: number): void {
  for (let i = 0; i < seconds; i++) tick(w, w.now + 1000, STEPS);
}

// What a change to the world must leave as it was when an action is refused.
const trace = (w: World) =>
  JSON.stringify([w.actions, w.journal, w.timers.length, w.hosts.map((h) => h.slurm)]);

describe('drain', () => {
  it('stores "[jdoe] disk swap", one node every 160 ms', () => {
    const w = createWorld(NOW);
    for (const name of ['c001', 'c002']) empty(w, name);
    const job = drain(w, ['c001', 'c002'], '  disk swap ', 'jdoe');
    expect(job).toMatchObject({ pack: 'slurm', action: 'drain', by: 'jdoe', state: 'running' });

    advance(w, NOW + 160);
    expect(host(w, 'c001').slurm).toMatchObject({ drain: true, reason: '[jdoe] disk swap' });
    expect(host(w, 'c002').slurm).toMatchObject({ drain: false, reason: '' });
    expect(job.done).toBe(1);
    advance(w, NOW + 319);
    expect(job.state).toBe('running');
    advance(w, NOW + 320);
    expect(job).toMatchObject({ state: 'success', done: 2, ended: NOW + 320 });

    expect(slurmText(w, 'c002')).toBe('drained: [jdoe] disk swap');
    const seen = snapshot(w);
    expect(seen.hosts.find((h) => h.name === 'c001')).toMatchObject({
      slurm: 'drain',
      packs: { slurm: 'maintenance' },
    });
    expect(seen.actions.find((a) => a.id === job.id)).toMatchObject({
      pack: 'slurm',
      action: 'drain',
      hosts: ['c001', 'c002'],
      by: 'jdoe',
      reason: 'disk swap',
      state: 'success',
      results: { c001: { ok: true, detail: 'drained' } },
    });
  });

  it('writes the AUDIT line of the pack when it is asked', () => {
    const w = createWorld(NOW);
    const job = drain(w, ['c001', 'c002'], 'disk swap', 'jdoe');
    expect(w.journal[0]).toMatchObject({
      pack: 'slurm',
      line:
        'AUDIT user="jdoe" pack="slurm" action="drain" hosts="c[001-002]" result="ok" ' +
        `job="" message="Job ${job.id}, reason: disk swap"`,
    });
    expect(snapshot(w).events[0]).toMatchObject({
      src: 'slurm',
      kind: 'AUDIT',
      user: 'jdoe',
      text: `drain: Job ${job.id}, reason: disk swap`,
    });
  });

  it('names its jobs as the pack does, with a uuid its valid_job_id takes', () => {
    const w = createWorld(NOW);
    const ids = [drain(w, ['c001'], 'disk swap', 'jdoe').id, resume(w, ['c098'], 'jdoe').id];
    for (const id of ids) {
      // valid_job_id of lib/common.py: str(uuid.UUID(job_id)) == job_id.
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      // write_request: uuid.uuid4.
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(serialize(w, w.now).packJobs.slurm.map((j) => j.job)).toEqual(
      expect.arrayContaining(ids)
    );
  });

  it('a job draws six numbers of the world: what the world draws next stays the same', () => {
    const w = createWorld(NOW);
    const same = createWorld(NOW);
    drain(w, ['c001'], 'disk swap', 'jdoe');
    resume(w, ['c098'], 'jdoe');
    for (let i = 0; i < 2 * 6; i++) same.rand();
    expect(w.rand()).toBe(same.rand());
  });

  it('a drain reason over the drain limit, multi-line or starting with "-" is refused', () => {
    const w = createWorld(NOW);
    const before = trace(w);
    expect(() => drain(w, ['c001'], 'x'.repeat(194), 'jdoe')).toThrow(/193/);
    expect(() => drain(w, ['c001'], 'a\nb', 'jdoe')).toThrow(/one line/i);
    expect(() => drain(w, ['c001'], '-f', 'jdoe')).toThrow(/"-"/);
    expect(() => drain(w, ['c001'], '  ', 'jdoe')).toThrow(/required/i);
    expect(trace(w)).toBe(before);
    // The limit counts "[<user>] ": 193 for jdoe, 189 for mlefevre.
    expect(() => drain(w, ['c001'], 'x'.repeat(193), 'jdoe')).not.toThrow();
    expect(() => drain(w, ['c002'], 'x'.repeat(190), 'mlefevre')).toThrow(/189/);
  });

  it('refuses, and changes nothing, for a bad host or user', () => {
    const w = createWorld(NOW);
    const before = trace(w);
    expect(() => drain(w, ['io01'], 'disk swap', 'jdoe')).toThrow(/io01 is not a Slurm node/);
    expect(() => drain(w, ['c001', 'io01'], 'disk swap', 'jdoe')).toThrow(/io01/);
    expect(() => drain(w, ['nope'], 'disk swap', 'jdoe')).toThrow(/nope/);
    expect(() => drain(w, [], 'disk swap', 'jdoe')).toThrow(/host/);
    expect(() => drain(w, ['c001'], 'disk swap', ' ')).toThrow(/user/);
    expect(() => resume(w, ['io01'], 'jdoe')).toThrow(/io01 is not a Slurm node/);
    expect(trace(w)).toBe(before);
  });

  it('refuses a node held by a running job, and writes the failed AUDIT line', () => {
    const w = createWorld(NOW);
    drain(w, ['c001', 'c002'], 'disk swap', 'jdoe');
    expect(() => resume(w, ['c002', 'c003'], 'jdoe')).toThrow(
      'Already in a running job, wait for its end: c002'
    );
    expect(w.journal[0].line).toBe(
      'AUDIT user="jdoe" pack="slurm" action="resume" hosts="c[002-003]" result="failed" ' +
        'job="" message="Already in a running job, wait for its end: c002"'
    );
    expect(w.actions).toHaveLength(4);
    advance(w, NOW + 320);
    expect(() => resume(w, ['c002'], 'jdoe')).not.toThrow();
  });

  it('gives the job the message of the pack worker', () => {
    const w = createWorld(NOW);
    const one = drain(w, ['c001'], 'disk swap', 'jdoe');
    const two = drain(w, ['c002', 'c003'], 'disk swap', 'jdoe');
    const message = (id: string) => serialize(w, w.now).packJobs.slurm.find((j) => j.job === id)!;
    expect(message(two.id)).toMatchObject({ message: 'Running', hosts: 'c[002-003]' });
    advance(w, NOW + 320);
    expect(message(one.id)).toMatchObject({ message: 'c001: c001 drained', state: 'success' });
    expect(message(two.id).message).toBe('2 hosts: all done');
  });

  it('gives each node its name and "drained", with jobs on it or without', () => {
    const w = createWorld(NOW);
    const nodes = slurmNodes(w).filter((h) => !h.slurm!.drain && !h.slurm!.down);
    const busy = nodes.find((h) => h.slurm!.jobs.length > 0)!.inv.name;
    const idle = nodes.find((h) => h.slurm!.jobs.length === 0)!.inv.name;
    const job = drain(w, [busy, idle], 'disk swap', 'jdoe');
    advance(w, NOW + 320);
    expect(job.results).toEqual({
      [busy]: { ok: true, detail: `${busy} drained` },
      [idle]: { ok: true, detail: `${idle} drained` },
    });
  });

  it('gives no result of a Slurm job until it has ended', () => {
    const w = createWorld(NOW);
    const job = drain(w, ['c001', 'c002', 'c003'], 'disk swap', 'jdoe');
    const wire = () => serialize(w, w.now).packJobs.slurm.find((j) => j.job === job.id)!;
    advance(w, NOW + 160);
    expect(wire().state).toBe('running');
    expect(wire().results).toEqual({});
    advance(w, NOW + 480);
    expect(wire().results).toEqual({
      c001: { ok: true, detail: 'c001 drained' },
      c002: { ok: true, detail: 'c002 drained' },
      c003: { ok: true, detail: 'c003 drained' },
    });
  });

  it('draining while jobs run reports draining, then drained', () => {
    const w = createWorld(NOW);
    const name = slurmNodes(w).find((h) => h.slurm!.jobs.length > 0 && !h.slurm!.drain)!.inv.name;
    const node = host(w, name).slurm!;
    drain(w, [name], 'disk swap', 'jdoe');
    advance(w, NOW + 160);
    expect(slurmText(w, name)).toBe('draining: [jdoe] disk swap');
    expect(snapshot(w).hosts.find((h) => h.name === name)).toMatchObject({
      slurm: 'drain',
      draining: true,
      packs: { slurm: 'maintenance' },
    });
    for (const id of [...node.jobs]) endJob(w, w.running.get(id)!);
    expect(slurmText(w, name)).toBe('drained: [jdoe] disk swap');
    expect(snapshot(w).hosts.find((h) => h.name === name)).toMatchObject({
      slurm: 'drain',
      draining: false,
    });
  });
});

describe('the drain seeded on c[211-212]', () => {
  it('has the results the pack writes', () => {
    const w = createWorld(NOW);
    const [job] = serialize(w, w.now).packJobs.slurm;
    expect(job).toMatchObject({ action: 'drain', hosts: 'c[211-212]' });
    expect(job.results).toEqual({
      c211: { ok: true, detail: 'c211 drained' },
      c212: { ok: true, detail: 'c212 drained' },
    });
  });
});

describe('resume', () => {
  it('clears drain and down', () => {
    const w = createWorld(NOW);
    expect(slurmState(host(w, 'c145').slurm!)).toBe('down');
    expect(slurmState(host(w, 'c098').slurm!)).toBe('drain');
    const job = resume(w, ['c145', 'c098'], 'jdoe');
    advance(w, NOW + 320);
    expect(job).toMatchObject({ action: 'resume', state: 'success', reason: '' });
    expect(job.results).toEqual({
      c145: { ok: true, detail: 'c145 resumed' },
      c098: { ok: true, detail: 'c098 resumed' },
    });
    for (const name of ['c145', 'c098']) {
      expect(host(w, name).slurm).toMatchObject({ drain: false, down: false, reason: '' });
    }
    expect(w.journal[0].line).toContain(
      `action="resume" hosts="c[098,145]" result="ok" job="" message="Job ${job.id}"`
    );
  });

  it('leaves the node without an answer, and without a job, for the 10 s its slurmd takes to register', () => {
    const w = createWorld(NOW);
    const c098 = () => snapshot(w).hosts.find((h) => h.name === 'c098')!;
    resume(w, ['c098'], 'jdoe');
    advance(w, NOW + 160);
    expect(slurmText(w, 'c098')).toBe('idle* (not responding)');
    expect(c098()).toMatchObject({ slurm: 'resuming', slurmReason: '', packs: { slurm: 'error' } });

    for (let t = 1000; t <= 10_000; t += 1000) tick(w, NOW + t, STEPS);
    expect(host(w, 'c098').slurm!.jobs).toEqual([]);
    expect(c098().slurm).toBe('resuming');
    tick(w, NOW + 11_000, STEPS);
    expect(slurmText(w, 'c098')).not.toContain('*');
    expect(c098().packs.slurm).toBe('ok');
  });

  it('keeps the jobs of a node resumed while it drains, and reads as resuming too', () => {
    const w = createWorld(NOW);
    const h = slurmNodes(w).find((n) => n.slurm!.jobs.length > 0 && n.sup.maintenance === null)!;
    const { name } = h.inv;
    const jobs = [...h.slurm!.jobs];
    drain(w, [name], 'why', 'jdoe');
    advance(w, NOW + 160);
    resume(w, [name], 'jdoe');
    advance(w, NOW + 320);
    expect(slurmText(w, name)).toMatch(/^(mixed|allocated)\* \(not responding\)$/);
    expect(snapshot(w).hosts.find((x) => x.name === name)!.slurm).toBe('resuming');
    expect(h.slurm!.jobs).toEqual(jobs);
  });

  it('refuses a node in production as Slurm does, and resumes the others of the job', () => {
    const w = createWorld(NOW);
    const before = structuredClone(host(w, 'c001').slurm);
    const job = resume(w, ['c145', 'c098', 'c001'], 'jdoe');
    advance(w, NOW + 480);
    expect(job.state).toBe('failed');
    expect(job.results).toEqual({
      c145: { ok: true, detail: 'c145 resumed' },
      c098: { ok: true, detail: 'c098 resumed' },
      c001: { ok: false, detail: notDown('c001') },
    });
    expect(notDown('c001')).toBe(
      'scontrol update NodeName=c001 State=RESUME failed: slurm_update error: Invalid node state transition'
    );
    expect(serialize(w, w.now).packJobs.slurm.find((j) => j.job === job.id)!.message).toBe(
      '3 hosts: 2 done, 1 failed (c001)'
    );
    expect(host(w, 'c001').slurm).toEqual(before);
    for (const name of ['c145', 'c098']) {
      expect(host(w, name).slurm).toMatchObject({ drain: false, down: false });
    }
  });

  it('refuses a second resume of a node, idle or idle*, and leaves it as it is', () => {
    const w = createWorld(NOW);
    resume(w, ['c098', 'c145'], 'jdoe');
    advance(w, NOW + 320);
    const names = ['c098', 'c145'];
    const before = names.map((name) => structuredClone(host(w, name).slurm));
    expect(slurmText(w, 'c145')).toBe('idle* (not responding)');
    const again = resume(w, names, 'jdoe');
    advance(w, NOW + 640);
    expect(slurmText(w, 'c145')).toBe('idle* (not responding)');
    expect(again.results).toEqual({
      c098: { ok: false, detail: notDown('c098') },
      c145: { ok: false, detail: notDown('c145') },
    });
    expect(names.map((name) => host(w, name).slurm)).toEqual(before);
  });

  it('writes a null reason for a resume, as the pack does', () => {
    const w = createWorld(NOW);
    const job = resume(w, ['c098'], 'jdoe');
    expect(serialize(w, w.now).packJobs.slurm.find((j) => j.job === job.id)!.reason).toBeNull();
  });

  // c145's slurmd failed in the baseline. scontrol: RESUME gives IDLE and NoResp until slurmd
  // registers; sinfo marks such a node `*`, and slurm.conf's SlurmdTimeout (300 s by default) is
  // how long slurmctld waits for slurmd before it sets the node DOWN.
  const SLURMD_TIMEOUT = 300_000;
  const slurmHost = (w: World, name: string) =>
    serialize(w, w.now).slurmHosts.hosts.find((n) => n.host === name)!;

  it('leaves a node whose slurmd fails idle*, not responding, out of production', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    advance(w, NOW + 160);
    expect(slurmHost(w, 'c145')).toMatchObject({
      slurm_state: 'idle*',
      state: 'error',
      text: 'idle* (not responding)',
      reason: '',
    });
    expect(snapshot(w).hosts.find((h) => h.name === 'c145')).toMatchObject({
      slurm: 'resuming',
      packs: { slurm: 'error' },
    });
  });

  it('sets a node whose slurmd fails down "Not responding" once SlurmdTimeout has passed', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    advance(w, NOW + 160 + SLURMD_TIMEOUT - 1);
    expect(host(w, 'c145').slurm).toMatchObject({ down: false });
    advance(w, NOW + 160 + SLURMD_TIMEOUT);
    expect(host(w, 'c145').slurm).toMatchObject({
      down: true,
      reason: 'Not responding',
      reasonAt: NOW + 160 + SLURMD_TIMEOUT,
    });
    expect(slurmHost(w, 'c145')).toMatchObject({
      slurm_state: 'down*',
      text: 'down* (not responding): Not responding',
    });
  });

  it('starts no job on a node whose slurmd fails while it does not respond', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    for (let i = 1; i < SLURMD_TIMEOUT / 1000; i++) tick(w, NOW + i * 1000, STEPS);
    expect(host(w, 'c145').slurm).toMatchObject({ down: false, alloc: 0, jobs: [] });
    // The scheduler still places jobs elsewhere.
    expect(w.running.size).toBeGreaterThan(50);
  });

  it('keeps a node in production when its slurmd answers before SlurmdTimeout', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    advance(w, NOW + 160);
    delete host(w, 'c145').faults.ssh_check_services;
    advance(w, NOW + 160 + SLURMD_TIMEOUT);
    expect(host(w, 'c145').slurm).toMatchObject({ down: false, reason: '' });
    expect(slurmHost(w, 'c145')).toMatchObject({ slurm_state: 'idle', state: 'ok' });
  });

  it('keeps a node whose slurmd fails drained when it is drained before SlurmdTimeout', () => {
    const w = createWorld(NOW);
    resume(w, ['c145'], 'jdoe');
    advance(w, NOW + 160);
    drain(w, ['c145'], 'slurmd', 'jdoe');
    advance(w, NOW + 320);
    expect(slurmHost(w, 'c145')).toMatchObject({
      slurm_state: 'drained*',
      text: 'drained* (not responding): [jdoe] slurmd',
    });
    advance(w, NOW + 160 + SLURMD_TIMEOUT);
    expect(slurmHost(w, 'c145')).toMatchObject({
      slurm_state: 'drained*',
      drained: true,
      state: 'error',
      text: 'drained* (not responding): [jdoe] slurmd : Not responding',
    });
    const seen = snapshot(w).hosts.find((h) => h.name === 'c145');
    expect(seen).toMatchObject({
      slurm: 'drain',
      notResponding: true,
      slurmReason: '[jdoe] slurmd',
      // The end of its drain, not the loss: the wire gives seconds.
      slurmReasonAt: Math.floor((NOW + 320) / 1000) * 1000,
    });
  });

  it('keeps a node up when the wait of an older resume ends while it registers after a new one', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    play(w, 5);
    resume(w, ['c001'], 'jdoe');
    play(w, 1);
    power(w, ['c001'], 'on', 'jdoe');
    play(w, 60);
    drain(w, ['c001'], 'check', 'jdoe');
    // 5 s before the first resume has waited for SlurmdTimeout.
    play(w, SLURMD_TIMEOUT / 1000 - 66);
    resume(w, ['c001'], 'jdoe');
    play(w, 1);
    expect(host(w, 'c001').slurm).toMatchObject({ drain: false, down: false });
    play(w, 20);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, reason: '' });
    expect(slurmHost(w, 'c001').state).toBe('ok');
  });

  it('brings back a node whose host is powered off, then on, as soon as it is resumed', () => {
    const w = createWorld(NOW);
    drain(w, ['c001'], 'check', 'jdoe');
    play(w, 2);
    resume(w, ['c001'], 'jdoe');
    power(w, ['c001'], 'off', 'jdoe');
    play(w, 2);
    expect(host(w, 'c001').slurm).toMatchObject({ down: true, reason: 'Not responding' });
    power(w, ['c001'], 'on', 'jdoe');
    play(w, 60);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, reason: '' });
    expect(slurmHost(w, 'c001').state).toBe('ok');
  });

  // A host powered off has no slurmd to answer either: a resume gives it IDLE and NoResp, as it
  // does c145. The power off is an Operation job, done 1.3 s after it is asked.
  const resumedOff = (name: string) => {
    const w = createWorld(NOW);
    power(w, [name], 'off', 'jdoe');
    advance(w, NOW + 1300);
    resume(w, [name], 'jdoe');
    advance(w, NOW + 1300 + 160);
    return w;
  };

  it('leaves a powered-off node idle*, not responding, out of production', () => {
    const w = resumedOff('c001');
    expect(host(w, 'c001').slurm).toMatchObject({ drain: false, down: false, reason: '' });
    expect(slurmHost(w, 'c001')).toMatchObject({
      slurm_state: 'idle*',
      state: 'error',
      text: 'idle* (not responding)',
      reason: '',
    });
    expect(snapshot(w).hosts.find((h) => h.name === 'c001')).toMatchObject({
      power: 'off',
      slurm: 'resuming',
      packs: { slurm: 'error' },
    });
  });

  it('sets a powered-off node down "Not responding" once SlurmdTimeout has passed', () => {
    const w = resumedOff('c001');
    const resumed = w.now;
    advance(w, resumed + SLURMD_TIMEOUT - 1);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false });
    advance(w, resumed + SLURMD_TIMEOUT);
    expect(host(w, 'c001').slurm).toMatchObject({
      down: true,
      reason: 'Not responding',
      reasonAt: resumed + SLURMD_TIMEOUT,
    });
    expect(slurmHost(w, 'c001')).toMatchObject({
      slurm_state: 'down*',
      text: 'down* (not responding): Not responding',
    });
  });

  it('keeps a powered-off node in production when it is powered on before SlurmdTimeout', () => {
    const w = resumedOff('c001');
    const resumed = w.now;
    power(w, ['c001'], 'on', 'jdoe');
    advance(w, resumed + SLURMD_TIMEOUT);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, reason: '' });
    expect(slurmHost(w, 'c001').state).toBe('ok');
    expect(slurmHost(w, 'c001').slurm_state).not.toContain('*');
  });
});

describe('a node whose host boots', () => {
  const slurmHost = (w: World, name: string) =>
    serialize(w, w.now).slurmHosts.hosts.find((n) => n.host === name)!;

  // A reset is an Operation job, done 1.3 s after it is asked; the boot ends at the host's upAt.
  // The node stays in production: a reset does not take it down.
  const resetNode = (name: string) => {
    const w = createWorld(NOW);
    empty(w, name);
    power(w, [name], 'reset', 'jdoe');
    advance(w, NOW + 1300);
    expect(w.now).toBeLessThan(host(w, name).upAt);
    return w;
  };

  it('is idle*, not responding, until its boot ends', () => {
    const w = resetNode('c001');
    expect(host(w, 'c001').slurm).toMatchObject({ drain: false, down: false });
    expect(slurmHost(w, 'c001')).toMatchObject({
      slurm_state: 'idle*',
      state: 'error',
      text: 'idle* (not responding)',
    });
    advance(w, host(w, 'c001').upAt);
    expect(slurmHost(w, 'c001')).toMatchObject({ slurm_state: 'idle', state: 'ok', text: 'idle' });
  });

  it('takes no job until its boot ends', () => {
    const w = resetNode('c001');
    // Every other CPU node drained: c001 is the only node a CPU job could take.
    for (const h of w.hosts) {
      if (h.group.partition === 'cpu' && h.inv.name !== 'c001') h.slurm!.drain = true;
    }
    const request = {
      id: 1,
      name: 'wrf_run',
      user: 'jdoe',
      account: 'climate',
      partition: 'cpu' as const,
      nodeCount: 1,
      perNode: 128,
      shared: false,
      submit: NOW,
      reason: 'None',
    };
    expect(spawnJob(w, request, w.now)).toBeNull();
    advance(w, host(w, 'c001').upAt);
    expect(spawnJob(w, request, w.now)?.nodes).toEqual(['c001']);
  });
});

describe('the scheduler', () => {
  it('starts the demo about 80% allocated, with a queue and the pinned job', () => {
    const w = createWorld(NOW);
    expect(utilisation(w)).toBeGreaterThanOrEqual(0.78);
    expect(utilisation(w)).toBeLessThanOrEqual(0.82);
    const seen = snapshot(w);
    expect(seen.jobs.running).toHaveLength(w.running.size);
    expect(seen.jobs.running.find((j) => j.id === 48107)).toMatchObject({ nodes: 'g042' });
    expect(seen.jobs.pending.length).toBeGreaterThan(20);
    expect(slurmText(w, 'c017')).toBe('drained: [supervision] ssh_check_dmesg_errors');
  });

  it('allocation stays within 0.70–0.85 over 600 ticks, and matches the running jobs', () => {
    const w = createWorld(NOW);
    let low = 1;
    let high = 0;
    for (let i = 1; i <= 600; i++) {
      tick(w, NOW + i * 1000, STEPS);
      low = Math.min(low, utilisation(w));
      high = Math.max(high, utilisation(w));
    }
    expect(low).toBeGreaterThanOrEqual(0.7);
    expect(high).toBeLessThanOrEqual(0.82);
    const running = [...w.running.values()];
    expect(running.reduce((a, j) => a + j.cpus, 0)).toBe(
      slurmNodes(w).reduce((a, h) => a + h.slurm!.alloc, 0)
    );
    for (const h of slurmNodes(w)) {
      expect(h.slurm!.jobs.every((id) => w.running.get(id)!.nodes.includes(h.inv.name))).toBe(true);
    }
    expect(w.running.has(48107)).toBe(true);
    expect(w.pending.length).toBeLessThan(150);
  });

  // Three hours of the whole cluster: 4.4 s on one capped core, past Vitest's 5 s under load.
  it('stays about 80% allocated for 3 hours, with a queue that is never empty and bounded', () => {
    const w = createWorld(NOW);
    const alloc: number[] = [];
    const queue: number[] = [];
    for (let i = 1; i <= 3 * 3600; i++) {
      tick(w, NOW + i * 1000, STEPS);
      if (i > 600 && i % 60 === 0) {
        alloc.push(utilisation(w));
        queue.push(w.pending.length);
      }
    }
    expect(Math.min(...alloc)).toBeGreaterThanOrEqual(0.7);
    expect(Math.max(...alloc)).toBeLessThanOrEqual(0.82);
    expect(Math.min(...queue)).toBeGreaterThan(0);
    // 30 jobs wait (24 CPU, 6 GPU); a tick in ten adds one more while both queues are full.
    expect(Math.max(...queue)).toBeLessThanOrEqual(60);
    expect(w.running.has(48107)).toBe(true);
  }, 30_000);

  // The jobs of the GPU nodes wait at the head of the queue, more of them than the scheduler looks at.
  it.each([
    ['every GPU node', 0],
    ['every GPU node but one', 1],
  ])('keeps the CPU nodes busy with %s off', (_, left) => {
    const w = createWorld(NOW);
    const nodes = (partition: string) =>
      slurmNodes(w).filter((h) => h.group.partition === partition);
    const busy = () =>
      nodes('cpu').reduce((a, h) => a + h.slurm!.alloc, 0) /
      nodes('cpu').reduce((a, h) => a + h.slurm!.cpus, 0);
    const before = busy();
    const off = nodes('gpu').slice(left);
    power(
      w,
      off.map((h) => h.inv.name),
      'off',
      'jdoe'
    );
    play(w, 15 * 60);
    expect(off.every((h) => h.slurm!.alloc === 0)).toBe(true);
    expect(w.pending.filter((p) => p.partition === 'gpu').length).toBeGreaterThan(12);
    expect(busy()).toBeGreaterThan(before - 0.05);
  });

  it('a node that is drained, down, off or in maintenance gets no new job', () => {
    const w = createWorld(NOW);
    const barred = ['c001', 'c002', 'c003', 'c004'];
    for (const name of barred) empty(w, name);
    host(w, 'c001').slurm!.drain = true;
    host(w, 'c002').slurm!.down = true;
    host(w, 'c003').power = { state: 'off', detail: '' };
    host(w, 'c004').sup.maintenance = { since: NOW, by: 'jdoe', reason: 'DIMM' };
    for (let i = 1; i <= 400; i++) tick(w, NOW + i * 1000, STEPS);
    for (const name of barred) {
      expect(host(w, name).slurm).toMatchObject({ alloc: 0, jobs: [] });
    }
    // The scheduler still places jobs elsewhere.
    expect(w.running.size).toBeGreaterThan(50);
  });

  // The one CPU job a node can be offered: every other CPU node drained, the node emptied.
  const onlyTaker = (w: World, name: string) => {
    empty(w, name);
    for (const h of w.hosts) {
      if (h.group.partition === 'cpu' && h.inv.name !== name) h.slurm!.drain = true;
    }
    return spawnJob(
      w,
      {
        id: 1,
        name: 'wrf_run',
        user: 'jdoe',
        account: 'climate',
        partition: 'cpu',
        nodeCount: 1,
        perNode: 128,
        shared: false,
        submit: NOW,
        reason: 'None',
      },
      NOW
    );
  };

  // c330's BMC does not answer at load ("could not discover Redfish system"), yet the host runs and
  // its slurmd answers: Slurm schedules on it, the BMC plays no part.
  it('gives a new job to a node whose host runs while its BMC does not answer', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c330').power.state).toBe('bmc');
    expect(onlyTaker(w, 'c330')?.nodes).toEqual(['c330']);
  });

  // A rack node resumed before its power returns: in production for Slurm, its BMC mute too, but
  // its host does not run.
  it('gives no job to a node in production whose host lost its power', () => {
    const w = createWorld(NOW);
    host(w, 'c005').power = { state: 'bmc', detail: 'rack power lost', lost: true };
    expect(host(w, 'c005').slurm).toMatchObject({ drain: false, down: false });
    expect(onlyTaker(w, 'c005')).toBeNull();
  });

  it('never ends a pinned job, and is the same for the same seed', () => {
    const run = () => {
      const w = createWorld(NOW);
      for (let i = 1; i <= 1200; i++) tick(w, NOW + i * 1000, STEPS);
      return w;
    };
    const a = run();
    expect(a.running.has(48107)).toBe(true);
    expect(JSON.stringify(snapshot(run()).jobs)).toBe(JSON.stringify(snapshot(a).jobs));
    expect(snapshot(a).jobs.running.length).toBeGreaterThan(0);
  });

  it('keeps a spawned job on its nodes only', () => {
    const w = createWorld(NOW);
    const job = spawnJob(
      w,
      {
        id: 1,
        name: 'wrf_run',
        user: 'jdoe',
        account: 'climate',
        partition: 'cpu',
        nodeCount: 2,
        perNode: 128,
        shared: false,
        submit: NOW,
        reason: 'None',
      },
      NOW
    );
    expect(job).not.toBeNull();
    expect(job!.nodes).toHaveLength(2);
    expect(job!.cpus).toBe(256);
    for (const name of job!.nodes) expect(host(w, name).slurm!.alloc).toBe(128);
  });
});

describe('an on_fail drain', () => {
  it('lets the jobs of the node end and gives it no new one, as a drain does', () => {
    const w = createWorld(NOW);
    const h = slurmNodes(w).find(
      (n) => n.slurm!.jobs.length >= 2 && n.sup.maintenance === null && !n.slurm!.drain
    )!;
    const { name } = h.inv;
    const { alloc, gpuAlloc } = h.slurm!;
    const ids = [...h.slurm!.jobs];
    const queue = w.pending.map((p) => p.id);
    h.faults = { ssh_check_services: 'slurmd inactive (failed)' };
    probePass(w, h, NOW);
    advance(w, NOW + 1600);

    expect(h.slurm).toMatchObject({
      drain: true,
      reason: '[supervision] ssh_check_services',
      jobs: ids,
      alloc,
      gpuAlloc,
    });
    expect(w.pending.map((p) => p.id)).toEqual(queue);
    expect(slurmText(w, name)).toBe('draining* (not responding): [supervision] ssh_check_services');

    endJob(w, w.running.get(ids[0])!);
    for (let i = 1; i <= 120; i++) tick(w, NOW + i * 1000, STEPS);
    expect(ids).toEqual(expect.arrayContaining(h.slurm!.jobs));
    for (const id of [...h.slurm!.jobs]) endJob(w, w.running.get(id)!);
    expect(slurmText(w, name)).toBe('drained* (not responding): [supervision] ssh_check_services');
  });
});

// Slurm's rule (slurm.conf JobRequeue, 1 by default; sbatch --requeue): a batch job whose node fails
// goes back in the queue with its id, as if submitted at that time, and may start again once its
// begin time has come, 121 s later (batch_requeue_fini in slurmctld).
describe('a job whose node fails', () => {
  const REQUEUE = 121_000;
  const jobOf = (w: World, id: number) =>
    serialize(w, w.now).jobs.jobs.find((j) => j.job_id === id);

  it('goes back in the queue with its id, at the end, submitted now', () => {
    const w = createWorld(NOW);
    const before = jobOf(w, 48107)!;
    const queue = w.pending.map((p) => p.id);
    advance(w, NOW + 5000);
    loseNode(w, host(w, 'g042'));

    expect(w.running.has(48107)).toBe(false);
    expect(w.pending.map((p) => p.id)).toEqual([...queue, 48107]);
    expect(jobOf(w, 48107)).toEqual({
      ...before,
      nodes: '',
      job_state: ['PENDING'],
      // Slurm gives the begin time as the start expected, while it is to come.
      start_time: { set: true, infinite: false, number: (NOW + 5000 + REQUEUE) / 1000 },
      submit_time: { set: true, infinite: false, number: (NOW + 5000) / 1000 },
      state_reason: 'BeginTime',
    });
  });

  it('leaves its other nodes too: the whole allocation ends', () => {
    const w = createWorld(NOW);
    const job = [...w.running.values()].find((j) => j.nodes.length >= 2)!;
    loseNode(w, host(w, job.nodes[0]));
    for (const name of job.nodes) {
      expect(host(w, name).slurm).toMatchObject({ alloc: 0, jobs: [] });
    }
    expect(host(w, job.nodes[1]).slurm!.down).toBe(false);
    expect(w.pending.filter((p) => p.id === job.id)).toEqual([
      expect.objectContaining({ nodeCount: job.nodes.length, perNode: job.per, shared: false }),
    ]);
  });

  it('asks again for a part of a node when it shared one', () => {
    const w = createWorld(NOW);
    const job = [...w.running.values()].find((j) => j.per < host(w, j.nodes[0]).slurm!.cpus)!;
    loseNode(w, host(w, job.nodes[0]));
    expect(w.pending.find((p) => p.id === job.id)).toMatchObject({
      nodeCount: 1,
      perNode: job.per,
      shared: true,
    });
  });

  it('waits for its begin time, then for its turn, and starts again', () => {
    const w = createWorld(NOW);
    loseNode(w, host(w, 'g042'));
    // Alone in the queue, with idle GPU nodes: only the begin time holds it back.
    const only = () => (w.pending = w.pending.filter((p) => p.id === 48107));
    for (const h of slurmNodes(w)) if (h.group.partition === 'gpu') empty(w, h.inv.name);
    only();
    advance(w, NOW + REQUEUE - 1000);
    schedule(w, w.now);
    expect(w.running.has(48107)).toBe(false);

    only();
    advance(w, NOW + REQUEUE);
    expect(jobOf(w, 48107)).toMatchObject({
      start_time: { number: 0 },
      state_reason: 'Priority',
    });
    schedule(w, w.now);
    expect(w.running.get(48107)).toMatchObject({ start: NOW + REQUEUE, submit: NOW });
    expect(w.running.get(48107)!.nodes).not.toContain('g042');
  });

  it('does not hold back the jobs behind it before its begin time', () => {
    const w = createWorld(NOW);
    const gone = new Set<number>();
    // More CPU jobs than the scheduler looks at, all at the head of the queue.
    while (gone.size < 20) {
      const job = [...w.running.values()].find((j) => j.partition === 'cpu')!;
      gone.add(job.id);
      loseNode(w, host(w, job.nodes[0]));
    }
    w.pending.sort((a, b) => Number(gone.has(b.id)) - Number(gone.has(a.id)));
    const running = new Set(w.running.keys());
    for (let i = 1; i <= 30; i++) schedule(w, NOW + i * 1000);
    const started = [...w.running.values()].filter(
      (j) => j.partition === 'cpu' && !running.has(j.id)
    );
    expect(started.length).toBeGreaterThan(0);
    expect(started.some((j) => gone.has(j.id))).toBe(false);
  });
});

describe('the time of the reason', () => {
  const reasonAt = (w: World, name: string) =>
    snapshot(w).hosts.find((h) => h.name === name)!.slurmReasonAt;
  // The wire gives seconds.
  const sec = (ms: number) => Math.floor(ms / 1000) * 1000;

  it('is in the past for the baseline drains and the down node, and none for a node in production', () => {
    const w = createWorld(NOW);
    for (const name of ['c017', 'c098', 'c211', 'c212', 'g013', 'c145']) {
      const at = reasonAt(w, name);
      expect(at, name).not.toBeNull();
      expect(at!, name).toBeLessThan(NOW);
    }
    expect(reasonAt(w, 'c001')).toBeNull();
  });

  it('is the time of a user drain, node by node', () => {
    const w = createWorld(NOW);
    empty(w, 'c001');
    empty(w, 'c002');
    drain(w, ['c001', 'c002'], 'disk swap', 'jdoe');
    advance(w, NOW + 160);
    expect(reasonAt(w, 'c001')).toBe(sec(NOW + 160));
    expect(reasonAt(w, 'c002')).toBeNull();
    advance(w, NOW + 320);
    expect(reasonAt(w, 'c002')).toBe(sec(NOW + 320));
  });

  it('is the time of an on_fail drain, which overwrites the reason of a drained node', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c098');
    const before = reasonAt(w, 'c098');
    h.faults = { ssh_check_services: 'slurmd inactive (failed)' };
    probePass(w, h, NOW);
    advance(w, NOW + 1600);
    expect(h.slurm!.reason).toBe('[supervision] ssh_check_services');
    expect(reasonAt(w, 'c098')).toBeGreaterThan(before!);
    expect(reasonAt(w, 'c098')).toBe(sec(h.slurm!.reasonAt!));
  });

  it('is the one of the last loss of a drained node, whose reason says once that it was lost', () => {
    const w = createWorld(NOW);
    drain(w, ['c001'], 'disk swap', 'jdoe');
    play(w, 2);
    const lost: number[] = [];
    for (let i = 0; i < 2; i++) {
      power(w, ['c001'], 'off', 'jdoe');
      play(w, 5);
      expect(host(w, 'c001').slurm!.reason).toBe('[jdoe] disk swap : Not responding');
      lost.push(host(w, 'c001').slurm!.reasonAt!);
      power(w, ['c001'], 'on', 'jdoe');
      play(w, 60);
    }
    expect(lost[1]).toBeGreaterThan(lost[0]!);
    expect(slurmText(w, 'c001')).toBe('drained: [jdoe] disk swap : Not responding');
  });

  it('is the time a host lost its power, "Not responding", and ends when it answers again', () => {
    const w = createWorld(NOW);
    power(w, ['c001'], 'off', 'jdoe');
    advance(w, NOW + 1300);
    expect(host(w, 'c001').slurm).toMatchObject({ down: true, reason: 'Not responding' });
    expect(reasonAt(w, 'c001')).toBe(sec(host(w, 'c001').slurm!.reasonAt!));
    expect(reasonAt(w, 'c001')).not.toBeNull();
    power(w, ['c001'], 'on', 'jdoe');
    advance(w, w.now + 1300 + 10_000);
    expect(host(w, 'c001').slurm).toMatchObject({ down: false, reason: '', reasonAt: null });
    expect(reasonAt(w, 'c001')).toBeNull();
  });

  it('stays the one of the drain for BBUI when the node is lost, then answers again', () => {
    const w = createWorld(NOW);
    empty(w, 'c001');
    drain(w, ['c001'], 'disk swap', 'jdoe');
    advance(w, NOW + 160);
    const at = reasonAt(w, 'c001');
    power(w, ['c001'], 'off', 'jdoe');
    advance(w, NOW + 10_000);
    const node = () => serialize(w, w.now).slurmHosts.hosts.find((n) => n.host === 'c001')!;
    expect(node().text).toBe('drained* (not responding): [jdoe] disk swap : Not responding');
    // Slurm's own time is the one of the loss.
    expect(host(w, 'c001').slurm!.reasonAt).toBe(NOW + 160 + 1300);
    expect(reasonAt(w, 'c001')).toBe(at);
    power(w, ['c001'], 'on', 'jdoe');
    advance(w, w.now + 1300 + 10_000);
    expect(node()).toMatchObject({
      slurm_state: 'drained',
      state: 'maintenance',
      text: 'drained: [jdoe] disk swap : Not responding',
    });
    expect(reasonAt(w, 'c001')).toBe(at);
    expect(snapshot(w).hosts.find((h) => h.name === 'c001')).toMatchObject({
      slurm: 'drain',
      notResponding: false,
      slurmReason: '[jdoe] disk swap',
    });
  });

  it('ends with a resume', () => {
    const w = createWorld(NOW);
    expect(reasonAt(w, 'c098')).not.toBeNull();
    resume(w, ['c098'], 'jdoe');
    advance(w, NOW + 160);
    expect(reasonAt(w, 'c098')).toBeNull();
  });

  it('is serialized as sinfo writes it, empty with no reason', () => {
    const w = createWorld(NOW);
    const nodes = serialize(w, NOW).slurmHosts.hosts;
    expect(nodes.find((n) => n.host === 'c001')).toMatchObject({ reason: '', reason_time: '' });
    expect(nodes.find((n) => n.host === 'c211')!.reason_time).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/
    );
  });
});

describe('GPU allocation', () => {
  const request = (partition: 'cpu' | 'gpu', perNode: number, shared: boolean) => ({
    id: 9001,
    name: 'gpu_run',
    user: 'jdoe',
    account: 'ai-lab',
    partition,
    nodeCount: 1,
    perNode,
    shared,
    submit: NOW,
    reason: 'None',
  });
  const emptyAll = (w: World) => {
    for (const h of slurmNodes(w)) empty(w, h.inv.name);
  };

  it.each([
    [24, 1],
    [48, 2],
    [96, 4],
  ])('a job of %i CPUs on a GPU node takes %i GPUs', (per, gpus) => {
    const w = createWorld(NOW);
    emptyAll(w);
    const job = spawnJob(w, request('gpu', per, per < 96), NOW)!;
    const node = host(w, job.nodes[0]).slurm!;
    expect(node.gpus).toBe(4);
    expect(node.gpuAlloc).toBe(gpus);
  });

  it('gives the GPUs back when the job ends', () => {
    const w = createWorld(NOW);
    emptyAll(w);
    const a = spawnJob(w, request('gpu', 24, true), NOW)!;
    const node = host(w, a.nodes[0]).slurm!;
    const b = spawnJob(w, { ...request('gpu', 48, true), id: 9002 }, NOW)!;
    expect(b.nodes[0]).toBe(a.nodes[0]);
    expect(node.gpuAlloc).toBe(3);
    endJob(w, a);
    expect(node.gpuAlloc).toBe(2);
    endJob(w, b);
    expect(node.gpuAlloc).toBe(0);
    expect(node.alloc).toBe(0);
  });

  it('never gives a node more GPUs than it has', () => {
    const w = createWorld(NOW);
    emptyAll(w);
    const a = spawnJob(w, request('gpu', 30, true), NOW)!;
    for (const id of [9002, 9003]) spawnJob(w, { ...request('gpu', 30, true), id }, NOW);
    const node = host(w, a.nodes[0]).slurm!;
    expect(node.alloc).toBe(90);
    expect(node.gpuAlloc).toBe(4);
    for (const job of [...w.running.values()]) if (job.nodes[0] === a.nodes[0]) endJob(w, job);
    expect(node.gpuAlloc).toBe(0);
  });

  it('keeps gpuAlloc at 0 once every job of the cluster has ended', () => {
    const w = createWorld(NOW);
    for (const h of slurmNodes(w)) expect(h.slurm!.gpuAlloc).toBeLessThanOrEqual(h.slurm!.gpus);
    emptyAll(w);
    expect(slurmNodes(w).every((h) => h.slurm!.gpuAlloc === 0)).toBe(true);
  });

  it('leaves a CPU node with no GPU', () => {
    const w = createWorld(NOW);
    emptyAll(w);
    const job = spawnJob(w, request('cpu', 64, true), NOW)!;
    expect(host(w, job.nodes[0]).slurm).toMatchObject({ gpus: 0, gpuAlloc: 0 });
    expect(
      slurmNodes(w)
        .filter((h) => h.group.partition === 'cpu')
        .every((h) => h.slurm!.gpus === 0 && h.slurm!.gpuAlloc === 0)
    ).toBe(true);
  });
});
