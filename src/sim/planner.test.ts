import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actionName } from '../data/actionNames';
import { isStart } from '../data/journalKinds';
import { fold } from '../data/nodeset';
import type { PlanInput } from '../data/plans';
import { drainReasonMax } from '../data/validate';
import { bbuiWorker } from './bbui';
import {
  cancelPlan,
  createPlan,
  endPlan,
  endPlanNow,
  missPlan,
  planWorker,
  startPlan,
  startPlanNow,
  type SimPlan,
} from './planner';
import { passOf } from './checks';
import { power } from './operation';
import { drain, resume } from './slurm-actions';
import { STEPS } from './steps';
import { ack, maintStart, maintStop, probePass } from './supervision';
import {
  advance,
  createWorld,
  host,
  pushEvent,
  stopPrometheus,
  tick,
  type SimHost,
  type World,
} from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// These tests run the cluster through a plan's hours: slower than 5 s on a CI core.
const PLAN_TIMEOUT = 30_000;

// A new world's first id: the seeds take those before it.
const FIRST = createWorld(NOW).bbui.nextId;

// Four nodes of rack r02, out of its seeded plan's window (tomorrow 08:00 to 12:00).
const NODES = ['c033', 'c034', 'c035', 'c036'];
const DRAIN = NOW + HOUR;
const START = NOW + 2 * HOUR;
const END = NOW + 3 * HOUR;
// The planned start's action: the pack's own name, as a person's start is recorded.
const START_MAINTENANCE = actionName('supervision', 'maintenance start');
// How the steps sign the first plan a test makes, by alice.
const SIGNED = `PDU swap (plan p-${FIRST}, alice)`;

const input = (change: Partial<PlanInput> = {}): PlanInput => ({
  kind: 'maintenance',
  hosts: NODES,
  reason: 'PDU swap',
  drainAt: DRAIN,
  startsAt: START,
  endsAt: END,
  assignee: 'jdoe',
  ...change,
});

// Runs the world to `at`: the timers due by then, then one tick of every step.
const to = (w: World, at: number) => tick(w, at, STEPS);

// The plan's entries, oldest first.
const entriesOf = (w: World, plan: SimPlan) =>
  w.bbui.entries.filter((e) => e.plan === plan.id).reverse();
const steps = (w: World, plan: SimPlan) =>
  entriesOf(w, plan).map((e) => [e.action, fold(e.hosts), e.by]);

const drained = (w: World, name: string) => host(w, name).slurm!.drain;
const maintenanceBy = (w: World, name: string) => host(w, name).sup.maintenance?.by ?? null;

describe('createPlan', () => {
  it('records the plan as scheduled, with its created entry by its author', () => {
    const w = createWorld(NOW);
    const revision = w.bbui.revision;
    const plan = createPlan(w, input({ reason: '  PDU swap ', assignee: ' mlefevre ' }), 'alice');
    expect(plan).toEqual({
      id: `p-${FIRST}`,
      kind: 'maintenance',
      hosts: NODES,
      reason: 'PDU swap',
      drainAt: DRAIN,
      startsAt: START,
      endsAt: END,
      assignee: 'mlefevre',
      by: 'alice',
      createdAt: NOW,
      state: 'scheduled',
      held: [],
      cancelledAt: null,
      epoch: 0,
      drainJob: null,
      probeJob: null,
      returning: false,
      drainRan: false,
      drained: [],
      maintained: [],
      failed: [],
    });
    expect(w.bbui.plans.at(-1)).toBe(plan);
    expect(w.bbui.entries[0]).toEqual({
      id: `j-${FIRST + 1}`,
      kind: 'plan',
      plan: plan.id,
      hosts: NODES,
      action: 'created',
      text: 'PDU swap',
      part: null,
      serial: null,
      ticket: null,
      by: 'alice',
      at: NOW,
    });
    expect(w.bbui.revision).toBe(revision + 1);
  });

  it('refuses an unknown host, a window or a reason the checks refuse, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    const timers = w.timers.length;
    expect(() => createPlan(w, input({ hosts: ['c033', 'nope'] }), 'alice')).toThrow(
      'nope is not in the inventory'
    );
    expect(() => createPlan(w, input({ hosts: [] }), 'alice')).toThrow('A plan needs a node.');
    expect(() => createPlan(w, input(), ' ')).toThrow('A plan needs a user.');
    expect(() => createPlan(w, input({ startsAt: NOW + MIN }), 'alice')).toThrow(
      'Start at least 5 minutes from now.'
    );
    expect(() => createPlan(w, input({ endsAt: START }), 'alice')).toThrow('End after the start.');
    expect(() => createPlan(w, input({ drainAt: START - DAY - 1 }), 'alice')).toThrow(
      'Drain from comes before the start, at most 24 hours before.'
    );
    expect(() => createPlan(w, input({ reason: ' ' }), 'alice')).toThrow('A reason is required.');
    expect(() => createPlan(w, input({ reason: '-x' }), 'alice')).toThrow(
      'A reason cannot start with "-".'
    );
    // The drain's limit for bbui, less " (plan p-<n>, alice)" with the id it would take.
    const max = drainReasonMax('bbui') - ` (plan p-${FIRST}, alice)`.length;
    expect(() => createPlan(w, input({ reason: 'x'.repeat(max + 1) }), 'alice')).toThrow(
      `At most ${max} characters: this reason has ${max + 1}.`
    );
    expect(w.bbui).toEqual(before);
    expect(w.timers).toHaveLength(timers);
  });

  it('checks the reason as the drain will, with the real id: the longest one drains', () => {
    const w = createWorld(NOW);
    const max = drainReasonMax('bbui') - ` (plan p-${FIRST}, alice)`.length;
    const plan = createPlan(w, input({ reason: 'x'.repeat(max) }), 'alice');
    to(w, DRAIN + 1000);
    expect(plan.drained).toEqual(NODES);
    // Slurm's 200 characters, "[bbui] " included.
    expect(host(w, 'c033').slurm!.reason).toHaveLength(200);
  });

  it('who intervenes must be a user name of 1 to 64 characters, and a Drain only plan with no Slurm node is refused', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => createPlan(w, input({ assignee: ' ' }), 'alice')).toThrow(
      'A user name is required.'
    );
    expect(() => createPlan(w, input({ assignee: 'x'.repeat(65) }), 'alice')).toThrow(
      'At most 64 characters: this name has 65.'
    );
    expect(() => createPlan(w, input({ assignee: 'the night shift' }), 'alice')).toThrow(
      'Who intervenes is a user name: letters, digits, . _ or -.'
    );
    expect(() => createPlan(w, input({ assignee: '-jdoe' }), 'alice')).toThrow(
      'A user name starts with a letter or a digit.'
    );
    expect(() => createPlan(w, input({ kind: 'drain', hosts: ['io01', 'io02'] }), 'alice')).toThrow(
      'None of them is a Slurm node.'
    );
    expect(w.bbui).toEqual(before);
    // A maintenance on them is taken: it has nothing to drain.
    expect(createPlan(w, input({ hosts: ['io01', 'io02'] }), 'alice').state).toBe('scheduled');
    expect(
      createPlan(w, input({ assignee: 'x'.repeat(64), hosts: ['c040'] }), 'alice')
    ).toBeDefined();
  });

  it('an overlap is refused, naming the node, the plan and the window it counted', () => {
    const w = createWorld(NOW);
    const rack = w.bbui.plans.find((p) => p.reason === 'rack r02 firmware')!;
    const before = structuredClone(w.bbui);
    const timers = w.timers.length;
    const during = { drainAt: rack.startsAt + HOUR, startsAt: rack.startsAt + HOUR };
    expect(() =>
      createPlan(w, input({ ...during, endsAt: rack.endsAt, hosts: ['c065', 'c033'] }), 'jdoe')
    ).toThrow('c033 is in "rack r02 firmware" from 2026-12-12 08:00 to 12:00 UTC.');
    // The drain counts: drained from 11:00 for a start at 12:00, a plan meets the rack's.
    const drainFirst = { drainAt: rack.endsAt - HOUR, startsAt: rack.endsAt };
    expect(() =>
      createPlan(w, input({ ...drainFirst, endsAt: rack.endsAt + HOUR, hosts: ['c033'] }), 'jdoe')
    ).toThrow('c033 is in "rack r02 firmware"');
    expect(w.bbui).toEqual(before);
    expect(w.timers).toHaveLength(timers);
    // A plan that starts when the rack's ends is taken.
    const next = { drainAt: rack.endsAt, startsAt: rack.endsAt, endsAt: rack.endsAt + HOUR };
    const taken = createPlan(w, input({ ...next, hosts: ['c033'] }), 'jdoe');
    // A window over midnight gives both dates.
    const late = { drainAt: rack.endsAt + 10 * HOUR, startsAt: rack.endsAt + 10 * HOUR };
    createPlan(w, input({ ...late, endsAt: late.startsAt + 4 * HOUR, hosts: ['c065'] }), 'jdoe');
    expect(() =>
      createPlan(w, input({ ...late, endsAt: late.startsAt + HOUR, hosts: ['c065'] }), 'jdoe')
    ).toThrow('c065 is in "PDU swap" from 2026-12-12 22:00 to 2026-12-13 02:00 UTC.');
    // A cancelled plan holds nothing.
    cancelPlan(w, taken.id, 'Postponed', 'jdoe');
    expect(createPlan(w, input({ ...next, hosts: ['c033'] }), 'jdoe').state).toBe('scheduled');
  });

  it('a past drainAt is stored as now, and the plan drains at once', () => {
    const w = createWorld(NOW);
    const start = NOW + 30 * MIN;
    // The default lead of 4 h reaches into the past.
    const plan = createPlan(
      w,
      input({ drainAt: start - 4 * HOUR, startsAt: start, endsAt: start + HOUR }),
      'alice'
    );
    expect(plan.drainAt).toBe(NOW);
    to(w, NOW + 1000);
    expect(NODES.map((name) => drained(w, name))).toEqual([true, true, true, true]);
    expect(steps(w, plan).map(([action]) => action)).toEqual(['created', 'drained']);
  });
});

describe('the planner', () => {
  it(
    'drains, starts and ends on the world clock',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN - 1);
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      // The drain sends one node every 160 ms.
      to(w, DRAIN + 1000);
      for (const name of NODES) {
        expect(host(w, name).slurm).toMatchObject({ drain: true, reason: `[bbui] ${SIGNED}` });
        expect(maintenanceBy(w, name)).toBeNull();
      }
      expect(plan).toMatchObject({ state: 'scheduled', drainRan: true, drained: NODES });

      to(w, START - 1);
      expect(maintenanceBy(w, 'c033')).toBeNull();
      to(w, START);
      for (const name of NODES) {
        expect(host(w, name).sup.maintenance).toEqual({ since: START, by: 'bbui', reason: SIGNED });
      }
      expect(plan).toMatchObject({ state: 'running', maintained: NODES });

      to(w, END - 1);
      expect(plan.probeJob).toBeNull();
      // The end probes the nodes; the worker finishes once that job ended.
      to(w, END);
      expect(plan.probeJob).toEqual(expect.any(String));
      expect(plan.state).toBe('running');
      to(w, END + 1000);
      expect(plan.state).toBe('ended');
      expect(NODES.map((name) => maintenanceBy(w, name))).toEqual([null, null, null, null]);
      to(w, END + 2000);
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(plan.held).toEqual([]);
    },
    PLAN_TIMEOUT
  );

  it(
    'each step writes its entry, End maintenance and Resume with the drain time',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      for (const at of [DRAIN + 1000, START, END, END + 1000, END + 2000]) to(w, at);
      const set = 'c[033-036]';
      expect(
        entriesOf(w, plan).map((e) => [
          e.kind,
          e.action,
          fold(e.hosts),
          e.by,
          e.text,
          e.at,
          e.outSince,
        ])
      ).toEqual([
        ['plan', 'created', set, 'alice', 'PDU swap', NOW, undefined],
        ['plan', 'drained', set, 'bbui', SIGNED, DRAIN, undefined],
        ['plan', START_MAINTENANCE, set, 'bbui', SIGNED, START, undefined],
        ['plan', 'End maintenance', set, 'bbui', SIGNED, END + 1000, DRAIN],
        ['plan', 'Resume', set, 'bbui', SIGNED, END + 1000, DRAIN],
        ['plan', 'ended', set, 'bbui', SIGNED, END + 1000, undefined],
      ]);
      // The news counts the planned start as a maintenance started, by its name.
      expect(isStart(entriesOf(w, plan)[2].action)).toBe(true);
    },
    PLAN_TIMEOUT
  );

  it(
    'the passing nodes come back; a failing one stays in maintenance, and the plan is held',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, START);
      host(w, 'c034').faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['c034'] });
      expect(host(w, 'c034').sup.maintenance).toMatchObject({ by: 'bbui', reason: SIGNED });
      expect(drained(w, 'c034')).toBe(true);
      for (const name of ['c033', 'c035', 'c036']) {
        expect([maintenanceBy(w, name), drained(w, name)]).toEqual([null, false]);
      }
      expect(steps(w, plan).slice(3)).toEqual([
        ['End maintenance', 'c[033,035-036]', 'bbui'],
        ['Resume', 'c[033,035-036]', 'bbui'],
        ['held', 'c034', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node comes back with a probe that could not check, unless that probe had stopped it',
    () => {
      const w = createWorld(NOW);
      const nodes = ['g001', 'g002'];
      const plan = createPlan(w, input({ hosts: nodes }), 'alice');
      // Acknowledged since: nothing is latched.
      pushEvent(w, {
        ts: NOW,
        host: 'g002',
        src: 'supervision',
        kind: 'Error',
        text: 'Failed: check_prometheus@node_temperature',
        user: 'supervision',
      });
      to(w, START);
      stopPrometheus(w, true);
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(nodes.map((name) => host(w, name).sup.latched)).toEqual([false, false]);
      expect(plan).toMatchObject({ state: 'held', held: ['g002'] });
      expect(nodes.map((name) => maintenanceBy(w, name))).toEqual([null, 'bbui']);
    },
    PLAN_TIMEOUT
  );

  // The probe of `h` on its temperature fails from now on.
  const tooHot = (h: SimHost) => {
    const merged = structuredClone(h.checks.merged);
    const setting = merged.probes['check_prometheus@node_temperature'];
    setting.value = String(setting.value).replace(/ 95$/, ' 20');
    h.checks = { merged, probes: passOf(merged) };
  };

  it(
    'keeps a node whose probe failed in its maintenance, then could not check',
    () => {
      const w = createWorld(NOW);
      const nodes = ['g001', 'g002'];
      const plan = createPlan(w, input({ hosts: nodes }), 'alice');
      to(w, START);
      tooHot(host(w, 'g002'));
      for (const name of nodes) probePass(w, host(w, name), w.now);
      stopPrometheus(w, true);
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['g002'] });
      expect(nodes.map((name) => maintenanceBy(w, name))).toEqual([null, 'bbui']);
    },
    PLAN_TIMEOUT
  );

  it(
    'keeps a node whose probe failed beside the error of another one, then could not check',
    () => {
      const w = createWorld(NOW);
      const nodes = ['g001', 'g002'];
      for (const name of nodes) {
        host(w, name).faults = { ssh_check_dmesg_errors: 'EXT4-fs error' };
        probePass(w, host(w, name), NOW);
      }
      tooHot(host(w, 'g002'));
      for (const name of nodes) probePass(w, host(w, name), NOW);
      stopPrometheus(w, true);
      for (const name of nodes) {
        host(w, name).faults = {};
        probePass(w, host(w, name), NOW);
      }
      // Back in production: Supervision had drained both for the kernel errors.
      to(w, NOW + 2 * MIN);
      ack(w, nodes, 'disk replaced', 'jdoe');
      resume(w, nodes, 'jdoe');
      to(w, NOW + 10 * MIN);
      const plan = createPlan(w, input({ hosts: nodes }), 'alice');
      to(w, START);
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['g002'] });
      expect(nodes.map((name) => maintenanceBy(w, name))).toEqual([null, 'bbui']);
    },
    PLAN_TIMEOUT
  );

  it(
    'counts the errors of a node from its drain, as the page of the host does',
    () => {
      const w = createWorld(NOW);
      const window = {
        drainAt: NOW + HOUR,
        startsAt: NOW + 4 * HOUR,
        endsAt: NOW + 6 * HOUR,
      };
      const plan = createPlan(w, input({ hosts: ['g001'], ...window }), 'alice');
      pushEvent(w, {
        ts: NOW - 7 * DAY + HOUR + MIN,
        host: 'g001',
        src: 'supervision',
        kind: 'Error',
        text: 'Failed: check_prometheus@node_temperature',
        user: 'supervision',
      });
      to(w, NOW + HOUR + MIN);
      expect(drained(w, 'g001')).toBe(true);
      to(w, NOW + 4 * HOUR);
      stopPrometheus(w, true);
      for (const at of [0, 1000, 3000]) to(w, NOW + 6 * HOUR + at);
      expect(plan).toMatchObject({ state: 'held', held: ['g001'] });
    },
    PLAN_TIMEOUT
  );

  it(
    'a node whose probes could not check anything stays in maintenance',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ hosts: ['g001'] }), 'alice');
      const h = host(w, 'g001');
      h.checks = { ...h.checks, probes: h.checks.probes.filter((p) => p.onQuery !== undefined) };
      to(w, START);
      stopPrometheus(w, true);
      for (const at of [END, END + 1000, END + 3000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['g001'] });
    },
    PLAN_TIMEOUT
  );

  it(
    'Drain only resumes at the end',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ kind: 'drain' }), 'alice');
      to(w, START - 1);
      const revision = w.bbui.revision;
      to(w, START);
      expect(plan.state).toBe('running');
      expect(w.bbui.revision).toBe(revision + 1);
      expect(NODES.map((name) => [drained(w, name), maintenanceBy(w, name)])).toEqual(
        NODES.map(() => [true, null])
      );
      to(w, END);
      expect(plan).toMatchObject({ state: 'ended', probeJob: null });
      to(w, END + 1000);
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(entriesOf(w, plan).map((e) => [e.action, e.at, e.outSince])).toEqual([
        ['created', NOW, undefined],
        // It starts no maintenance: no entry at its start.
        ['drained', DRAIN, undefined],
        ['Resume', END, DRAIN],
        ['ended', END, undefined],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    "a cancelled plan's timers do nothing",
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      w.now += MIN;
      const revision = w.bbui.revision;
      cancelPlan(w, plan.id, '  Vendor late ', 'mlefevre');
      expect(w.bbui.revision).toBeGreaterThan(revision);
      for (const at of [DRAIN + 1000, START, END + 2000]) to(w, at);
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      expect(plan).toMatchObject({ state: 'cancelled', held: [], drainRan: false });
      expect(entriesOf(w, plan).map((e) => [e.action, e.by, e.text, e.at])).toEqual([
        ['created', 'alice', 'PDU swap', NOW],
        ['cancelled', 'mlefevre', 'Vendor late', NOW + MIN],
      ]);
      expect(() => cancelPlan(w, plan.id, 'again', 'mlefevre')).toThrow(
        `Plan ${plan.id} is cancelled: only a scheduled or waiting plan can be cancelled.`
      );
    },
    PLAN_TIMEOUT
  );

  it(
    'cancel after the drain resumes the drained nodes',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      cancelPlan(w, plan.id, 'Vendor late', 'mlefevre');
      to(w, DRAIN + 2000);
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      for (const at of [START, END + 2000]) to(w, at);
      expect(NODES.some((name) => maintenanceBy(w, name) !== null)).toBe(false);
      expect(entriesOf(w, plan).map((e) => [e.action, fold(e.hosts), e.by, e.outSince])).toEqual([
        ['created', 'c[033-036]', 'alice', undefined],
        ['drained', 'c[033-036]', 'bbui', undefined],
        ['cancelled', 'c[033-036]', 'mlefevre', undefined],
        ['Resume', 'c[033-036]', 'bbui', DRAIN],
      ]);
      expect(plan).toMatchObject({ state: 'cancelled', held: [] });
    },
    PLAN_TIMEOUT
  );

  it(
    'a node already drained or in maintenance is left alone and named in the entry',
    () => {
      const w = createWorld(NOW);
      drain(w, ['c035'], 'IB link flapping', 'jdoe');
      maintStart(w, ['c036'], 'Fan swap', 'jdoe');
      to(w, NOW + 1000);
      const plan = createPlan(w, input(), 'alice');
      for (const at of [DRAIN + 1000, START, END, END + 1000, END + 2000]) to(w, at);
      const left =
        'Already drained, left as it was: c035. Already in maintenance, left as it was: c036.';
      const text = entriesOf(w, plan).map((e) => [e.action, fold(e.hosts), e.text]);
      expect(text).toEqual([
        ['created', 'c[033-036]', 'PDU swap'],
        ['drained', 'c[033-036]', `${SIGNED}. ${left}`],
        [START_MAINTENANCE, 'c[033-036]', `${SIGNED}. ${left}`],
        ['End maintenance', 'c[033-034]', SIGNED],
        ['Resume', 'c[033-034]', SIGNED],
        ['ended', 'c[033-036]', SIGNED],
      ]);
      expect(plan).toMatchObject({ state: 'ended', drained: ['c033', 'c034'], held: [] });
      // As jdoe left them.
      expect(host(w, 'c035').slurm).toMatchObject({
        drain: true,
        reason: '[jdoe] IB link flapping',
      });
      expect(maintenanceBy(w, 'c035')).toBeNull();
      expect(host(w, 'c036').sup.maintenance).toMatchObject({ by: 'jdoe', reason: 'Fan swap' });
      expect(drained(w, 'c036')).toBe(false);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node an operator brought back is not held',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, START);
      // jdoe finishes c035 from its host page: End maintenance, then Resume.
      maintStop(w, ['c035'], 'Cable reseated', 'jdoe');
      resume(w, ['c035'], 'jdoe');
      for (const at of [START + 1000, END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(steps(w, plan).slice(3)).toEqual([
        ['End maintenance', 'c[033-034,036]', 'bbui'],
        ['Resume', 'c[033-034,036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node whose maintenance an operator ended, still drained by the plan, is resumed',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, START);
      // jdoe ends c035's maintenance from its host page, and leaves it drained.
      maintStop(w, ['c035'], 'Cable reseated', 'jdoe');
      for (const at of [START + 1000, END, END + 1000, END + 2000]) to(w, at);
      expect([maintenanceBy(w, 'c035'), drained(w, 'c035')]).toEqual([null, false]);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(steps(w, plan).slice(3)).toEqual([
        ['End maintenance', 'c[033-034,036]', 'bbui'],
        ['Resume', 'c[033-036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a maintenance someone else started is not ended',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, START);
      // jdoe ends the plan's maintenance of c035, then mlefevre starts one of her own on it.
      maintStop(w, ['c035'], 'Cable reseated', 'jdoe');
      maintStart(w, ['c035'], 'Fan swap', 'mlefevre');
      for (const at of [START + 1000, END, END + 1000, END + 2000]) to(w, at);
      expect(host(w, 'c035').sup.maintenance).toMatchObject({ by: 'mlefevre', reason: 'Fan swap' });
      // A node in maintenance is not resumed: it stays drained.
      expect(drained(w, 'c035')).toBe(true);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(steps(w, plan).slice(3)).toEqual([
        ['End maintenance', 'c[033-034,036]', 'bbui'],
        ['Resume', 'c[033-034,036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node a person drained again is left to them, and counts as back',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ kind: 'drain' }), 'alice');
      to(w, START);
      // jdoe resumes c035, then drains it again for a reason of their own.
      resume(w, ['c035'], 'jdoe');
      to(w, START + 1000);
      drain(w, ['c035'], 'IB link flapping', 'jdoe');
      for (const at of [START + 2000, END, END + 1000]) to(w, at);
      expect(host(w, 'c035').slurm).toMatchObject({
        drain: true,
        reason: '[jdoe] IB link flapping',
      });
      expect(NODES.map((name) => drained(w, name))).toEqual([false, false, true, false]);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(steps(w, plan).slice(2)).toEqual([
        ['Resume', 'c[033-034,036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node Supervision drained again is held, unless a person took it over',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ kind: 'drain' }), 'alice');
      to(w, START + 1000);
      // c034 and c036 start failing: out of maintenance, Supervision probes them, and its on_fail
      // drains them again.
      for (const name of ['c034', 'c036'])
        host(w, name).faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
      for (const at of [START + 2000, START + 31 * MIN, START + 32 * MIN]) to(w, at);
      for (const name of ['c034', 'c036']) {
        expect(host(w, name).slurm).toMatchObject({
          drain: true,
          reason: 'supervision: ssh_check_dmesg_errors',
        });
      }
      // jdoe takes c034 over: a maintenance of their own.
      maintStart(w, ['c034'], 'Disk swap', 'jdoe');
      for (const at of [END, END + 1000]) to(w, at);
      expect(NODES.map((name) => drained(w, name))).toEqual([false, true, false, true]);
      expect(plan).toMatchObject({ state: 'held', held: ['c036'] });
      expect(steps(w, plan).slice(2)).toEqual([
        ['Resume', 'c[033,035]', 'bbui'],
        ['held', 'c036', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'brings back a node it drained that Slurm lost since, once or twice',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ kind: 'drain' }), 'alice');
      to(w, START + 1000);
      const cycle = (names: string[], at: number) => {
        power(w, names, 'off', 'jdoe');
        to(w, at + 10_000);
        power(w, names, 'on', 'jdoe');
        to(w, at + 5 * MIN);
      };
      cycle(['c034', 'c036'], START + 1000);
      cycle(['c036'], START + 10 * MIN);
      for (const name of ['c034', 'c036']) {
        expect(host(w, name).slurm!.reason).toMatch(/^\[bbui\] .* : Not responding$/);
      }
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(NODES.map((name) => drained(w, name))).toEqual([false, false, false, false]);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(steps(w, plan)).toContainEqual(['Resume', 'c[033-036]', 'bbui']);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node Supervision drains before the start is left by the start, and held at the end',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      host(w, 'c034').faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
      for (const at of [DRAIN + 2000, DRAIN + 31 * MIN, DRAIN + 32 * MIN]) to(w, at);
      expect(host(w, 'c034').slurm!.reason).toBe('supervision: ssh_check_dmesg_errors');
      for (const at of [START, END, END + 1000, END + 2000]) to(w, at);
      expect([maintenanceBy(w, 'c034'), drained(w, 'c034')]).toEqual([null, true]);
      expect(plan).toMatchObject({ state: 'held', held: ['c034'] });
      expect(
        entriesOf(w, plan)
          .map((e) => [e.action, fold(e.hosts), e.text])
          .slice(2)
      ).toEqual([
        [START_MAINTENANCE, 'c[033-036]', `${SIGNED}. Already drained, left as it was: c034.`],
        ['End maintenance', 'c[033,035-036]', SIGNED],
        ['Resume', 'c[033,035-036]', SIGNED],
        ['held', 'c034', `${SIGNED}. Failed on c034: Supervision has drained it again.`],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a cancel names in held a node Supervision drained again',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      host(w, 'c034').faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
      for (const at of [DRAIN + 2000, DRAIN + 31 * MIN, DRAIN + 32 * MIN]) to(w, at);
      expect(host(w, 'c034').slurm!.reason).toBe('supervision: ssh_check_dmesg_errors');
      cancelPlan(w, plan.id, 'Vendor late', 'mlefevre');
      to(w, DRAIN + 33 * MIN);
      expect(NODES.map((name) => drained(w, name))).toEqual([false, true, false, false]);
      expect(plan).toMatchObject({ state: 'cancelled', held: ['c034'] });
      expect(steps(w, plan).slice(2)).toEqual([
        ['cancelled', 'c[033-036]', 'mlefevre'],
        ['Resume', 'c[033,035-036]', 'bbui'],
        ['held', 'c034', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'cancel while the drain runs resumes every drained node',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      // The drain sends one node every 160 ms: 50 ms in, it has drained none yet.
      to(w, DRAIN);
      advance(w, DRAIN + 50);
      cancelPlan(w, plan.id, 'Vendor late', 'mlefevre');
      // The return waits for the plan's own drain, which ends at DRAIN + 640.
      to(w, DRAIN + 200);
      expect(steps(w, plan).map(([action]) => action)).toEqual(['created', 'drained', 'cancelled']);
      for (const at of [DRAIN + 1000, DRAIN + 2000, END + 2000]) to(w, at);
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      expect(
        entriesOf(w, plan).map((e) => [e.action, fold(e.hosts), e.by, e.at, e.outSince])
      ).toEqual([
        ['created', 'c[033-036]', 'alice', NOW, undefined],
        ['drained', 'c[033-036]', 'bbui', DRAIN, undefined],
        ['cancelled', 'c[033-036]', 'mlefevre', DRAIN + 50, undefined],
        ['Resume', 'c[033-036]', 'bbui', DRAIN + 1000, DRAIN],
      ]);
      expect(plan).toMatchObject({ state: 'cancelled', held: [] });
    },
    PLAN_TIMEOUT
  );

  it(
    'a cancel still waits for the drain when a full jobs cap of quick jobs comes after it',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN);
      advance(w, DRAIN + 50);
      cancelPlan(w, plan.id, 'Vendor late', 'mlefevre');
      // jdoe puts c001 in maintenance and takes it out, as many times as the cap holds jobs: each
      // is done at once, and the plan's drain, still running, is now the oldest job.
      for (let i = 0; i < w.caps.actions; i++) {
        if (i % 2 === 0) maintStart(w, ['c001'], 'Reseat the DIMM', 'jdoe');
        else maintStop(w, ['c001'], 'DIMM reseated', 'jdoe');
      }
      for (const at of [DRAIN + 200, DRAIN + 1000, DRAIN + 2000]) to(w, at);
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(
        entriesOf(w, plan)
          .map((e) => [e.action, fold(e.hosts), e.at])
          .slice(3)
      ).toEqual([['Resume', 'c[033-036]', DRAIN + 1000]]);
      expect(plan).toMatchObject({ state: 'cancelled', held: [] });
    },
    PLAN_TIMEOUT
  );

  it(
    'End now while the drain runs waits for it, then brings every node back',
    () => {
      const w = createWorld(NOW);
      // Drained at its start, as the seeds are: the drain still runs once the plan has started.
      const plan = createPlan(w, input({ drainAt: START }), 'alice');
      to(w, START);
      advance(w, START + 50);
      endPlan(w, plan.id, 'Done early', 'jdoe');
      // Its probe ends at START + 140, its drain at START + 640: the return waits for both.
      to(w, START + 200);
      expect(plan.state).toBe('running');
      expect(() => endPlan(w, plan.id, 'Again', 'jdoe')).toThrow(
        `Plan ${plan.id} is already ending.`
      );
      for (const at of [START + 1000, START + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      expect(steps(w, plan).slice(3)).toEqual([
        ['end now', 'c[033-036]', 'jdoe'],
        ['End maintenance', 'c[033-036]', 'bbui'],
        ['Resume', 'c[033-036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a start that puts no node in maintenance writes no entry',
    () => {
      const w = createWorld(NOW);
      maintStart(w, NODES, 'Rack PDU swap', 'jdoe');
      const plan = createPlan(w, input(), 'alice');
      to(w, START - 1);
      const revision = w.bbui.revision;
      to(w, START);
      expect(plan.state).toBe('running');
      expect(w.bbui.revision).toBe(revision + 1);
      for (const at of [END, END + 1000]) to(w, at);
      // Every node was left as jdoe had it: nothing started, nothing came back.
      expect(steps(w, plan).map(([action]) => action)).toEqual(['created', 'drained', 'ended']);
      expect(plan).toMatchObject({ state: 'ended', drained: [], maintained: [], held: [] });
      expect(NODES.map((name) => maintenanceBy(w, name))).toEqual(NODES.map(() => 'jdoe'));
    },
    PLAN_TIMEOUT
  );

  it(
    'a node put back in service before the start is left as it was, and the plan does nothing more on it',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      resume(w, ['c035'], 'jdoe');
      for (const at of [DRAIN + 2000, START]) to(w, at);
      expect(plan).toMatchObject({ state: 'running', maintained: ['c033', 'c034', 'c036'] });
      expect([maintenanceBy(w, 'c035'), drained(w, 'c035')]).toEqual([null, false]);
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(entriesOf(w, plan).map((e) => [e.action, fold(e.hosts), e.text])).toEqual([
        ['created', 'c[033-036]', 'PDU swap'],
        ['drained', 'c[033-036]', SIGNED],
        [
          START_MAINTENANCE,
          'c[033-036]',
          `${SIGNED}. Already back in service, left as it was: c035.`,
        ],
        ['End maintenance', 'c[033-034,036]', SIGNED],
        ['Resume', 'c[033-034,036]', SIGNED],
        ['ended', 'c[033-036]', SIGNED],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a node that somebody set down in Slurm is left alone, from the drain to the end',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      Object.assign(host(w, 'c035').slurm!, { down: true, reason: '[jdoe] DIMM', reasonAt: NOW });
      for (const at of [DRAIN, DRAIN + 1000, START, END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({
        state: 'ended',
        drained: ['c033', 'c034', 'c036'],
        maintained: ['c033', 'c034', 'c036'],
        held: [],
      });
      expect(host(w, 'c035').slurm).toMatchObject({ down: true, reason: '[jdoe] DIMM' });
      const text = `${SIGNED}. Already down, left as it was: c035.`;
      expect(entriesOf(w, plan).map((e) => [e.action, e.text])).toEqual([
        ['created', 'PDU swap'],
        ['drained', text],
        [START_MAINTENANCE, text],
        ['End maintenance', SIGNED],
        ['Resume', SIGNED],
        ['ended', SIGNED],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'one that is down as it does not answer is drained',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN - 1000);
      Object.assign(host(w, 'c035').slurm!, { down: true, reason: 'Not responding' });
      // Before its slurmd answers again.
      advance(w, DRAIN);
      expect(plan).toMatchObject({ drained: NODES, failed: [] });
      expect(entriesOf(w, plan).at(-1)).toMatchObject({ action: 'drained', text: SIGNED });
    },
    PLAN_TIMEOUT
  );

  it(
    'so is one put back while the drain still ran, and the journal says it once',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN);
      // The first of the four has had its turn, 160 ms after the drain began.
      advance(w, DRAIN + 200);
      expect(NODES.map((name) => drained(w, name))).toEqual([true, false, false, false]);
      host(w, 'c033').slurm!.drain = false;
      for (const at of [DRAIN + 1000, START]) to(w, at);
      expect(plan).toMatchObject({ drained: NODES, maintained: ['c034', 'c035', 'c036'] });
      expect([maintenanceBy(w, 'c033'), drained(w, 'c033')]).toEqual([null, false]);
      const texts = entriesOf(w, plan).map((e) => e.text);
      expect(texts.filter((text) => text.includes('c033'))).toEqual([
        `${SIGNED}. Already back in service, left as it was: c033.`,
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'so are all of them after a Start now, which starts no maintenance',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      missPlan(w, plan.id);
      resume(w, NODES, 'jdoe');
      for (const at of [DRAIN + 2000, START]) to(w, at);
      startPlan(w, plan.id, 'mlefevre');
      for (const at of [1000, 2000]) to(w, START + at);
      expect(plan).toMatchObject({ state: 'running', maintained: [], failed: [] });
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      const last = entriesOf(w, plan).at(-1)!;
      expect([last.action, last.text]).toEqual([
        'not started',
        `${SIGNED}. Already back in service, left as they were: c[033-036].`,
      ]);
      expect(isStart(last.action)).toBe(false);
    },
    PLAN_TIMEOUT
  );

  it(
    'a drain that failed on every node has drained none',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN - 1000);
      advance(w, DRAIN - 100);
      resume(w, NODES, 'jdoe');
      to(w, DRAIN + 1000);
      expect(plan).toMatchObject({ drainRan: true, drained: [], failed: NODES });
      to(w, START);
      // Nothing is left for the start, which says nothing.
      expect(entriesOf(w, plan).map((e) => [e.action, e.text])).toEqual([
        ['created', 'PDU swap'],
        ['failed', `${SIGNED}. Failed on c[033-036]: already in a running job.`],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a busy node is named in held, and the others go on',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      // jdoe's Resume of c034 still runs when the drain comes: the pack would refuse the call.
      to(w, DRAIN - 1000);
      advance(w, DRAIN - 100);
      resume(w, ['c034'], 'jdoe');
      to(w, DRAIN + 1000);
      expect(NODES.map((name) => drained(w, name))).toEqual([true, false, true, true]);
      expect(entriesOf(w, plan)[1].text).toBe(
        `${SIGNED}. Failed on c034: already in a running job.`
      );
      to(w, START);
      // It goes no further.
      expect(NODES.map((name) => maintenanceBy(w, name))).toEqual(['bbui', null, 'bbui', 'bbui']);
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['c034'], failed: ['c034'] });
      expect(steps(w, plan).slice(3)).toEqual([
        ['End maintenance', 'c[033,035-036]', 'bbui'],
        ['Resume', 'c[033,035-036]', 'bbui'],
        ['held', 'c034', 'bbui'],
      ]);
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
    },
    PLAN_TIMEOUT
  );

  it(
    'End now runs the end at once',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      expect(() => endPlan(w, plan.id, 'Done', 'jdoe')).toThrow(
        `Plan ${plan.id} is scheduled: only a running plan can be ended.`
      );
      to(w, START + 10 * MIN);
      endPlan(w, plan.id, ' Done early ', 'jdoe');
      // The end runs now, and the plan says when it ended.
      expect(plan).toMatchObject({ endsAt: START + 10 * MIN, probeJob: expect.any(String) });
      expect(() => endPlan(w, plan.id, 'Again', 'jdoe')).toThrow(
        `Plan ${plan.id} is already ending.`
      );
      for (const at of [START + 11 * MIN, START + 11 * MIN + 1000]) to(w, at);
      expect(plan.state).toBe('ended');
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      const count = entriesOf(w, plan).length;
      // The planned end does nothing.
      to(w, END + 2000);
      expect(entriesOf(w, plan)).toHaveLength(count);
      expect(entriesOf(w, plan).map((e) => [e.action, e.by, e.text])).toEqual([
        ['created', 'alice', 'PDU swap'],
        ['drained', 'bbui', SIGNED],
        [START_MAINTENANCE, 'bbui', SIGNED],
        ['end now', 'jdoe', 'Done early'],
        ['End maintenance', 'bbui', SIGNED],
        ['Resume', 'bbui', SIGNED],
        ['ended', 'bbui', SIGNED],
      ]);
      expect(() => endPlan(w, plan.id, 'Again', 'jdoe')).toThrow(
        `Plan ${plan.id} is ended: only a running plan can be ended.`
      );
      expect(() => endPlan(w, 'p-999', 'Done', 'jdoe')).toThrow('There is no plan p-999.');
    },
    PLAN_TIMEOUT
  );

  it(
    'End now on a held plan is refused, to a person and to the Director, and changes nothing',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, START);
      // c034 fails its probe at the end: the plan is held with it.
      host(w, 'c034').faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
      for (const at of [END, END + 1000, END + 2000]) to(w, at);
      expect(plan).toMatchObject({ state: 'held', held: ['c034'] });
      const before = structuredClone(w.bbui);
      const refused = `Plan ${plan.id} is held: only a running plan can be ended.`;
      expect(() => endPlan(w, plan.id, 'Disk swapped', 'jdoe')).toThrow(refused);
      expect(() => endPlanNow(w, plan.id)).toThrow(refused);
      expect(w.bbui).toEqual(before);
    },
    PLAN_TIMEOUT
  );

  const LATE = START + 10 * MIN;

  // The resume of another plan, which runs on c033 until the test ends it.
  function resumeOfAnother(w: World): World['actions'][number] {
    const job: World['actions'][number] = {
      ...w.actions[0]!,
      id: 'resume-of-another',
      action: 'resume',
      state: 'running',
      by: 'bbui',
      hosts: ['c033'],
    };
    w.actions.push(job);
    return job;
  }

  it(
    'a plan that waits for the nodes of another is not missed, however late',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ startsAt: DRAIN }), 'alice');
      const resuming = resumeOfAnother(w);
      for (const at of [DRAIN, DRAIN + 20 * MIN]) to(w, at);
      expect(plan).toMatchObject({ state: 'scheduled', drainRan: false });
      resuming.state = 'success';
      to(w, DRAIN + 21 * MIN);
      expect(plan).toMatchObject({ state: 'running', drained: NODES, maintained: NODES });
    },
    PLAN_TIMEOUT
  );

  it(
    'and is given up at its end, when it still waits for them',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      resumeOfAnother(w);
      for (const at of [DRAIN, START, END - 1000]) to(w, at);
      expect(plan).toMatchObject({ state: 'scheduled', drainRan: false });
      to(w, END);
      expect(plan).toMatchObject({ state: 'cancelled', cancelledAt: END, drained: [] });
      expect(steps(w, plan).slice(1)).toEqual([['cancelled', 'c[033-036]', 'bbui']]);
    },
    PLAN_TIMEOUT
  );

  it(
    'with its nodes given back, when it had drained them',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      for (const at of [DRAIN, DRAIN + MIN]) to(w, at);
      const resuming = resumeOfAnother(w);
      for (const at of [START, END - 1000]) to(w, at);
      expect(plan).toMatchObject({ state: 'scheduled', drained: NODES });
      resuming.state = 'success';
      for (const at of [0, 1000, 60_000]) to(w, END + at);
      expect(plan).toMatchObject({ state: 'cancelled', maintained: [], held: [] });
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(steps(w, plan).slice(2)).toEqual([
        ['cancelled', 'c[033-036]', 'bbui'],
        ['Resume', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'but a Drain only plan that drained them gives them back, when it waits beyond its end',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input({ kind: 'drain' }), 'alice');
      for (const at of [DRAIN, DRAIN + MIN]) to(w, at);
      expect(plan).toMatchObject({ state: 'scheduled', drained: NODES });
      const resuming = resumeOfAnother(w);
      for (const at of [START, END, END + MIN]) to(w, at);
      expect(plan.state).toBe('scheduled');
      resuming.state = 'success';
      for (const at of [1000, 2000, 60_000]) to(w, END + MIN + at);
      expect(plan).toMatchObject({ state: 'ended', held: [] });
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(steps(w, plan).slice(2)).toEqual([
        ['Resume', 'c[033-036]', 'bbui'],
        ['ended', 'c[033-036]', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a plan missed before its drain does nothing until Start now, which drains, starts, and keeps the end',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      expect(() => missPlan(w, 'p-999999')).toThrow();
      missPlan(w, plan.id);
      expect(() => missPlan(w, plan.id)).toThrow(/only a scheduled plan can be missed/);
      for (const at of [DRAIN + 1000, START, LATE]) to(w, at);
      expect(steps(w, plan)).toEqual([
        ['created', 'c[033-036]', 'alice'],
        ['not started', 'c[033-036]', 'bbui'],
      ]);
      expect(entriesOf(w, plan).at(-1)!.text).toBe('Not started: due at 2026-12-11 10:00 UTC');
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);

      startPlan(w, plan.id, 'mlefevre');
      for (const at of [1000, 2000, 3000]) to(w, LATE + at);
      expect(plan).toMatchObject({
        state: 'running',
        drainAt: LATE,
        startsAt: LATE,
        endsAt: END,
      });
      expect(NODES.every((name) => drained(w, name) && maintenanceBy(w, name) === 'bbui')).toBe(
        true
      );
      for (const at of [END - 1000, END, END + 5 * MIN, END + 6 * MIN]) to(w, at);
      expect(steps(w, plan).map(([action, , by]) => [action, by])).toEqual([
        ['created', 'alice'],
        ['not started', 'bbui'],
        ['start now', 'mlefevre'],
        ['drained', 'bbui'],
        [START_MAINTENANCE, 'bbui'],
        ['End maintenance', 'bbui'],
        ['Resume', 'bbui'],
        ['ended', 'bbui'],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'a plan missed after its drain starts without a second drain, or gives its nodes back when cancelled',
    () => {
      for (const cancel of [false, true]) {
        const w = createWorld(NOW);
        const plan = createPlan(w, input(), 'alice');
        to(w, DRAIN + 1000);
        missPlan(w, plan.id);
        // Its start is what it missed, and not its drain, at 10:00.
        expect(entriesOf(w, plan).at(-1)!.text).toBe('Not started: due at 2026-12-11 11:00 UTC');
        for (const at of [START, LATE]) to(w, at);
        expect(NODES.some((name) => maintenanceBy(w, name) !== null)).toBe(false);
        if (cancel) cancelPlan(w, plan.id, 'Vendor late', 'mlefevre');
        else startPlan(w, plan.id, 'mlefevre');
        for (const at of [1000, 2000, 3000]) to(w, LATE + at);
        expect(NODES.every((name) => drained(w, name))).toBe(!cancel);
        expect(plan).toMatchObject({ state: cancel ? 'cancelled' : 'running', drainAt: DRAIN });
        expect(entriesOf(w, plan).filter((e) => e.action === 'drained')).toHaveLength(1);
      }
    },
    PLAN_TIMEOUT
  );

  it.each([
    ['before its drain', NOW + 1000, []],
    ['after its drain', DRAIN + 1000, NODES],
  ])(
    'a plan missed %s and never started is given up at its end, and gives back what it drained',
    (_, missedAt, took) => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, missedAt);
      missPlan(w, plan.id, { from: DRAIN - 5 * MIN, to: DRAIN + 20 * MIN });
      expect(entriesOf(w, plan).at(-1)!.text).toContain(
        ' UTC, BBUI was down from 2026-12-11 09:55 to 2026-12-11 10:20 UTC'
      );
      to(w, END - 1000);
      expect(plan).toMatchObject({ state: 'waiting', drained: took });
      to(w, END);
      expect(plan).toMatchObject({ state: 'cancelled', cancelledAt: END });
      const own = entriesOf(w, plan).find((e) => e.action === 'cancelled')!;
      expect([own.text, own.by]).toEqual(['Not started before its end', 'bbui']);
      for (const at of [1000, 2000, 60_000]) to(w, END + at);
      expect(plan).toMatchObject({ returning: false, held: [] });
      expect(NODES.some((name) => drained(w, name))).toBe(false);
      expect(entriesOf(w, plan).filter((e) => e.action === 'Resume')).toHaveLength(took.length / 4);
      expect(entriesOf(w, plan).filter((e) => e.action === 'cancelled')).toHaveLength(1);
    },
    PLAN_TIMEOUT
  );

  it('refuses Start now once the end has passed, and changes nothing', () => {
    const w = createWorld(NOW);
    const plan = createPlan(w, input(), 'alice');
    missPlan(w, plan.id);
    w.now = END;
    const { revision, entries } = w.bbui;
    const before = { ...plan };
    const written = entries.length;
    expect(() => startPlan(w, plan.id, 'mlefevre')).toThrow(
      `The end of plan ${plan.id} has passed: it cannot be started.`
    );
    expect(plan).toEqual(before);
    expect(w.bbui).toMatchObject({ revision });
    expect(w.bbui.entries).toHaveLength(written);
  });

  it(
    'startPlanNow drains before it starts, and a move moves the revision',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, NOW + 10 * MIN);
      let revision = w.bbui.revision;
      startPlanNow(w, plan.id);
      expect(plan).toMatchObject({ drainAt: NOW + 10 * MIN, startsAt: NOW + 10 * MIN });
      expect(w.bbui.revision).toBe(revision + 1);
      to(w, NOW + 10 * MIN + 1000);
      expect(entriesOf(w, plan).map((e) => [e.action, e.at])).toEqual([
        ['created', NOW],
        ['drained', NOW + 10 * MIN],
        [START_MAINTENANCE, NOW + 10 * MIN],
      ]);
      expect(NODES.map((name) => [drained(w, name), maintenanceBy(w, name)])).toEqual(
        NODES.map(() => [true, 'bbui'])
      );
      // The old drain and start do nothing.
      to(w, START + 1000);
      expect(entriesOf(w, plan)).toHaveLength(3);
      expect(() => startPlanNow(w, plan.id)).toThrow(
        `Plan ${plan.id} is running: only a scheduled plan can start now.`
      );

      revision = w.bbui.revision;
      endPlanNow(w, plan.id);
      expect(plan.endsAt).toBe(START + 1000);
      expect(w.bbui.revision).toBe(revision + 1);
      for (const at of [START + 2000, START + 3000, START + 4000]) to(w, at);
      expect(plan.state).toBe('ended');
      expect(NODES.some((name) => drained(w, name) || maintenanceBy(w, name) !== null)).toBe(false);
      // The old end does nothing.
      const count = entriesOf(w, plan).length;
      to(w, END + 2000);
      expect(entriesOf(w, plan)).toHaveLength(count);
    },
    PLAN_TIMEOUT
  );

  it(
    'a plan started now after its drain keeps its drain time, and its end runs once',
    () => {
      const w = createWorld(NOW);
      const plan = createPlan(w, input(), 'alice');
      to(w, DRAIN + 1000);
      startPlanNow(w, plan.id);
      expect(plan).toMatchObject({ drainAt: DRAIN, startsAt: DRAIN + 1000, state: 'scheduled' });
      for (const at of [DRAIN + 2000, END, END + 1000, END + 2000]) to(w, at);
      // The end of the first schedule and the end of the move fall together: one probe, one return.
      const probes = w.actions.filter((j) => j.action === 'probe' && j.by === 'bbui');
      expect(probes).toHaveLength(1);
      expect(entriesOf(w, plan).map((e) => [e.action, e.at, e.outSince])).toEqual([
        ['created', NOW, undefined],
        ['drained', DRAIN, undefined],
        [START_MAINTENANCE, DRAIN + 1000, undefined],
        ['End maintenance', END + 1000, DRAIN],
        ['Resume', END + 1000, DRAIN],
        ['ended', END + 1000, undefined],
      ]);
    },
    PLAN_TIMEOUT
  );

  it(
    'the same world gives the same run, and nothing is drawn until a plan fires',
    () => {
      const run = () => {
        const w = createWorld(NOW);
        createPlan(w, input(), 'alice');
        to(w, START);
        host(w, 'c034').faults = { ssh_check_dmesg_errors: 'EXT4-fs error (device nvme0n1p3)' };
        for (const at of [END, END + 1000, END + 2000]) to(w, at);
        return {
          bbui: w.bbui,
          actions: w.actions,
          hosts: NODES.map((name) => [host(w, name).sup, host(w, name).slurm]),
        };
      };
      const first = run();
      expect(first).toEqual(run());
      expect(first.bbui.plans.at(-1)).toMatchObject({ state: 'held', held: ['c034'] });

      // Planning, and the worker with nothing to finish, draw no random number.
      const a = createWorld(NOW);
      const b = createWorld(NOW);
      createPlan(a, input(), 'alice');
      planWorker(a, a.now);
      expect(a.rand()).toBe(b.rand());
    },
    PLAN_TIMEOUT
  );
});

describe('the seeds', () => {
  it('three plans from the next UTC midnight, each draining at its start, created two days back', () => {
    const w = createWorld(NOW);
    const day = Date.UTC(2026, 11, 12);
    const at = (d: number, h: number) => day + d * DAY + h * HOUR;
    expect(
      w.bbui.plans.map((p) => [
        p.reason,
        p.kind,
        fold(p.hosts),
        p.by,
        p.assignee,
        p.drainAt,
        p.startsAt,
        p.endsAt,
        p.state,
      ])
    ).toEqual([
      [
        'rack r02 firmware',
        'maintenance',
        'c[033-064]',
        'mlefevre',
        'mlefevre',
        at(0, 8),
        at(0, 8),
        at(0, 12),
        'scheduled',
      ],
      [
        'Storage move',
        'drain',
        'c[353-368]',
        'alice',
        'alice',
        at(1, 12),
        at(1, 12),
        at(1, 16),
        'scheduled',
      ],
      [
        'Slurm 24.05.5 on partition gpu',
        'update',
        'g[001-032]',
        'jdoe',
        'jdoe',
        at(2, 8),
        at(2, 8),
        at(2, 14),
        'scheduled',
      ],
    ]);
    const created = w.bbui.entries.filter((e) => e.kind === 'plan');
    expect(created.map((e) => [e.plan, e.action, e.by, e.text, e.at]).reverse()).toEqual(
      w.bbui.plans.map((p) => [p.id, 'created', p.by, p.reason, NOW - 2 * DAY])
    );
  });

  it('no seeded timer fires within 8 h', () => {
    for (const now of [NOW, Date.UTC(2026, 11, 11, 23, 59, 59, 999)]) {
      const w = createWorld(now);
      expect(w.bbui.plans).toHaveLength(3);
      for (const p of w.bbui.plans) expect(p.drainAt - now).toBeGreaterThanOrEqual(8 * HOUR);
      // The timers due within 8 h run, by their due times: no step of a plan among them.
      const entries = w.bbui.entries.length;
      advance(w, now + 8 * HOUR - 1);
      expect(w.bbui.plans.map((p) => [p.state, p.drainRan])).toEqual(
        Array(3).fill(['scheduled', false])
      );
      expect(w.bbui.entries).toHaveLength(entries);
    }
  });
});

describe('planWorker', () => {
  it('runs just before the store worker', () => {
    expect(STEPS.slice(-2)).toEqual([planWorker, bbuiWorker]);
  });

  it('uses no real clock, random source or timer', () => {
    const text = readFileSync('src/sim/planner.ts', 'utf8');
    expect(text).not.toMatch(/Date\.now|Math\.random|setTimeout|setInterval/);
  });
});

describe('two plans that touch', () => {
  const second = {
    reason: 'Second',
    drainAt: END,
    startsAt: END + 10 * MIN,
    endsAt: END + 2 * HOUR,
  };
  const play = (w: World, until: number, step: number) => {
    for (let at = w.now + step; at <= until; at += step) to(w, at);
  };

  it.each([
    ['older', 'maintenance'],
    ['newer', 'maintenance'],
    ['newer', 'drain'],
  ] as const)(
    'the %s one drains the nodes once the other, a %s, has given them back',
    (age, kind) => {
      const w = createWorld(NOW);
      const next = () => createPlan(w, input(second), 'alice');
      const older = age === 'older' ? next() : null;
      const first = createPlan(w, input({ kind }), 'alice');
      const plan = older ?? next();
      play(w, END + 5 * MIN, MIN);
      expect(first).toMatchObject({ state: 'ended', held: [] });
      expect(plan).toMatchObject({ state: 'scheduled', drained: NODES, failed: [] });
      play(w, END + 11 * MIN, MIN);
      expect(plan).toMatchObject({ state: 'running', maintained: NODES, failed: [] });
      for (const name of NODES) expect(host(w, name).slurm!.reason).toContain('Second');
    },
    PLAN_TIMEOUT
  );

  it(
    'a plan made as another returns from its cancel waits for it',
    () => {
      const w = createWorld(NOW);
      const first = createPlan(w, input({ drainAt: NOW }), 'alice');
      play(w, NOW + 10 * MIN, 10_000);
      cancelPlan(w, first.id, 'Postponed', 'alice');
      const at = w.now;
      const times = { drainAt: at, startsAt: at + HOUR, endsAt: at + 2 * HOUR };
      const plan = createPlan(w, input({ ...times, reason: 'Second' }), 'alice');
      play(w, at + 5 * MIN, 10_000);
      expect(plan).toMatchObject({ state: 'scheduled', drained: NODES, failed: [] });
      play(w, at + HOUR + MIN, MIN);
      expect(plan).toMatchObject({ state: 'running', maintained: NODES });
    },
    PLAN_TIMEOUT
  );
});
