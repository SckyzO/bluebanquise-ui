import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BbuiPlan, SupervisionHosts } from '../../src/data/wire';
import {
  bbui,
  bbuiPlans,
  call,
  control,
  firstSeen,
  HTTP,
  PASSWORDS,
  planEntries,
  resetWorld,
  stopPlans,
} from './lab';

// BBUI's worker, with its own account on the packs behind Apache. The claims it ends take more than
// 2 minutes, and a plan starts 5 minutes after it is made at the earliest: slow/claims.test.ts and
// slow/plans.test.ts have them. slow/firstSeen.test.ts has a failure that ends.

/** The reads of the worker that gave nothing, by source, as Prometheus has them. */
async function readErrors(): Promise<string[]> {
  const res = await call('http://bbui:8099/metrics');
  expect(res.status).toBe(200);
  return (await res.text()).split('\n').filter((line) => line.startsWith('bbui_pack_read_errors'));
}

it('holds the lease, reads every source with its account and ticks', async () => {
  const worker = async () => {
    const url = `${HTTP}/webui/bbui/api/v1/status`;
    const res = await call(url, { user: 'akim', password: PASSWORDS.akim });
    expect(res.status).toBe(200);
    return ((await res.json()) as { worker: { last_tick: string | null } }).worker;
  };
  await expect.poll(async () => (await worker()).last_tick, { timeout: 30_000 }).not.toBeNull();
  const first = await worker();
  expect(first).toMatchObject({ leader: true, fault: null });
  // A tick every 10 s.
  await expect
    .poll(async () => (await worker()).last_tick, { timeout: 30_000 })
    .not.toBe(first.last_tick);
  // A round every 30 s: this time has one at least, and all its reads got their answer.
  const errors = await readErrors();
  expect(errors).toHaveLength(5);
  const since = Date.now();
  await expect
    .poll(async () => Date.parse((await worker()).last_tick!), { timeout: 60_000 })
    .toBeGreaterThan(since + 35_000);
  expect(await readErrors()).toEqual(errors);
}, 150_000);

it('keeps when the checks that fail were first seen, with no page open', async () => {
  const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };
  const failing = async () => {
    const res = await call(`${HTTP}/webui/supervision/api/hosts`, jdoe);
    expect(res.status).toBe(200);
    const { hosts } = (await res.json()) as SupervisionHosts;
    return hosts.filter(({ failed }) => failed.length > 0);
  };
  expect(await failing()).not.toEqual([]);
  // The browser tests come after these, so nothing but the worker reports one. It reads the lists of
  // the packs every 2 minutes at most, after a round of 30 s.
  const undated = async () => {
    const seen = Object.keys(await firstSeen());
    const isDated = (host: string) => seen.some((key) => key.startsWith(`${host}|check:`));
    return (await failing()).map(({ host }) => host).filter((host) => !isDated(host));
  };
  await expect.poll(undated, { timeout: 180_000, interval: 2_000 }).toEqual([]);
  for (const at of Object.values(await firstSeen())) {
    expect(Date.parse(at)).toBeLessThanOrEqual(Date.now());
  }
}, 200_000);

describe('the plan scenario', () => {
  const NODES = 'c[065-068]';
  const startAgain = async () => {
    await stopPlans(NODES);
    await resetWorld();
  };
  beforeAll(startAgain);
  afterAll(startAgain);

  it("leaves jdoe's plan in BBUI, which a cancel ends before its time", async () => {
    const before = new Set((await bbuiPlans()).map(({ id }) => id));
    const added = async () => (await bbuiPlans()).filter(({ id }) => !before.has(id));
    expect((await control('scenario', { id: 'plan' })).status).toBe(200);
    expect(await (await control('scenario/next', {})).json()).toMatchObject({ error: null });
    // The step does not wait for BBUI.
    await expect.poll(async () => (await added()).length, { timeout: 15_000 }).toBe(1);

    const [plan] = await added();
    const { id, drain_at: drainAt, starts_at: startsAt, ends_at: endsAt } = plan!;
    const update: Partial<BbuiPlan> = {
      kind: 'update',
      hosts: NODES,
      reason: 'BIOS 2.19 update',
      assignee: 'jdoe',
      author: 'jdoe',
    };
    expect(plan).toMatchObject({ ...update, state: 'scheduled', held: null });
    expect(drainAt).toBe(startsAt);
    expect(Date.parse(endsAt) - Date.parse(startsAt)).toBe(10 * 60_000);

    const reason = 'Cancelled by the lab test';
    const cancelled = await bbui(`plans/${id}/cancel`, { reason });
    expect(cancelled.status, await cancelled.clone().text()).toBe(200);
    expect(await cancelled.json()).toMatchObject({ id, state: 'cancelled', held: null });
    const entries = await planEntries(id);
    expect(entries.map(({ action, author, text }) => [action, author, text])).toEqual([
      ['created', 'jdoe', 'BIOS 2.19 update'],
      ['cancelled', 'jdoe', reason],
    ]);
  });
});
