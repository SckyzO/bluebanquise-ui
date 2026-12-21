import { beforeAll, describe, expect, it } from 'vitest';
import { query, resetWorld } from '../lab';

// Test 11 of the lab: the baseline's host out of memory. c288 keeps 3 % of its memory available,
// and both HostOutOfMemory rules fire on it, on no other host, once their 5 minutes have passed.

beforeAll(resetWorld);

// At worst a fresh Prometheus: the rules' `for` of 5 min, one scrape and one evaluation, with room.
const FIRING_POLL = 420_000;
const FIRING_TIMEOUT = FIRING_POLL + 30_000;

describe('the host out of memory', () => {
  it(
    'fires HostOutOfMemory, warning and critical, on c288 alone',
    async () => {
      await expect
        .poll(
          async () =>
            (await query('ALERTS{alertname="HostOutOfMemory",alertstate="firing"}'))
              .map((s) => `${s.metric.host} ${s.metric.severity}`)
              .sort(),
          { timeout: FIRING_POLL, interval: 5_000 }
        )
        .toEqual(['c288 critical', 'c288 warning']);
    },
    FIRING_TIMEOUT
  );
});
