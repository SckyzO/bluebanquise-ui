import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BbuiHostRecord, BbuiJournalPage } from '../../../src/data/wire';
import { amAlerts, call, control, HTTP, PASSWORDS, resetWorld } from '../lab';

// The gpu scenario from its claim to its end: BBUI's worker ends jdoe's claim on g042 once the node
// is back, and leaves the one on a host that is still down.

const API = `${HTTP}/webui/bbui/api/v1/`;
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };
const DOWN = 'c212';

const release = (hosts: string) =>
  call(`${API}claims/release`, { ...jdoe, method: 'POST', json: { hosts } });
// Without the claims that a run before this one may have left. A 409 says that there is none.
const releaseAll = async () => {
  for (const host of ['g042', DOWN]) await release(host);
};
beforeAll(async () => {
  await releaseAll();
  await resetWorld();
});
afterAll(async () => {
  await releaseAll();
  await resetWorld();
});

async function holderOf(host: string): Promise<string | undefined> {
  const res = await call(`${API}hosts/${host}`, jdoe);
  expect(res.status).toBe(200);
  return ((await res.json()) as BbuiHostRecord).claim?.user;
}

// HostSystemReboot holds the claim until the node has been up for 10 minutes. Then Alertmanager lets
// it go, and the worker waits for 2 minutes.
const REBOOT_POLL = 960_000;
// A probe proves the node when it comes 2 minutes after the claim, or later. The rest is a margin.
const PROOF_MS = 130_000;
// That poll, one of 240 s before it, one after it, the wait for the probe, and the steps.
const CLAIM_TIMEOUT = REBOOT_POLL + PROOF_MS + 540_000;

describe('the end of a claim', () => {
  it(
    'comes by itself once the node is back, and not before',
    async () => {
      const claim = await call(`${API}claims`, {
        ...jdoe,
        method: 'PUT',
        json: { hosts: DOWN, take_over: false },
      });
      expect(claim.status, await claim.clone().text()).toBe(200);
      const next = async () => {
        const res = await control('scenario/next', {});
        expect(await res.json()).toMatchObject({ error: null });
      };
      expect((await control('scenario', { id: 'gpu' })).status).toBe(200);
      // The fifth step takes the node, the sixth swaps its GPU.
      for (let step = 1; step <= 6; step++) await next();
      await expect.poll(() => holderOf('g042')).toBe('jdoe');
      const takenAt = Date.now();

      // Once it has booted, one alert is left on it.
      const alerts = async () => {
        const found = await amAlerts(['host="g042"']);
        return found.map((alert) => alert.labels.alertname);
      };
      await expect
        .poll(alerts, { timeout: 240_000, interval: 5_000 })
        .toContain('HostSystemReboot');
      expect(await holderOf('g042')).toBe('jdoe');
      const isProof = () => Date.now() - takenAt > PROOF_MS;
      await expect.poll(isProof, { timeout: PROOF_MS + 5_000, interval: 1_000 }).toBe(true);
      await next(); // "Probe now"
      await next(); // "Back to production"
      const backAt = Date.now();
      await expect
        .poll(alerts, { timeout: REBOOT_POLL, interval: 5_000 })
        .not.toContain('HostSystemReboot');
      // The packs had the node back for longer than the worker waits: the alert alone held it.
      expect(Date.now() - backAt).toBeGreaterThan(180_000);
      expect(await holderOf('g042')).toBe('jdoe');
      await expect
        .poll(() => holderOf('g042'), { timeout: 240_000, interval: 5_000 })
        .toBeUndefined();

      const res = await call(`${API}journal?hosts=g042`, jdoe);
      const { entries } = (await res.json()) as BbuiJournalPage;
      const ended = entries.find(({ action }) => action === 'ended');
      expect(ended).toMatchObject({ kind: 'claim', author: 'bbui', text: 'Back in production' });
      expect(await holderOf(DOWN)).toBe('jdoe');
    },
    CLAIM_TIMEOUT
  );
});
