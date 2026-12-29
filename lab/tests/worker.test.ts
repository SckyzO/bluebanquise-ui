import { expect, it } from 'vitest';
import { call, HTTP, PASSWORDS } from './lab';

// BBUI's worker, with its own account on the packs behind Apache. The claims it ends take more than
// 2 minutes: slow/claims.test.ts has them.

it('holds the lease, reads the packs with its account and ticks', async () => {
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
});
