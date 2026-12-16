import { describe, expect, it } from 'vitest';
import { planOverlap } from './plans';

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

  it('a cancelled plan does not count, nor an ended or held one; a running one does', () => {
    const same = { drainAt: T8, endsAt: T8 + HOUR };
    for (const state of ['cancelled', 'ended', 'held']) {
      expect(planOverlap([{ ...RACK, state }], ['c033'], same)).toBeNull();
    }
    expect(planOverlap([{ ...RACK, state: 'running' }], ['c033'], same)).toEqual({
      host: 'c033',
      plan: 'p-26',
    });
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
