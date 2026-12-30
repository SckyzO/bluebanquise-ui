import { expect, test } from '@playwright/test';
import type { BbuiHostRecord, SummaryV1 } from '../../../src/data/wire';
import { fire, outage, read, resolve, send, unnamedNodes } from './helpers';

// Prometheus stops while an alert alone holds a claim. Its alerts then leave Alertmanager as if they
// were over: BBUI's worker keeps the claim until Prometheus answers again.

/** The worker asks for a probe made this long after the claim, then for as long with no fault, ms. */
const SETTLE = 120_000;
/** Longer than that, so that the claim would have ended, ms. */
const SILENCE = 180_000;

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
  const ticksPast = (at: number) =>
    expect.poll(lastTick, { timeout: SILENCE + 60_000, intervals: [5_000] }).toBeGreaterThan(at);
  // Without a probe made since the claim, the claim would stay for that reason.
  await ticksPast(stoppedAt + SETTLE);
  await send(`supervision/api/hosts/${host}/probe`, {});
  const probedAt = Date.now();
  await ticksPast(probedAt + SILENCE);
  const { hosts } = await read<SummaryV1>('supervision/api/summary');
  expect(hosts[host!]!.as_of * 1000).toBeGreaterThan(stoppedAt + SETTLE);
  expect(await holderOf(host!)).toBe('jdoe');
  outage.say('seen');

  // The node was fine all along, and probed since: the claim ends 2 minutes after Prometheus answers.
  await expect
    .poll(() => holderOf(host!), { timeout: 240_000, intervals: [5_000] })
    .toBeUndefined();
});
