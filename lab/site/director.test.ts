import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreError, Unconfirmed } from '../../src/store/errors';
import type { PlanInput } from '../../src/data/plans';
import { createWorld } from '../../src/sim/world';
import { startClock } from './clock';
import {
  bbuiStore,
  createLabDirector,
  LAB_AUTOPLAY_MS,
  labActions,
  labStore,
  type BbuiWrites,
} from './director';
import { createWorldRef, type WorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

const SWAP = { text: 'GPU 2 swapped', part: null, serial: null, ticket: 'RMA #4471' };

let ref: WorldRef;
/** What BBUI was sent, by whom. */
let sent: unknown[][];
let logged: string[];

const bbui = (user: string): BbuiWrites => ({
  async claim(hosts, takeOver) {
    sent.push([user, 'claim', hosts, takeOver]);
    return hosts;
  },
  async addLogbookEntry(...entry) {
    sent.push([user, 'logbook', ...entry]);
    return 'l-1';
  },
  async plan(input) {
    sent.push([user, 'plan', input]);
    return 'p-3';
  },
  async endPlan(...end) {
    sent.push([user, 'end', ...end]);
  },
});
const log = (line: string) => void logged.push(line);

beforeEach(() => {
  ref = createWorldRef(createWorld(NOW));
  sent = [];
  logged = [];
});

describe('the lab actions', () => {
  it('start a pack job and write its AUDIT line, as the pack does', () => {
    const id = labActions(ref.get).probe(['c001'], 'jdoe');
    const w = ref.get();
    expect(w.actions.some((j) => j.id === id && j.pack === 'supervision')).toBe(true);
    expect(w.journal[0].line).toContain('user="jdoe"');
    expect(w.journal[0].line).toContain('AUDIT');
  });

  it('read the world at each call, so a reset is followed', () => {
    const actions = labActions(ref.get);
    ref.renew(NOW + 1000);
    const id = actions.probe(['c001'], 'jdoe');
    expect(ref.get().actions.some((j) => j.id === id)).toBe(true);
  });

  it('refuse a silence: silences go to Alertmanager', () => {
    const actions = labActions(ref.get);
    const message = 'In the lab, silences go to Alertmanager';
    expect(() => actions.silence({ endsAt: NOW, comment: 'x' }, 'jdoe')).toThrow(message);
    expect(() => actions.expireSilence('s-1')).toThrow(message);
  });
});

describe('the lab store', () => {
  it('sends the claim and the logbook entry to BBUI, as their user, and not to the world', () => {
    const { bbui: before } = structuredClone({ bbui: ref.get().bbui });
    const store = labStore(bbui, log);
    store.claim(['g042'], 'jdoe', false);
    store.addLogbookEntry('g042', SWAP, 'mlefevre');
    expect(sent).toEqual([
      ['jdoe', 'claim', ['g042'], false],
      ['mlefevre', 'logbook', 'g042', SWAP],
    ]);
    expect(ref.get().bbui).toEqual(before);
  });

  it('logs a refusal in one line, and the step goes on', async () => {
    const refusing = (user: string): BbuiWrites => ({
      ...bbui(user),
      claim: () => Promise.reject(new StoreError('unknown', 'g042 is not in the inventory')),
      addLogbookEntry() {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
      },
    });
    const store = labStore(refusing, log);
    expect(() => store.claim(['g042'], 'jdoe', false)).not.toThrow();
    expect(() => store.addLogbookEntry('g042', SWAP, 'jdoe')).not.toThrow();
    await vi.waitFor(() => expect(logged).toHaveLength(2));
    expect(logged.toSorted()).toEqual([
      "BBUI did not take jdoe's claim on g042: g042 is not in the inventory",
      "BBUI did not take jdoe's logbook entry on g042: fetch failed: connect ECONNREFUSED",
    ]);
  });

  it('logs a write that may have been saved as such, with what was lost', async () => {
    const lost = [
      new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') }),
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      new Error('BBUI answered 502'),
    ];
    for (const cause of lost) {
      const unsure = (user: string): BbuiWrites => ({
        ...bbui(user),
        claim: () => Promise.reject(new Unconfirmed(cause)),
      });
      labStore(unsure, log).claim(['g042'], 'jdoe', false);
    }
    await vi.waitFor(() => expect(logged).toHaveLength(3));
    expect(logged).toEqual([
      "BBUI did not confirm jdoe's claim on g042: fetch failed: connect ECONNREFUSED",
      "BBUI did not confirm jdoe's claim on g042: timed out after 10000 ms",
      "BBUI did not confirm jdoe's claim on g042: BBUI answered 502",
    ]);
  });

  it('logs a claim that takes nothing, and not one that does', async () => {
    const held = (user: string): BbuiWrites => ({ ...bbui(user), claim: async () => [] });
    labStore(bbui, log).claim(['g041'], 'jdoe', false);
    labStore(held, log).claim(['g042'], 'jdoe', false);
    await vi.waitFor(() => expect(logged).not.toEqual([]));
    expect(logged).toEqual([
      "BBUI took nothing for jdoe's claim on g042: someone holds it already",
    ]);
  });

  describe('and the plan of the scenario', () => {
    const MINUTE = 60_000;
    const startsAt = NOW + 10 * MINUTE;
    const UPDATE: PlanInput = {
      kind: 'update',
      hosts: ['c065', 'c066'],
      reason: 'BIOS 2.19 update',
      drainAt: startsAt,
      startsAt,
      endsAt: startsAt + 10 * MINUTE,
      assignee: 'jdoe',
    };
    const NO_PLAN = 'BBUI has not said that it took the one of the first step';

    it('sends it to BBUI, as its user, and starts nothing: the log says when BBUI does', async () => {
      const store = labStore(bbui, log);
      store.plan(UPDATE, 'jdoe');
      expect(sent).toEqual([['jdoe', 'plan', UPDATE]]);
      store.planStarts();
      await vi.waitFor(() => expect(logged).not.toEqual([]));
      expect(logged).toEqual([
        'BBUI starts plan p-3 by itself, at 2026-12-11 09:10 UTC: the step moves nothing',
      ]);
      expect(sent).toHaveLength(1);
    });

    it('ends the one that BBUI gave, though its id comes after the step', async () => {
      let answer = (_id: string) => {};
      const slow = (user: string): BbuiWrites => ({
        ...bbui(user),
        plan: () => new Promise((resolve) => (answer = resolve)),
      });
      const store = labStore(slow, log);
      store.plan(UPDATE, 'jdoe');
      store.planEnds();
      expect(sent).toEqual([]);
      answer('p-12');
      await vi.waitFor(() => expect(sent).not.toEqual([]));
      expect(sent).toEqual([['jdoe', 'end', 'p-12', 'The update is done']]);
      expect(logged).toEqual([]);
    });

    it('logs the refusal to end one that has not started', async () => {
      const refused = 'Plan p-3 is scheduled: only a running plan can be ended.';
      const early = (user: string): BbuiWrites => ({
        ...bbui(user),
        endPlan: () => Promise.reject(new StoreError('conflict', refused)),
      });
      const store = labStore(early, log);
      store.plan(UPDATE, 'jdoe');
      expect(() => store.planEnds()).not.toThrow();
      await vi.waitFor(() => expect(logged).not.toEqual([]));
      expect(logged).toEqual([`BBUI did not take the end of plan p-3: ${refused}`]);
    });

    it('ends no other plan when BBUI refuses it: the one in the way may be of a person', async () => {
      const refused = 'c065 is in "BIOS 2.19 update" from 2026-12-11 09:02 to 09:22 UTC.';
      let isHeld = false;
      const held = (user: string): BbuiWrites => ({
        ...bbui(user),
        plan: (input) =>
          isHeld
            ? Promise.reject(new StoreError('conflict', refused))
            : Promise.resolve(bbui(user).plan(input)),
      });
      const store = labStore(held, log);
      // It took one before: the run that follows forgets it.
      store.plan(UPDATE, 'jdoe');
      isHeld = true;
      store.plan(UPDATE, 'jdoe');
      store.planStarts();
      store.planEnds();
      await vi.waitFor(() => expect(logged).toHaveLength(3));
      expect(logged).toEqual([
        `BBUI did not take jdoe's plan on c[065-066]: ${refused}`,
        `no plan to start: ${NO_PLAN}`,
        `no plan to end: ${NO_PLAN}`,
      ]);
      expect(sent.map(([, what]) => what)).toEqual(['plan']);
    });
  });
});

describe("BBUI's store for the lab", () => {
  let server: Server;
  let asked: { url?: string; method?: string; authorization?: string }[];

  beforeEach(async () => {
    asked = [];
    server = createServer((req, res) => {
      const { url, method, headers } = req;
      asked.push({ url, method, authorization: headers.authorization });
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":"c-1","hosts":"g042","user":"jdoe","since":"2026-12-11T09:00:00.000Z"}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("logs in with the user's lab password, under BBUI's base path", async () => {
    const { port } = server.address() as AddressInfo;
    const store = bbuiStore(`http://127.0.0.1:${port}`)('jdoe');
    expect(await store.claim(['g042'], false)).toEqual(['g042']);
    const authorization = `Basic ${btoa('jdoe:jdoe-lab')}`;
    expect(asked).toEqual([{ url: '/webui/bbui/api/v1/claims', method: 'PUT', authorization }]);
  });

  it('gives up a read when its caller does', async () => {
    const { port } = server.address() as AddressInfo;
    const store = bbuiStore(`http://127.0.0.1:${port}`)('jdoe');
    const read = Promise.resolve(store.host('g042', AbortSignal.abort()));
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(asked).toEqual([]);
  });
});

describe('the lab Director', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('plays one step every 45 s on the site clock', () => {
    expect(LAB_AUTOPLAY_MS).toBe(45_000);
    const clock = startClock(
      ref.get,
      () => {},
      () => {}
    );
    try {
      const store = labStore(bbui, log);
      const director = createLabDirector({ ref, now: Date.now, store, afterWrite: clock.rearm });
      director.select('rack');
      director.autoplay(true);
      expect(director.getState().step).toBe(0);
      vi.advanceTimersByTime(44_999);
      expect(director.getState().step).toBe(0);
      vi.advanceTimersByTime(1);
      expect(director.getState().step).toBe(1);
    } finally {
      clock.stop();
    }
  });

  it('rebuilds the world through the reference, at now', () => {
    const store = labStore(bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    const before = ref.get();
    vi.setSystemTime(NOW + 5000);
    director.reset();
    expect(ref.get()).not.toBe(before);
    expect(ref.get().runStart).toBe(NOW + 5000);
  });

  it('keeps the size of its site', () => {
    const store = labStore(bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    const before = ref.get();
    expect(director.getState().size).toBe('medium');
    expect(() => director.setSize('small')).toThrow('This demo keeps its size.');
    expect(ref.get()).toBe(before);
  });

  it('writes the gpu scenario to BBUI: the claim, then the swap', () => {
    const store = labStore(bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    director.select('gpu');
    for (let step = 0; step < 6; step++) director.next();
    expect(director.getState()).toMatchObject({ step: 5, error: null });
    expect(sent.map(([user, what, on]) => [user, what, on])).toEqual([
      ['jdoe', 'claim', ['g042']],
      ['jdoe', 'logbook', 'g042'],
    ]);
  });

  it('plays the plan scenario to its end on autoplay, with its plan in BBUI and none in the world', async () => {
    const early = (user: string): BbuiWrites => ({
      ...bbui(user),
      endPlan: () => Promise.reject(new StoreError('conflict', 'Plan p-3 is scheduled')),
    });
    const clock = startClock(
      ref.get,
      () => {},
      () => {}
    );
    try {
      const store = labStore(early, log);
      const director = createLabDirector({ ref, now: Date.now, store, afterWrite: clock.rearm });
      const { plans } = structuredClone({ plans: ref.get().bbui.plans });
      director.select('plan');
      director.autoplay(true);
      const startsAt = NOW + 600_000;
      const plan = { kind: 'update', reason: 'BIOS 2.19 update', drainAt: startsAt, startsAt };
      const hosts = ['c065', 'c066', 'c067', 'c068'];
      expect(sent).toEqual([
        ['jdoe', 'plan', { ...plan, hosts, endsAt: startsAt + 600_000, assignee: 'jdoe' }],
      ]);
      await vi.advanceTimersByTimeAsync(4 * LAB_AUTOPLAY_MS);
      expect(director.getState()).toMatchObject({ step: 3, auto: false, error: null });
      expect(logged).toEqual([
        'BBUI starts plan p-3 by itself, at 2026-12-11 09:10 UTC: the step moves nothing',
        'BBUI did not take the end of plan p-3: Plan p-3 is scheduled',
      ]);
      expect(ref.get().bbui.plans.map(({ id }) => id)).toEqual(plans.map(({ id }) => id));
      for (const name of hosts) {
        const { slurm, sup } = ref.get().byName.get(name)!;
        expect([slurm!.drain, sup.maintenance]).toEqual([false, null]);
      }
    } finally {
      clock.stop();
    }
  });
});
