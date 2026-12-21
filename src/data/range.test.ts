import { describe, expect, it } from 'vitest';
import { isGpuMetric, stepFor } from './range';

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('stepFor', () => {
  it('gives 5 s, 60 s and 240 s for 30 min, 6 h and 24 h', () => {
    expect(stepFor(30 * MIN)).toBe(5000);
    expect(stepFor(6 * HOUR)).toBe(60_000);
    expect(stepFor(24 * HOUR)).toBe(240_000);
  });

  it('never gives more than 360 points, from 5 min to 7 days', () => {
    for (let range = 5 * MIN; range <= 7 * 24 * HOUR; range += 7 * MIN + 1234) {
      const step = stepFor(range);
      expect(step % 5000).toBe(0);
      expect(range / step).toBeLessThanOrEqual(360);
      // The smallest such multiple.
      expect(step === 5000 || range / (step - 5000) > 360).toBe(true);
    }
  });
});

describe('isGpuMetric', () => {
  it('names the six GPU chart series, and no other', () => {
    for (const metric of [
      'gpuTemperature',
      'gpuMemoryTemperature',
      'gpuUtilization',
      'gpuMemoryUsed',
      'gpuPowerW',
      'gpuSmClock',
    ]) {
      expect(isGpuMetric(metric), metric).toBe(true);
    }
    // The replays have a ring, not a chart; a host's power is not a GPU's.
    for (const metric of ['gpuReplays', 'powerW', 'gpuAllocRatio']) {
      expect(isGpuMetric(metric), metric).toBe(false);
    }
  });
});
