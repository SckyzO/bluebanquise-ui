import { describe, expect, it } from 'vitest';
import { readWire } from '../data/fixtures/snapshot';
import { serialize } from './serialize';
import { STEPS } from './steps';
import { after, advance, createWorld, DEFAULT_SEED, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

/** Ticks once a second from the world clock; returns the time of the last tick. */
function run(w: World, ticks: number): number {
  let now = w.now;
  for (let i = 0; i < ticks; i++) {
    now += 1000;
    tick(w, now, STEPS);
  }
  return now;
}

const snapshot = (w: World, now: number) => readWire(serialize(w, now), now);
const host = (w: World, now: number, name: string) =>
  snapshot(w, now).hosts.find((h) => h.name === name)!;
const summary = (w: World, now: number, pack: string) =>
  serialize(w, now).summaries.find((s) => s.pack === pack)!;

describe('world', () => {
  it('same seed, same world after 60 ticks', () => {
    const a = createWorld(NOW);
    const b = createWorld(NOW);
    const now = run(a, 60);
    run(b, 60);
    expect(snapshot(a, now)).toEqual(snapshot(b, now));
    expect(serialize(a, now)).toEqual(serialize(b, now));
    expect(a.events).toEqual(b.events);
    expect(a.actions).toEqual(b.actions);
  });

  it('is the medium cluster unless told', () => {
    const plain = (w: World) => ({ ...w, rand: null, timers: null });
    const w = createWorld(NOW);
    expect(w.site.size).toBe('medium');
    expect(plain(w)).toEqual(plain(createWorld(NOW, DEFAULT_SEED, 'medium')));
  });

  it('another seed gives another world', () => {
    expect(serialize(createWorld(NOW, 1), NOW)).not.toEqual(serialize(createWorld(NOW), NOW));
  });

  it('exposes the memory caps', () => {
    expect(createWorld(NOW).caps).toEqual({
      logs: 2000,
      events: 400,
      actions: 60,
      console: 400,
      notifications: 40,
      store: 500,
    });
  });
});

describe('baseline', () => {
  const w = createWorld(NOW);
  const at = (name: string) => host(w, NOW, name);

  it('c017: latched error, drained by on_fail, the error hidden under the drain', () => {
    expect(at('c017')).toMatchObject({
      latched: true,
      slurm: 'drain',
      packs: { supervision: 'error', slurm: 'maintenance' },
      fed: 'maintenance',
      hiddenError: true,
    });
    expect(summary(w, NOW, 'slurm').hosts.c017.text).toBe(
      'drained: supervision: ssh_check_dmesg_errors'
    );
  });

  it('io07: latched SMART error, not a Slurm node', () => {
    expect(at('io07')).toMatchObject({ latched: true, slurm: null, fed: 'error' });
    expect(summary(w, NOW, 'supervision').hosts.io07.text).toBe('failed: ssh_check_disk_smart');
  });

  it('c145: Slurm node down', () => {
    expect(at('c145')).toMatchObject({ slurm: 'down', packs: { slurm: 'error' }, fed: 'error' });
  });

  it('c330: a BMC that does not answer is an Operation error', () => {
    expect(at('c330')).toMatchObject({ power: 'bmc', packs: { operation: 'error' } });
  });

  it('c211 and c212: maintenance and drained by the same person, for the same reason', () => {
    for (const name of ['c211', 'c212']) {
      expect(at(name)).toMatchObject({
        slurm: 'drain',
        slurmReason: '[jdoe] DIMM B2 swap',
        packs: { supervision: 'maintenance' },
        fed: 'maintenance',
      });
    }
    expect(at('c212').slurmReasonAt).toBe(at('c211').slurmReasonAt);
  });

  it('c211 is on, and answers Slurm', () => {
    expect(at('c211')).toMatchObject({
      power: 'on',
      notResponding: false,
      packs: { slurm: 'maintenance' },
      hiddenError: false,
    });
    expect(summary(w, NOW, 'slurm').hosts.c211.text).toBe('drained: [jdoe] DIMM B2 swap');
  });

  it('c212 is off, ok for Operation, and an error for the Slurm pack, which no longer hears it', () => {
    expect(at('c212')).toMatchObject({
      power: 'off',
      notResponding: true,
      packs: { operation: 'ok', slurm: 'error' },
      hiddenError: true,
    });
    expect(summary(w, NOW, 'slurm').hosts.c212.text).toBe(
      'drained* (not responding): [jdoe] DIMM B2 swap : Not responding'
    );
  });

  it('g013: maintenance', () => {
    expect(at('g013')).toMatchObject({ packs: { supervision: 'maintenance' }, slurm: 'drain' });
  });

  it('c098: drained by an admin, Supervision ok', () => {
    expect(at('c098')).toMatchObject({
      slurm: 'drain',
      packs: { supervision: 'ok' },
      latched: false,
    });
  });

  it('c301 to c303: never probed', () => {
    for (const name of ['c301', 'c302', 'c303']) {
      expect(at(name).packs.supervision).toBe('unknown');
      expect(summary(w, NOW, 'supervision').hosts[name]).toMatchObject({
        text: 'never probed',
        as_of: NOW / 1000,
      });
    }
  });

  it('g042 runs the pinned job 48107', () => {
    expect(w.running.get(48107)).toMatchObject({ pinned: true, nodes: ['g042'] });
    expect(snapshot(w, NOW).jobs.running).toContainEqual(
      expect.objectContaining({ id: 48107, nodes: 'g042', name: 'train_llm' })
    );
    expect(at('g042').slurm).toBe('alloc');
  });

  it('a healthy host is ok everywhere', () => {
    expect(at('c001')).toMatchObject({
      packs: { supervision: 'ok', operation: 'ok', slurm: 'ok' },
      fed: 'ok',
      power: 'on',
      slurm: 'idle',
    });
  });

  it('starts with alerts, a silence and the last two minutes of logs', () => {
    const wire = serialize(w, NOW);
    expect(wire.alerts.length).toBeGreaterThan(0);
    expect(wire.silences).toHaveLength(1);
    expect(wire.pending.data.alerts.some((a) => a.state === 'pending')).toBe(true);
    expect(w.logs.length).toBeGreaterThan(0);
  });

  it('its jobs are named as the packs name theirs: uuid.uuid4', () => {
    expect(w.actions.map((j) => [j.pack, j.action])).toEqual([
      ['operation', 'power off'],
      ['slurm', 'drain'],
      ['supervision', 'probe'],
    ]);
    for (const { id } of w.actions) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('scheduler', () => {
  it('runs what is due in time order, with the world clock at the due time', () => {
    const w = createWorld(NOW);
    const seen: string[] = [];
    after(w, 1600, (x) => seen.push(`b@${x.now - NOW}`));
    after(w, 160, (x) => seen.push(`a@${x.now - NOW}`));
    after(w, 1600, (x) => seen.push(`c@${x.now - NOW}`));
    advance(w, NOW + 1000);
    expect(seen).toEqual(['a@160']);
    expect(w.now).toBe(NOW + 1000);
    tick(w, NOW + 2000, STEPS);
    expect(seen).toEqual(['a@160', 'b@1600', 'c@1600']);
    expect(w.now).toBe(NOW + 2000);
  });

  it('runs a timer scheduled by a timer when it is due in the same advance', () => {
    const w = createWorld(NOW);
    const seen: number[] = [];
    after(w, 100, (x) => after(x, 100, (y) => seen.push(y.now - NOW)));
    advance(w, NOW + 500);
    expect(seen).toEqual([200]);
  });

  it('never moves the clock back', () => {
    const w = createWorld(NOW);
    advance(w, NOW + 5000);
    advance(w, NOW + 1000);
    expect(w.now).toBe(NOW + 5000);
  });

  it('refuses a negative delay', () => {
    expect(() => after(createWorld(NOW), -1, () => {})).toThrow(RangeError);
  });
});

describe('pack data', () => {
  it('Slurm is read every 30 s and Operation every 60 s', () => {
    const w = createWorld(NOW);
    const slurmBefore = summary(w, NOW, 'slurm').as_of;
    const operationBefore = summary(w, NOW, 'operation').as_of;
    expect(summary(w, NOW, 'slurm').refresh).toBe(30);
    expect(summary(w, NOW, 'operation').refresh).toBe(60);
    expect(summary(w, NOW, 'supervision').refresh).toBe(1800);

    // The baseline data is 9 s old for Slurm and 21 s old for Operation.
    const now = run(w, 30);
    expect(summary(w, now, 'slurm').as_of).toBe((NOW + 21_000) / 1000);
    expect(summary(w, now, 'operation').as_of).toBe(operationBefore);

    const later = run(w, 30);
    expect(summary(w, later, 'slurm').as_of).toBe((NOW + 51_000) / 1000);
    expect(summary(w, later, 'operation').as_of).toBe((NOW + 39_000) / 1000);
    expect(slurmBefore).toBe((NOW - 9_000) / 1000);
  });

  it('a host in maintenance is read now, so its Supervision data never gets old', () => {
    const w = createWorld(NOW);
    const later = NOW + 4 * 3600e3;
    expect(summary(w, later, 'supervision').hosts.g013.as_of).toBe(later / 1000);
    expect(host(w, later, 'g013').packs.supervision).toBe('maintenance');
  });

  it('Supervision data older than 3 × 1800 s is unknown', () => {
    const w = createWorld(NOW);
    const later = NOW + 3 * 3600e3;
    expect(host(w, later, 'c001').packs.supervision).toBe('unknown');
  });

  describe('boot time and Xid', () => {
    const DAY = 86_400_000;
    const START = Date.UTC(2026, 11, 11);

    it('gives every host a whole-second upAt 1 to 30 days before the start day', () => {
      for (const h of createWorld(NOW).hosts) {
        expect(h.upAt % 1000).toBe(0);
        expect(h.upAt).toBeGreaterThan(START - 30 * DAY);
        expect(h.upAt).toBeLessThanOrEqual(START - DAY);
      }
    });

    it('keeps every upAt when the world is made again the same day', () => {
      const a = createWorld(NOW).hosts.map((h) => h.upAt);
      const b = createWorld(NOW + 3_600_000).hosts.map((h) => h.upAt);
      expect(b).toEqual(a);
    });

    it('gives the GPU nodes one Xid of 0 per GPU, and the others none', () => {
      for (const h of createWorld(NOW).hosts) {
        const gpu = /^g0(0[1-9]|[1-5]\d|6[0-4])$/.test(h.inv.name);
        expect(h.xid).toEqual(gpu ? [0, 0, 0, 0] : []);
      }
    });

    it('draws nothing more from the seed than before', () => {
      const w = createWorld(NOW);
      expect([w.rand(), w.rand(), w.rand()]).toEqual([
        0.3788288498762995, 0.2313655219040811, 0.4840365687850863,
      ]);
    });
  });
});
