import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreError, Unconfirmed } from '../../src/store/errors';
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
    const store = labStore(ref.get, bbui, log);
    store.claim(['g042'], 'jdoe', false);
    store.addLogbookEntry('g042', SWAP, 'mlefevre');
    expect(sent).toEqual([
      ['jdoe', 'claim', ['g042'], false],
      ['mlefevre', 'logbook', 'g042', SWAP],
    ]);
    expect(ref.get().bbui).toEqual(before);
  });

  it('logs a refusal in one line, and the step goes on', async () => {
    const refusing = (): BbuiWrites => ({
      claim: () => Promise.reject(new StoreError('unknown', 'g042 is not in the inventory')),
      addLogbookEntry() {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
      },
    });
    const store = labStore(ref.get, refusing, log);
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
      labStore(ref.get, unsure, log).claim(['g042'], 'jdoe', false);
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
    labStore(ref.get, bbui, log).claim(['g041'], 'jdoe', false);
    labStore(ref.get, held, log).claim(['g042'], 'jdoe', false);
    await vi.waitFor(() => expect(logged).not.toEqual([]));
    expect(logged).toEqual([
      "BBUI took nothing for jdoe's claim on g042: someone holds it already",
    ]);
  });

  it('keeps the plan in the simulated store', () => {
    const hour = 3_600_000;
    const startsAt = NOW + hour;
    const id = labStore(ref.get, bbui, log).plan(
      {
        kind: 'update',
        hosts: ['c065'],
        reason: 'BIOS 2.19 update',
        drainAt: startsAt,
        startsAt,
        endsAt: startsAt + hour,
        assignee: 'jdoe',
      },
      'jdoe'
    );
    expect(ref.get().bbui.plans.some((plan) => plan.id === id)).toBe(true);
    expect(sent).toEqual([]);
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
      const store = labStore(ref.get, bbui, log);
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
    const store = labStore(ref.get, bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    const before = ref.get();
    vi.setSystemTime(NOW + 5000);
    director.reset();
    expect(ref.get()).not.toBe(before);
    expect(ref.get().runStart).toBe(NOW + 5000);
  });

  it('keeps the size of its site', () => {
    const store = labStore(ref.get, bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    const before = ref.get();
    expect(director.getState().size).toBe('medium');
    expect(() => director.setSize('small')).toThrow('This demo keeps its size.');
    expect(ref.get()).toBe(before);
  });

  it('writes the gpu scenario to BBUI: the claim, then the swap', () => {
    const store = labStore(ref.get, bbui, log);
    const director = createLabDirector({ ref, now: Date.now, store, afterWrite: () => {} });
    director.select('gpu');
    for (let step = 0; step < 6; step++) director.next();
    expect(director.getState()).toMatchObject({ step: 5, error: null });
    expect(sent.map(([user, what, on]) => [user, what, on])).toEqual([
      ['jdoe', 'claim', ['g042']],
      ['jdoe', 'logbook', 'g042'],
    ]);
  });
});
