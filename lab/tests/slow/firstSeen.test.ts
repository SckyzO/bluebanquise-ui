import { afterAll, beforeAll, expect, it } from 'vitest';
import { bbui, firstSeen, resetWorld } from '../lab';

// A failure that is over, with no page open: BBUI's worker forgets when it began, so that the next one
// on that node is not as old. In a new world the node is in production.

const KEY = 'c070|slurm:drain:Left by a lab test';
// The lists of the packs are read every 2 minutes at most, after a round of 30 s. The rest is a margin.
const FORGET_POLL = 240_000;

beforeAll(resetWorld);
afterAll(resetWorld);

it(
  'forgets when a drain began once the node is back',
  async () => {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    // What a page sent while the node was drained.
    const report = { at: hourAgo, keys: [KEY], ended: [], held_only: false };
    const sent = await bbui('first-seen', report, 'PUT');
    expect(sent.status, await sent.clone().text()).toBe(204);
    await expect
      .poll(async () => Object.keys(await firstSeen()), { timeout: FORGET_POLL, interval: 2_000 })
      .not.toContain(KEY);
  },
  FORGET_POLL + 30_000
);
