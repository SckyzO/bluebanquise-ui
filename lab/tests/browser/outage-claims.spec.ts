import { expect, test } from '@playwright/test';
import type { BbuiHostRecord } from '../../../src/data/wire';
import { fire, outage, read, resolve, send, unnamedNodes } from './helpers';

// Prometheus stops while an alert alone holds a claim. Its alerts then leave Alertmanager as if they
// were over: BBUI's worker keeps the claim until Prometheus answers again.

/** Longer than the 2 minutes after which the worker ends a claim, ms. */
const SILENCE = 240_000;

const holderOf = async (host: string) =>
  (await read<BbuiHostRecord>(`bbui/api/v1/hosts/${host}`)).claim?.user;
type Status = { worker: { leader: boolean; last_tick: string } };
/** When the worker last went over the claims, ms. */
const lastTick = async () =>
  Date.parse((await read<Status>('bbui/api/v1/status')).worker.last_tick);

test('a claim that an alert holds stays while Prometheus is down', async () => {
  const [host] = await unnamedNodes(1);
  const alert = { labels: { alertname: 'LabHoldsClaim', host: host! }, summary: 'Fired by a test' };
  await fire([alert]);
  await send('bbui/api/v1/claims', { hosts: host, take_over: false }, 'PUT');
  outage.say('ready');

  await outage.stopped();
  const stoppedAt = Date.now();
  // What Alertmanager does by itself, some minutes after nobody sends the alert any more.
  await resolve([alert]);
  await expect
    .poll(lastTick, { timeout: SILENCE + 60_000, intervals: [5_000] })
    .toBeGreaterThan(stoppedAt + SILENCE);
  expect(await holderOf(host!)).toBe('jdoe');
  outage.say('seen');

  // The node was fine all along: the claim ends 2 minutes after Prometheus answers.
  await expect
    .poll(() => holderOf(host!), { timeout: 240_000, intervals: [5_000] })
    .toBeUndefined();
});
