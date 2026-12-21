import { beforeAll, describe, expect, it } from 'vitest';
import { query, resetWorld } from './lab';

// The GPUs section of the host page reads the dcgm-exporter families of g042 from Prometheus. The
// lab's dcgm targets carry the inventory's `host` label (lab/render/prometheus.test.ts), so the
// queries select on it.

const FAMILIES = [
  'DCGM_FI_DEV_BOARD_POWER_WATTS',
  'DCGM_FI_DEV_FB_CAPACITY_BYTES',
  'DCGM_FI_DEV_FB_USED_BYTES',
  'DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL',
  'DCGM_FI_DEV_GPU_TEMP_CELSIUS',
  'DCGM_FI_DEV_GPU_UTIL_RATIO',
  'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS',
  'DCGM_FI_DEV_PCIE_REPLAY_TOTAL',
  'DCGM_FI_DEV_SM_CLOCK_HERTZ',
  'DCGM_FI_DEV_XID_ERROR',
];

// A poll of 60 s, and the calls around it: more than Vitest's 60 s a test.
const POLL_TIMEOUT = 90_000;

beforeAll(resetWorld);

describe('the dcgm families of g042', () => {
  it(
    'Prometheus holds the ten dcgm families of g042',
    async () => {
      await expect
        .poll(
          async () =>
            (await query('count by (__name__) ({__name__=~"DCGM_FI_DEV_.+", host="g042"})'))
              .map((s) => [s.metric.__name__, s.value[1]])
              .sort(([a], [b]) => (a < b ? -1 : 1)),
          { timeout: 60_000, interval: 2000 }
        )
        .toEqual(FAMILIES.map((f) => [f, '4']));
    },
    POLL_TIMEOUT
  );

  it(
    'g042 runs its four GPUs busy',
    async () => {
      await expect
        .poll(
          async () => {
            const s = await query('DCGM_FI_DEV_GPU_UTIL_RATIO{host="g042"}');
            return s.length === 4 && s.every((x) => +x.value[1] >= 0.9 && +x.value[1] <= 0.99);
          },
          { timeout: 60_000, interval: 2000 }
        )
        .toBe(true);
    },
    POLL_TIMEOUT
  );

  it(
    'the energy counter of g042 grows',
    async () => {
      await expect
        .poll(
          async () => {
            const s = await query('increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="g042"}[1m])');
            return s.length === 4 && s.every((x) => +x.value[1] > 0);
          },
          { timeout: 60_000, interval: 2000 }
        )
        .toBe(true);
    },
    POLL_TIMEOUT
  );
});
