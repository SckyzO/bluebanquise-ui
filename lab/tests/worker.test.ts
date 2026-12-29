import { expect, it } from 'vitest';
import { call, HTTP, PASSWORDS } from './lab';

// BBUI's worker, with its own account on the packs behind Apache. The claims it ends take more than
// 2 minutes: slow/claims.test.ts has them.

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
