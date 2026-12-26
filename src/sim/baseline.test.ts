import { describe, expect, it } from 'vitest';
import { serialize } from './serialize';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// The Slurm one, on two hosts, is in slurm.test.ts. The texts are those of the real packs, recorded
// in lab/packs/recorded/.
describe('the jobs seeded on one host', () => {
  const jobs = serialize(createWorld(NOW), NOW).packJobs;

  it('the power off of c212 has the message and the result the Operation pack writes', () => {
    expect(jobs.operation).toHaveLength(1);
    expect(jobs.operation[0]).toMatchObject({
      action: 'power',
      parameter: 'off',
      hosts: 'c212',
      message: 'c212: powered off',
    });
    expect(jobs.operation[0].results).toEqual({ c212: { ok: true, detail: 'powered off' } });
  });

  it('the probe of g013 has the message the Supervision pack writes, and no results', () => {
    expect(jobs.supervision).toHaveLength(1);
    expect(jobs.supervision[0]).toMatchObject({
      action: 'probe',
      host: 'g013',
      message: 'g013: every probe passed',
    });
    expect(jobs.supervision[0]).not.toHaveProperty('results');
  });
});
