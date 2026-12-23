import { beforeAll, describe, expect, it } from 'vitest';
import { query, resetWorld } from '../lab';

// Test 11 of the lab: the baseline's host out of memory. mg1 keeps 7 % of its memory available:
// HostOutOfMemory's warning fires on it, on no other host, once its 5 minutes have passed, and its
// critical, under 5 %, on none.

beforeAll(resetWorld);

// At worst a fresh Prometheus: the rules' `for` of 5 min, one scrape and one evaluation, with room.
const FIRING_POLL = 420_000;
const FIRING_TIMEOUT = FIRING_POLL + 30_000;

describe('the host out of memory', () => {
  it(
    'fires HostOutOfMemory, the warning only, on mg1 alone',
    async () => {
      await expect
        .poll(
          async () =>
            (await query('ALERTS{alertname="HostOutOfMemory",alertstate="firing"}'))
              .map((s) => `${s.metric.host} ${s.metric.severity}`)
              .sort(),
          { timeout: FIRING_POLL, interval: 5_000 }
        )
        .toEqual(['mg1 warning']);
    },
    FIRING_TIMEOUT
  );
});
