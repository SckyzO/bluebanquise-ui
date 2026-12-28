import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlanInput } from '../data/plans';
import type { ActionRecord } from '../data/runAction';
import { drainReasonMax, NOTE_LINE_END, planSuffix } from '../data/validate';
import type { BbuiLogbookPost } from '../data/wire';
import {
  checkActionRecord,
  checkClaim,
  checkEnded,
  checkFirstSeen,
  checkNote,
  checkPlan,
  checkPlanChange,
  checkRelease,
  checkSilenceLink,
  logbookFields,
  planConflictError,
} from './checks';
import { StoreError } from './errors';
import type { StorePlan } from './plans';

// The store knows c1 to c6.
const KNOWN = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
const known = (host: string) => KNOWN.has(host);

const NOW = Date.UTC(2026, 11, 21, 6, 0);
const HOUR = 60 * 60_000;
const utc = (day: number, hour: number) => Date.UTC(2026, 11, day, hour, 0);

// A maintenance of c1 and c2 by jdoe, today from 08:00 to 12:00 UTC, drained at its start.
const planInput = (change: Partial<PlanInput> = {}): PlanInput => ({
  kind: 'maintenance',
  hosts: ['c1', 'c2'],
  reason: 'PDU swap',
  drainAt: utc(21, 8),
  startsAt: utc(21, 8),
  endsAt: utc(21, 12),
  assignee: 'jdoe',
  ...change,
});

// The store's p-3 on c1, PDU swap, from 08:00 to 12:00 UTC: scheduled.
const holder = (change: Partial<StorePlan> = {}): StorePlan => ({
  id: 'p-3',
  kind: 'maintenance',
  hosts: ['c1'],
  reason: 'PDU swap',
  drainAt: utc(21, 8),
  startsAt: utc(21, 8),
  endsAt: utc(21, 12),
  assignee: 'jdoe',
  by: 'mlefevre',
  createdAt: NOW - HOUR,
  state: 'scheduled',
  held: [],
  cancelledAt: null,
  returning: false,
  drainRan: false,
  drained: [],
  maintained: [],
  failed: [],
  ...change,
});
const allSlurm = () => true;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the writes' checks", () => {
  it('checkNote refuses the nodes, the user, then the text, in that order', () => {
    // Each call fails every later check too: the message says which one comes first.
    expect(() => checkNote([], '', '', known)).toThrow('A note needs a node.');
    expect(() => checkNote(['c1', 'c9'], '', '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkNote(['c1'], '', '', known)).toThrow('A note needs a user.');
    expect(() => checkNote(['c1'], '', 'jdoe', known)).toThrow('A note is required.');
  });

  it('a note counts code points, trimmed', () => {
    expect(() => checkNote(['c1'], '🔥'.repeat(1000), 'jdoe', known)).not.toThrow();
    expect(() => checkNote(['c1'], ' ok ', 'jdoe', known)).not.toThrow();
    // The spaces around it do not count.
    expect(() => checkNote(['c1'], ` ${'🔥'.repeat(1000)} `, 'jdoe', known)).not.toThrow();
    expect(() => checkNote(['c1'], '🔥'.repeat(1001), 'jdoe', known)).toThrow(
      'At most 1000 characters: this note has 1001.'
    );
  });

  it('a note keeps its lines, and no other line break', () => {
    expect(checkNote(['c1'], ' fan swapped\n\nto watch \n', 'jdoe', known)).toBe(
      'fan swapped\n\nto watch'
    );
    expect(() => checkNote(['c1'], 'a\u2028b', 'jdoe', known)).toThrow(NOTE_LINE_END);
  });

  it('checkNote gives the text to keep, trimmed', () => {
    expect(checkNote(['c1'], '  Fan noisy ', 'jdoe', known)).toBe('Fan noisy');
  });

  it('logbookFields keeps the fields trimmed, a blank one as null, and names the field it refuses', () => {
    expect(
      logbookFields(
        'c1',
        { text: ' Swapped DIMM ', part: ' DIMM B2 ', serial: '  ', ticket: null },
        'jdoe',
        known
      )
    ).toEqual({ text: 'Swapped DIMM', part: 'DIMM B2', serial: null, ticket: null });
    const entry = { text: 'Swapped DIMM', part: null, serial: null, ticket: null };
    expect(() => logbookFields('c1', { ...entry, part: 'p'.repeat(101) }, 'jdoe', known)).toThrow(
      'At most 100 characters: this part has 101.'
    );
    expect(() => logbookFields('c1', { ...entry, text: '  ' }, 'jdoe', known)).toThrow(
      'An entry is required.'
    );
  });

  it('logbookFields refuses the host, the user, the text, the part, the serial, then the ticket, in that order', () => {
    // Each call fails every later check too: the message says which one comes first.
    const bad = {
      text: ' ',
      part: 'p'.repeat(101),
      serial: 's'.repeat(101),
      ticket: 't'.repeat(101),
    };
    const check = (change: Partial<BbuiLogbookPost>, host: string, user: string) => () =>
      logbookFields(host, { ...bad, ...change }, user, known);
    expect(check({}, 'c9', '')).toThrow('c9 is not in the inventory');
    expect(check({}, 'c1', ' ')).toThrow('A logbook entry needs a user.');
    expect(check({}, 'c1', 'jdoe')).toThrow('An entry is required.');
    expect(check({ text: 'Swapped DIMM' }, 'c1', 'jdoe')).toThrow(
      'At most 100 characters: this part has 101.'
    );
    expect(check({ text: 'Swapped DIMM', part: null }, 'c1', 'jdoe')).toThrow(
      'At most 100 characters: this serial has 101.'
    );
    expect(check({ text: 'Swapped DIMM', part: null, serial: null }, 'c1', 'jdoe')).toThrow(
      'At most 100 characters: this ticket has 101.'
    );
  });

  it('checkActionRecord takes an action on no node, and refuses an unknown node, no user, no name and a reason on two lines', () => {
    const record = { hosts: [], action: 'Silence', text: '' };
    expect(() => checkActionRecord(record, 'jdoe', NOW, known)).not.toThrow();
    expect(() => checkActionRecord({ ...record, hosts: ['c9'] }, 'jdoe', NOW, known)).toThrow(
      'c9 is not in the inventory'
    );
    expect(() => checkActionRecord(record, ' ', NOW, known)).toThrow('An action needs a user.');
    expect(() => checkActionRecord({ ...record, text: 'fan\nswap' }, 'jdoe', NOW, known)).toThrow(
      'One line only: the reason holds a line break.'
    );
    // In that order: the hosts, the user, the name, the reason, the batches, then the time out.
    const bad = {
      hosts: ['c9'],
      action: '',
      text: 'fan\nswap',
      batches: 0,
      outSince: NaN,
    };
    const check = (change: Partial<ActionRecord>, user: string) => () =>
      checkActionRecord({ ...bad, hosts: [], ...change }, user, NOW, known);
    expect(check({ hosts: ['c9'] }, ' ')).toThrow('c9 is not in the inventory');
    expect(check({}, ' ')).toThrow('An action needs a user.');
    expect(check({}, 'jdoe')).toThrow('An action name is required.');
    expect(check({ action: 'Resume' }, 'jdoe')).toThrow(
      'One line only: the reason holds a line break.'
    );
    expect(check({ action: 'Resume', text: '' }, 'jdoe')).toThrow(
      'An action goes in a whole number of batches, 1 or more, with a node at least in each.'
    );
    expect(check({ hosts: ['c1'], action: 'Resume', text: '', batches: 1 }, 'jdoe')).toThrow(
      'The time the nodes left production is not a valid time.'
    );
  });

  it('checkActionRecord gives the record as the store keeps it: trimmed, a time out to come as unknown', () => {
    const given = { hosts: ['c1'], action: ' Resume ', text: ' Fan swapped\n' };
    const kept = { hosts: ['c1'], action: 'Resume', text: 'Fan swapped' };
    const checked = (change: Partial<ActionRecord>) =>
      checkActionRecord({ ...given, ...change }, 'jdoe', NOW, known);
    expect(checked({})).toEqual(kept);
    expect(checked({})).not.toHaveProperty('outSince');
    expect(checked({ outSince: NOW - 1 })).toEqual({ ...kept, outSince: NOW - 1 });
    expect(checked({ outSince: NOW })).toEqual({ ...kept, outSince: NOW });
    expect(checked({ outSince: NOW + 1 })).toEqual({ ...kept, outSince: null });
    expect(checked({ outSince: null })).toEqual({ ...kept, outSince: null });
  });

  it('refuses what JSON cannot carry: a time or a number of batches that is not a number', () => {
    const record = { hosts: ['c1'], action: 'Resume', text: '' };
    const check = (change: Partial<ActionRecord>) => () =>
      checkActionRecord({ ...record, ...change }, 'jdoe', NOW, known);
    expect(check({ batches: NaN })).toThrow('An action goes in a whole number of batches');
    // Past what a date holds, no board could write it.
    for (const outSince of [NaN, Infinity, -Infinity, -9e15]) {
      expect(check({ outSince }), String(outSince)).toThrow(
        new StoreError('invalid', 'The time the nodes left production is not a valid time.')
      );
    }
  });

  it('takes as many batches as nodes at most, and none on no node', () => {
    const check = (hosts: string[], batches: number) => () =>
      checkActionRecord({ hosts, action: 'Power off', text: '', batches }, 'jdoe', NOW, known);
    expect(check(['c1', 'c2'], 2)).not.toThrow();
    const refused = new StoreError(
      'invalid',
      'An action goes in a whole number of batches, 1 or more, with a node at least in each.'
    );
    expect(check(['c1', 'c2'], 3)).toThrow(refused);
    expect(check([], 1)).toThrow(refused);
  });

  it('checkFirstSeen refuses a time no board could write, then a null character', () => {
    for (const at of [NaN, Infinity, -9e15]) {
      expect(() => checkFirstSeen(at, ['\0'], NOW), String(at)).toThrow(
        new StoreError('invalid', 'The time a signal was first seen is not a valid time.')
      );
    }
    expect(() => checkFirstSeen(NOW, ['c1|check:ssh', '\0'], NOW)).toThrow(
      new StoreError('invalid', 'The key of a signal cannot hold a null character.')
    );
    expect(() => checkFirstSeen(NOW, ['c1|check:ssh'], NOW)).not.toThrow();
  });

  it('checkFirstSeen keeps a time that has passed, and takes now for one still to come', () => {
    expect(checkFirstSeen(NOW - 1, [], NOW)).toBe(NOW - 1);
    expect(checkFirstSeen(NOW, [], NOW)).toBe(NOW);
    expect(checkFirstSeen(NOW + 1, [], NOW)).toBe(NOW);
  });

  it('checkClaim, checkRelease and checkSilenceLink refuse in their order', () => {
    // No node is nothing to take, not a refusal.
    expect(() => checkClaim([], 'jdoe', known)).not.toThrow();
    expect(() => checkClaim(['c9'], '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkClaim([], '', known)).toThrow('A claim needs a user.');
    expect(() => checkRelease([], '', known)).toThrow('A release needs a node.');
    expect(() => checkRelease(['c9'], '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkRelease(['c1'], '', known)).toThrow('A release needs a user.');
    expect(() => checkSilenceLink([], known)).toThrow('A silence link needs a node.');
    expect(() => checkSilenceLink(['c1', 'c9'], known)).toThrow('c9 is not in the inventory');
    expect(() => checkSilenceLink(['c1'], known)).not.toThrow();
  });
});

describe("a plan's checks", () => {
  it('checkPlan refuses the nodes, the user, the window, who intervenes and the reason, in that order', () => {
    // Each call fails every later check too: the message says which one comes first.
    const bad = { startsAt: NOW, assignee: 'the night shift', reason: '-x' };
    const check = (change: Partial<PlanInput>, user: string) => () =>
      checkPlan(planInput({ ...bad, ...change }), 'p-9', user, NOW, known);
    expect(check({ hosts: [] }, '')).toThrow('A plan needs a node.');
    expect(check({ hosts: ['c1', 'c9'] }, '')).toThrow('c9 is not in the inventory');
    expect(check({}, ' ')).toThrow('A plan needs a user.');
    expect(check({}, 'alice')).toThrow('Start at least 5 minutes from now.');
    expect(check({ startsAt: utc(21, 8) }, 'alice')).toThrow(
      'Who intervenes is a user name: letters, digits, . _ or -.'
    );
    expect(check({ startsAt: utc(21, 8), assignee: 'jdoe' }, 'alice')).toThrow(
      'A reason cannot start with "-".'
    );
  });

  it('checkPlan gives the nodes once each, in the order given', () => {
    expect(checkPlan(planInput({ hosts: ['c2', 'c1', 'c2'] }), 'p-9', 'alice', NOW, known)).toEqual(
      ['c2', 'c1']
    );
  });

  it("the reason is checked with the plan's own id", () => {
    // What the drain takes for bbui, less " (plan p-9, alice)".
    const L = drainReasonMax('bbui') - [...planSuffix('p-9', 'alice')].length;
    const input = planInput({ reason: 'x'.repeat(L) });
    expect(checkPlan(input, 'p-9', 'alice', NOW, known)).toEqual(['c1', 'c2']);
    expect(() => checkPlan(input, 'p-10000', 'alice', NOW, known)).toThrow(
      new RegExp(`this reason has ${L}\\.$`)
    );
  });

  it('an overlap names the node, the plan and its window in UTC', () => {
    // The runner's own zone is UTC: move the zone 9 hours ahead, so that 22:00 UTC falls on the
    // next local day and a window worded in local time fails here.
    vi.stubEnv('TZ', 'Asia/Tokyo');
    expect(new Date(utc(21, 22)).getDate(), 'the zone moved').toBe(22);
    expect(planConflictError([holder()], planInput(), allSlurm, NOW)).toEqual(
      new StoreError('conflict', 'c1 is in "PDU swap" from 2026-12-21 08:00 to 12:00 UTC.')
    );
    const overMidnight = holder({
      drainAt: utc(21, 22),
      startsAt: utc(21, 22),
      endsAt: utc(22, 2),
    });
    const late = planInput({ drainAt: utc(21, 23), startsAt: utc(21, 23), endsAt: utc(22, 1) });
    expect(planConflictError([overMidnight], late, allSlurm, NOW)?.message).toBe(
      'c1 is in "PDU swap" from 2026-12-21 22:00 to 2026-12-22 02:00 UTC.'
    );
    for (const state of ['ended', 'held', 'cancelled'] as const) {
      expect(planConflictError([holder({ state })], planInput(), allSlurm, NOW)).toBeNull();
    }
  });

  it('a Drain only plan with no Slurm node is refused', () => {
    const noSlurm = () => false;
    expect(planConflictError([], planInput({ kind: 'drain' }), noSlurm, NOW)).toEqual(
      new StoreError('invalid', 'None of them is a Slurm node.')
    );
    // A maintenance of them has nothing to drain, and is taken.
    expect(planConflictError([], planInput(), noSlurm, NOW)).toBeNull();
  });

  it('checkPlanChange asks the user, then the reason', () => {
    expect(() => checkPlanChange(' ', ' ')).toThrow('A plan change needs a user.');
    expect(() => checkPlanChange(' ', 'jdoe')).toThrow('A reason is required.');
    expect(() => checkPlanChange('Vendor late', 'jdoe')).not.toThrow();
  });
});

describe('checkEnded', () => {
  it('brings a time later than now back to now, and refuses one that is none', () => {
    const now = Date.UTC(2026, 11, 28);
    const ended = (at: number) => checkEnded([{ key: 'c001|check:ssh', at }], now)[0]!.at;
    expect([ended(now - 1), ended(now + 1)]).toEqual([now - 1, now]);
    expect(() => ended(NaN)).toThrow('The time a signal ended is not a valid time.');
  });
});
