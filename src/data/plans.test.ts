import { describe, expect, it } from 'vitest';
import { drainFrom, planConflict, planOverlap } from './plans';

const HOUR = 3_600_000;
const T8 = Date.UTC(2026, 11, 12, 8, 0, 0);

// "rack r02 firmware": drains at 08:00, its start, and ends at 12:00.
const RACK = {
  id: 'p-26',
  hosts: ['c033', 'c034'],
  drainAt: T8,
  endsAt: T8 + 4 * HOUR,
  state: 'scheduled',
};

describe('planOverlap', () => {
  it('two plans that touch at 12:00 do not overlap', () => {
    const after = { drainAt: T8 + 4 * HOUR, endsAt: T8 + 6 * HOUR };
    expect(planOverlap([RACK], ['c033'], after)).toBeNull();
    const before = { drainAt: T8 - 2 * HOUR, endsAt: T8 };
    expect(planOverlap([RACK], ['c033'], before)).toBeNull();
    // One minute more, and they do.
    expect(planOverlap([RACK], ['c033'], { ...after, drainAt: after.drainAt - 60_000 })).toEqual({
      host: 'c033',
      plan: 'p-26',
    });
  });

  it("a plan's drain window counts", () => {
    // Drained from 04:00 for a start at 08:00: a plan from 05:00 to 06:00 meets its drain.
    const drained = { ...RACK, drainAt: T8 - 4 * HOUR };
    const early = { drainAt: T8 - 3 * HOUR, endsAt: T8 - 2 * HOUR };
    expect(planOverlap([drained], ['c034'], early)).toEqual({ host: 'c034', plan: 'p-26' });
    expect(planOverlap([RACK], ['c034'], early)).toBeNull();
  });

  it('a cancelled plan does not count, nor an ended or held one; a waiting or running one does', () => {
    const same = { drainAt: T8, endsAt: T8 + HOUR };
    for (const state of ['cancelled', 'ended', 'held']) {
      expect(planOverlap([{ ...RACK, state }], ['c033'], same)).toBeNull();
    }
    for (const state of ['waiting', 'running']) {
      expect(planOverlap([{ ...RACK, state }], ['c033'], same)).toEqual({
        host: 'c033',
        plan: 'p-26',
      });
    }
  });

  it('names the first of the hosts asked for that a plan holds, and nothing for other nodes', () => {
    const same = { drainAt: T8, endsAt: T8 + HOUR };
    const other = { ...RACK, id: 'p-28', hosts: ['c040'] };
    expect(planOverlap([RACK, other], ['c050', 'c040', 'c033'], same)).toEqual({
      host: 'c040',
      plan: 'p-28',
    });
    expect(planOverlap([RACK, other], ['c050', 'c051'], same)).toBeNull();
  });
});

describe('drainFrom', () => {
  it('is the drain time, or now once it has passed: the store drains at once', () => {
    expect(drainFrom(T8, T8 - HOUR)).toBe(T8);
    expect(drainFrom(T8 - 5 * HOUR, T8 - HOUR)).toBe(T8 - HOUR);
  });
});

describe('planConflict', () => {
  const isSlurm = (name: string) => name.startsWith('c');
  const now = T8 - 6 * HOUR;
  const window = { drainAt: T8, endsAt: T8 + HOUR };

  it('a Drain only plan with no Slurm node conflicts; one Slurm node is enough', () => {
    const plan = { kind: 'drain' as const, hosts: ['login1', 'svc1'], ...window };
    expect(planConflict([], plan, isSlurm, now)).toEqual({ type: 'no-slurm' });
    expect(planConflict([], { ...plan, hosts: ['login1', 'c001'] }, isSlurm, now)).toBeNull();
    // The other kinds put every node in maintenance: they need no Slurm node.
    expect(planConflict([], { ...plan, kind: 'maintenance' }, isSlurm, now)).toBeNull();
  });

  it('names the node another plan holds, and that plan', () => {
    const plan = { kind: 'update' as const, hosts: ['c050', 'c034'], ...window };
    expect(planConflict([RACK], plan, isSlurm, now)).toEqual({
      type: 'overlap',
      host: 'c034',
      plan: 'p-26',
    });
  });

  it('a drain time already past counts from now', () => {
    // A running plan holds c033 from 04:00 to 06:00. It is 07:00: a plan that would have drained
    // from 03:00 drains now, after it.
    const held = { ...RACK, drainAt: T8 - 4 * HOUR, endsAt: T8 - 2 * HOUR, state: 'running' };
    const plan = {
      kind: 'maintenance' as const,
      hosts: ['c033'],
      drainAt: T8 - 5 * HOUR,
      endsAt: T8 + HOUR,
    };
    expect(planConflict([held], plan, isSlurm, T8 - HOUR)).toBeNull();
    expect(planConflict([held], plan, isSlurm, T8 - 5 * HOUR)).toEqual({
      type: 'overlap',
      host: 'c033',
      plan: 'p-26',
    });
  });
});
