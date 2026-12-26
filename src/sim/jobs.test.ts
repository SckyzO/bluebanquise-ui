import { describe, expect, it } from 'vitest';
import { audit, busyHosts, startJob } from './jobs';
import { advance, createWorld, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// A Slurm drain of one node that ends `ms` from now.
const slow = (w: World, name: string, ms: number) =>
  startJob(w, {
    pack: 'slurm',
    action: 'drain',
    hosts: [name],
    by: 'jdoe',
    stepMs: ms,
    parallel: 1,
    perHost: (h) => ({ ok: true, detail: `${h.inv.name} drained` }),
  });

// A Supervision write, done at the call.
const quick = (w: World, name: string) =>
  startJob(w, {
    pack: 'supervision',
    action: 'maintenance start',
    hosts: [name],
    by: 'jdoe',
    stepMs: 0,
    parallel: 1,
    perHost: () => ({ ok: true, detail: 'in maintenance' }),
  });

// A world with no job yet, and a cap of `cap` jobs.
function emptyWorld(cap: number): World {
  const w = createWorld(NOW);
  w.actions.length = 0;
  w.caps.actions = cap;
  return w;
}

describe('the jobs cap', () => {
  it('drops the oldest finished job, never a running one', () => {
    const w = emptyWorld(3);
    const running = slow(w, 'c001', 1000);
    const done = ['c002', 'c003', 'c004', 'c005'].map((name) => quick(w, name));
    expect(w.actions).toEqual([done[3], done[2], running]);
    // The pack still refuses the node it holds.
    expect(busyHosts(w, 'slurm', ['c001'])).toEqual(['c001']);
  });

  it('goes past the cap only while every job in it runs, and back to it as they end', () => {
    const w = emptyWorld(2);
    const jobs = ['c001', 'c002', 'c003'].map((name, i) => slow(w, name, 1000 * (i + 1)));
    expect(w.actions).toEqual([jobs[2], jobs[1], jobs[0]]);
    expect(busyHosts(w, 'slurm', ['c001', 'c002', 'c003'])).toEqual(['c001', 'c002', 'c003']);
    // The first one ends: the oldest finished job, past the cap.
    advance(w, NOW + 1000);
    expect(w.actions).toEqual([jobs[2], jobs[1]]);
    advance(w, NOW + 3000);
    expect(w.actions).toEqual([jobs[2], jobs[1]]);
    expect(w.actions.map((j) => j.state)).toEqual(['success', 'success']);
  });
});

describe('audit', () => {
  it('writes the AUDIT line of a refused write to the journal of its pack', () => {
    const w = createWorld(0);
    audit(w, {
      user: 'akim',
      pack: 'operation',
      action: 'POST /api/power',
      hosts: [],
      result: 'refused',
      message: 'm',
    });
    expect(w.journal[0]?.pack).toBe('operation');
    expect(w.journal[0]?.line).toBe(
      String.raw`AUDIT user="akim" pack="operation" action="POST /api/power" hosts="" result="refused" job="" message="m"`
    );
  });
});
