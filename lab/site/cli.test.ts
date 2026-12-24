import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Director } from '../../src/sim/director';
import { power } from '../../src/sim/operation';
import { createWorld } from '../../src/sim/world';
import { printLine, resetCommand, scenarioCommand } from './cli';
import { createLabDirector, labStore } from './director';
import { createControlHandler } from './http/control';
import { readPage } from './http/page';
import { createNotifications } from './notifications';
import { createProposed } from './proposed';
import { createWorldRef, type WorldRef } from './world';

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), 'control');
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const NO_STEP_LEFT = 'lab-scenario: GPU failure on g042 has no step left';
const STEP_1 = 'GPU failure on g042: step 1 of 8, GPU 2 of g042 overheats';
// Nothing here reads what the scenarios write in BBUI.
const bbui = () => ({ claim: () => [], addLogbookEntry: () => 'l-1' });

let server: Server;
let base: string;
let ref: WorldRef;
let director: Director;
let lines: string[];

beforeEach(async () => {
  ref = createWorldRef(createWorld(NOW));
  lines = [];
  const now = () => NOW;
  const store = labStore(ref.get, bbui, () => undefined);
  director = createLabDirector({ ref, now, store, afterWrite: () => undefined });
  server = createServer(
    createControlHandler({
      world: ref.get,
      director,
      proposed: createProposed(true),
      notifications: createNotifications(),
      health: () => Promise.resolve({ ok: true, parts: [] }),
      stepAlert: () => Promise.reject(new Error('not used')),
      links: { grafana: null, prometheus: null, alertmanager: null },
      page: readPage(PAGE_DIR),
      now,
      log: () => undefined,
      afterWrite: () => undefined,
    })
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

const deps = () => ({ fetch, print: (line: string) => lines.push(line) });
const scenario = (id: string, auto = false) => scenarioCommand(base, id, auto, deps());
const expectText = (id: string, step: number) =>
  `Expect: ${director.scenarios.find((s) => s.id === id)!.steps[step].expect.text}`;

describe('scenarioCommand', () => {
  it('selects the scenario and plays its first step, with what to expect', async () => {
    expect(await scenario('gpu')).toBe(0);
    expect(lines).toEqual([STEP_1, expectText('gpu', 0)]);
    expect(director.getState().step).toBe(0);
  });

  it('plays the next step on the second run, with no new select', async () => {
    await scenario('gpu');
    lines.length = 0;
    expect(await scenario('gpu')).toBe(0);
    expect(lines[0]).toMatch(/^GPU failure on g042: step 2 of 8, /);
    expect(lines[1]).toBe(expectText('gpu', 1));
  });

  it('starts another scenario again at its first step', async () => {
    await scenario('rack');
    await scenario('rack');
    lines.length = 0;
    expect(await scenario('gpu')).toBe(0);
    expect(lines[0]).toBe(STEP_1);
  });

  it('turns autoplay on, and says it first', async () => {
    expect(await scenario('gpu', true)).toBe(0);
    expect(lines).toEqual(['Autoplay on: a step every 45 s.', STEP_1, expectText('gpu', 0)]);
    expect(director.getState().auto).toBe(true);
  });

  it('refuses autoplay at the last step, with no Autoplay line', async () => {
    for (let i = 0; i < 8; i++) await scenario('gpu');
    lines.length = 0;
    expect(await scenario('gpu', true)).toBe(1);
    expect(lines).toEqual([NO_STEP_LEFT]);
  });

  it("prints the pack's refusal of the step autoplay runs at once", async () => {
    for (let i = 0; i < 5; i++) await scenario('gpu');
    power(ref.get(), ['g042'], 'reset', 'mlefevre');
    lines.length = 0;
    expect(await scenario('gpu', true)).toBe(1);
    expect(lines).toEqual(['lab-scenario: Already in a running job, wait for its end: g042']);
    expect(director.getState()).toMatchObject({ step: 4, auto: false });
  });

  it('posts nothing when autoplay is already on for that scenario', async () => {
    await scenario('gpu', true);
    lines.length = 0;
    expect(await scenario('gpu', true)).toBe(0);
    expect(lines).toEqual(['Autoplay is already on: GPU failure on g042, step 1 of 8.']);
    expect(director.getState().step).toBe(0);
  });

  it('refuses a step past the last', async () => {
    for (let i = 0; i < 8; i++) await scenario('gpu');
    lines.length = 0;
    expect(await scenario('gpu')).toBe(1);
    expect(lines).toEqual([NO_STEP_LEFT]);
  });

  it('refuses an unknown scenario with the API words', async () => {
    expect(await scenario('nope')).toBe(1);
    expect(lines).toEqual(['lab-scenario: Unknown scenario nope: gpu, rack, plan']);
  });

  it('says so when the control API does not answer', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const dead = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    expect(await scenarioCommand(dead, 'gpu', false, deps())).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0].startsWith('lab-scenario: the control API does not answer:')).toBe(true);
  });
});

describe('the answers the CLI cannot trust', () => {
  it('fails cleanly when another writer switches the scenario before the next step', async () => {
    const switching: typeof fetch = async (url, init) => {
      if (String(url).endsWith('/scenario/next')) {
        await fetch(`${base}/lab/api/scenario`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 'rack' }),
        });
      }
      return fetch(url, init);
    };
    const code = await scenarioCommand(base, 'gpu', false, {
      fetch: switching,
      print: (line) => lines.push(line),
    });
    expect(code).toBe(1);
    expect(lines).toEqual([
      'lab-scenario: another writer switched the lab to rack meanwhile: run it again',
    ]);
  });

  it("prints the refusal of autoplay's first step, before any step has run", async () => {
    const refusing: typeof fetch = async (url, init) => {
      const res = await fetch(url, init);
      if (!String(url).endsWith('/scenario/autoplay')) return res;
      const state = (await res.json()) as Record<string, unknown>;
      const refused = { ...state, step: -1, auto: false, error: 'g042 is not latched' };
      return new Response(JSON.stringify(refused), { status: 200 });
    };
    const code = await scenarioCommand(base, 'gpu', true, {
      fetch: refusing,
      print: (line) => lines.push(line),
    });
    expect(code).toBe(1);
    expect(lines).toEqual(['lab-scenario: g042 is not latched']);
  });

  it('fails cleanly on an answer that is not JSON', async () => {
    const stub: typeof fetch = () => Promise.resolve(new Response('<html>', { status: 200 }));
    expect(
      await scenarioCommand(base, 'gpu', false, { fetch: stub, print: (l) => lines.push(l) })
    ).toBe(1);
    expect(lines).toEqual(['lab-scenario: the control API answered 200 with no JSON']);
  });

  it('gives every request a timeout, and reports one as no answer', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const stub: typeof fetch = (_url, init) => {
      signals.push(init?.signal);
      return Promise.reject(new DOMException('The operation timed out', 'TimeoutError'));
    };
    expect(
      await scenarioCommand(base, 'gpu', false, { fetch: stub, print: (l) => lines.push(l) })
    ).toBe(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([
      'lab-scenario: the control API does not answer: The operation timed out',
    ]);
  });
});

describe('resetCommand', () => {
  it('renews the world and the Director', async () => {
    await scenario('gpu');
    const before = ref.get();
    lines.length = 0;
    expect(await resetCommand(base, deps())).toBe(0);
    expect(lines).toEqual([
      'The world is new, from seed 20261211; Prometheus, Alertmanager and Loki keep their data.',
    ]);
    expect(ref.get()).not.toBe(before);
    expect(director.getState().scenario).toBeNull();
  });

  it('says so when the control API does not answer', async () => {
    const failing = {
      fetch: () => Promise.reject(new Error('boom')),
      print: (line: string) => lines.push(line),
    };
    expect(await resetCommand(base, failing)).toBe(1);
    expect(lines).toEqual(['lab-reset: the control API does not answer: boom']);
  });
});

describe('printLine', () => {
  it('writes the line to stdout as it is, with no prefix', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      printLine('Expect: g042 reboots.');
      expect(write.mock.calls).toEqual([['Expect: g042 reboots.\n']]);
    } finally {
      write.mockRestore();
    }
  });
});
