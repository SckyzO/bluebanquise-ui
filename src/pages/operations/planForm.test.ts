import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Plan } from '../../data/model';
import {
  atDefaultHour,
  conflictError,
  nodesLine,
  openingWhen,
  spanOf,
  timeOf,
  whenOf,
} from './planForm';

// The browser is in Paris, an hour ahead of UTC in winter: the pickers draw in its zone, and must
// still read and write the Times zone. Paris skips 02:00 to 03:00 on 28 March 2027.
const saved = process.env.TZ;
beforeEach(() => {
  process.env.TZ = 'Europe/Paris';
});
afterEach(() => {
  if (saved === undefined) delete process.env.TZ;
  else process.env.TZ = saved;
});

// Friday 11 December 2026, 09:00 UTC.
const NOW = Date.UTC(2026, 11, 11, 9);

/** What DatePicker reads of a day: its fields in the browser's zone. */
const fields = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

const plan = (over: Partial<Plan>): Plan => ({
  id: 'p-26',
  kind: 'maintenance',
  hosts: ['c033'],
  reason: 'rack r02 firmware',
  drainAt: Date.UTC(2026, 11, 12, 8),
  startsAt: Date.UTC(2026, 11, 12, 8),
  endsAt: Date.UTC(2026, 11, 12, 12),
  assignee: 'mlefevre',
  by: 'mlefevre',
  at: NOW,
  state: 'scheduled',
  held: [],
  drained: null,
  maintained: [],
  failed: [],
  ...over,
});

describe('timeOf and whenOf', () => {
  it('a day and a clock are a time of the Times zone, not of the browser', () => {
    const day = new Date(2026, 11, 12);
    expect(timeOf(day, '08:00', 'UTC')).toBe(Date.UTC(2026, 11, 12, 8));
    expect(timeOf(day, '08:00', 'Asia/Tokyo')).toBe(Date.UTC(2026, 11, 11, 23));
    // The browser's own zone: Paris.
    expect(timeOf(day, '08:00', undefined)).toBe(Date.UTC(2026, 11, 12, 7));
    expect(timeOf(day, '', 'UTC')).toBeNaN();
  });

  it('02:30 UTC on the day Paris skips that hour stays 02:30', () => {
    const day = new Date(2027, 2, 28);
    expect(timeOf(day, '02:30', 'UTC')).toBe(Date.UTC(2027, 2, 28, 2, 30));
    const when = whenOf(Date.UTC(2027, 2, 27, 22, 30), Date.UTC(2027, 2, 28, 2, 30), 'UTC');
    expect(when.startClock).toBe('22:30');
    expect(fields(when.startDay)).toEqual([2027, 3, 27]);
    expect(when.endClock).toBe('02:30');
    expect(fields(when.endDay)).toEqual([2027, 3, 28]);
    expect(timeOf(when.endDay, when.endClock, 'UTC')).toBe(Date.UTC(2027, 2, 28, 2, 30));
  });

  it('23:30 UTC stays on its day in a browser that skips 23:00 to 00:00 that night', () => {
    // Nuuk springs from 23:00 on Saturday 27 March 2027 to 00:00 on Sunday: 23:30 is no time
    // there. A day built from that wall clock would be Sunday, and the plan would move a day.
    process.env.TZ = 'America/Nuuk';
    const start = Date.UTC(2027, 2, 27, 23, 30);
    const when = whenOf(start, start + 4 * 3_600_000, 'UTC');
    expect(fields(when.startDay)).toEqual([2027, 3, 27]);
    expect(when.startClock).toBe('23:30');
    expect(timeOf(when.startDay, when.startClock, 'UTC')).toBe(start);
  });
});

describe('openingWhen and atDefaultHour', () => {
  it('opens tomorrow at 08:00 for 4 hours, in the Times zone', () => {
    const when = openingWhen(null, NOW, 'UTC');
    expect(fields(when.startDay)).toEqual([2026, 12, 12]);
    expect([when.startClock, when.endClock]).toEqual(['08:00', '12:00']);
    // 23:30 UTC is already tomorrow in Tokyo: the day after that.
    const late = openingWhen(null, Date.UTC(2026, 11, 11, 23, 30), 'Asia/Tokyo');
    expect(fields(late.startDay)).toEqual([2026, 12, 13]);
  });

  it('opens at the time given, and across midnight', () => {
    const when = openingWhen(Date.UTC(2026, 11, 12, 22), NOW, 'UTC');
    expect(when.startClock).toBe('22:00');
    expect(fields(when.endDay)).toEqual([2026, 12, 13]);
    expect(when.endClock).toBe('02:00');
  });

  it('an all-day slot is its day at 08:00', () => {
    expect(atDefaultHour(new Date(2026, 11, 13), 'UTC')).toBe(Date.UTC(2026, 11, 13, 8));
    expect(atDefaultHour(new Date(2026, 11, 13), undefined)).toBe(Date.UTC(2026, 11, 13, 7));
  });
});

describe('spanOf', () => {
  it('a window on one day', () => {
    const from = Date.UTC(2026, 11, 12, 8);
    expect(spanOf(from, from + 4 * 3_600_000, NOW, 'UTC')).toBe('Sat 08:00 to 12:00 UTC');
    // The browser's zone: Paris, and no zone said.
    expect(spanOf(from, from + 4 * 3_600_000, NOW, undefined)).toBe('Sat 09:00 to 13:00');
  });

  it('a window across midnight names both days', () => {
    expect(spanOf(Date.UTC(2026, 11, 11, 20), Date.UTC(2026, 11, 12, 4), NOW, 'UTC')).toBe(
      'Fri 20:00 to Sat 04:00 UTC'
    );
    // A week out, both with their dates.
    expect(spanOf(Date.UTC(2026, 11, 24, 20), Date.UTC(2026, 11, 25, 4), NOW, 'UTC')).toBe(
      'Thu 24 Dec 20:00 to Fri 25 Dec 04:00 UTC'
    );
  });

  it('a weekday names today and the next 6 days; any other day gets its date', () => {
    const at = (date: number) =>
      spanOf(Date.UTC(2026, 11, date, 8), Date.UTC(2026, 11, date, 9), NOW, 'UTC');
    expect(at(11)).toBe('Fri 08:00 to 09:00 UTC');
    expect(at(17)).toBe('Thu 08:00 to 09:00 UTC');
    expect(at(18)).toBe('Fri 18 Dec 08:00 to 09:00 UTC');
    expect(at(10)).toBe('Thu 10 Dec 08:00 to 09:00 UTC');
  });

  it('02:30 UTC on the day Paris skips that hour reads 02:30', () => {
    const now = Date.UTC(2027, 2, 25, 9);
    expect(spanOf(Date.UTC(2027, 2, 28, 2, 30), Date.UTC(2027, 2, 28, 6), now, 'UTC')).toBe(
      'Sun 02:30 to 06:00 UTC'
    );
  });
});

describe('conflictError', () => {
  it('words a Drain only plan with no Slurm node, and an overlap in the Times zone', () => {
    const rack = plan({});
    expect(conflictError({ type: 'no-slurm' }, [rack], NOW, 'UTC')).toBe(
      'None of them is a Slurm node.'
    );
    expect(conflictError({ type: 'overlap', host: 'c033', plan: 'p-26' }, [rack], NOW, 'UTC')).toBe(
      'c033 is in "rack r02 firmware" on Sat 08:00 to 12:00 UTC.'
    );
    // From the drain.
    const early = plan({ drainAt: Date.UTC(2026, 11, 12, 4) });
    expect(
      conflictError({ type: 'overlap', host: 'c033', plan: 'p-26' }, [early], NOW, 'UTC')
    ).toBe('c033 is in "rack r02 firmware" on Sat 04:00 to 12:00 UTC.');
    // A plan the list does not hold is named by its id.
    expect(conflictError({ type: 'overlap', host: 'c033', plan: 'p-26' }, [], NOW, 'UTC')).toBe(
      'c033 is in plan p-26.'
    );
  });
});

describe('nodesLine', () => {
  it('counts the nodes, the Slurm nodes and the running jobs, naming 3 people at most', () => {
    expect(nodesLine(4, 4, 1, ['emoreau'])).toBe('4 nodes, 4 Slurm nodes, 1 running job (emoreau)');
    expect(nodesLine(8, 8, 5, ['a', 'b', 'c', 'd', 'e'])).toBe(
      '8 nodes, 8 Slurm nodes, 5 running jobs (a, b, c and 2 more)'
    );
    expect(nodesLine(2, 1, 0, [])).toBe('2 nodes, 1 Slurm node, no running job');
    expect(nodesLine(1, 0, 0, [])).toBe('1 node, no Slurm node');
  });

  it('says that the jobs of Slurm nodes are not known, not that none runs', () => {
    expect(nodesLine(2, 1, null, [])).toBe('2 nodes, 1 Slurm node, running jobs not known');
    expect(nodesLine(1, 0, null, [])).toBe('1 node, no Slurm node');
  });

  it('says that the Slurm nodes are not known, not that there is none', () => {
    expect(nodesLine(4, null, null, [])).toBe(
      '4 nodes, Slurm nodes not known, running jobs not known'
    );
    expect(nodesLine(4, null, 1, ['alice'])).toBe(
      '4 nodes, Slurm nodes not known, 1 running job (alice)'
    );
  });
});
