import { describe, expect, it } from 'vitest';
import slurmSummary from '../fixtures/summary-slurm.json';
import supervisionSummary from '../fixtures/summary-supervision.json';
import type { SummaryV1 } from '../wire';
import { fromSummaries, slurmReasonOf } from './summaries';

const supervision = supervisionSummary as SummaryV1;
const slurm = slurmSummary as SummaryV1;

// Slurm data is 90 s old here: exactly 3 × its refresh, not stale yet.
const NOW = 1_794_746_790_000;

describe('fromSummaries', () => {
  it('keys the state of every host by pack', () => {
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('c001')).toEqual({ supervision: 'ok', slurm: 'ok' });
    expect(states.get('c003')).toEqual({ supervision: 'maintenance', slurm: 'maintenance' });
  });

  it('a host a pack does not know has no key for that pack', () => {
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('io01')).toEqual({ supervision: 'ok' });
    expect(states.has('c999')).toBe(false);
  });

  it('a host whose data is older than 3 × refresh is unknown, whatever it said', () => {
    // c002 was last probed 6120 s ago, Supervision refreshes every 1800 s.
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('c002')).toEqual({ supervision: 'unknown', slurm: 'error' });
  });

  it('one second later, the whole Slurm summary is old', () => {
    const states = fromSummaries([supervision, slurm], NOW + 1000);
    expect(states.get('c001')?.slurm).toBe('unknown');
    expect(states.get('c002')?.slurm).toBe('unknown');
    expect(states.get('c003')?.slurm).toBe('unknown');
    expect(states.get('c001')?.supervision).toBe('ok');
  });
});

describe('slurmReasonOf', () => {
  it('is what follows the state of a node, as Slurm stores it', () => {
    expect(slurmReasonOf('drained: [jdoe] DIMM B2 swap')).toBe('[jdoe] DIMM B2 swap');
    expect(slurmReasonOf('down* (not responding): Not responding')).toBe('Not responding');
    expect(slurmReasonOf('drained: supervision: ssh_check_dmesg_errors')).toBe(
      'supervision: ssh_check_dmesg_errors'
    );
  });

  it('is empty for a node in production', () => {
    expect(slurmReasonOf('mixed')).toBe('');
  });
});
