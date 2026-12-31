import { describe, expect, it } from 'vitest';
import type { ReadFailure, ReadId, ReadState, SourceId, SourceTile } from '../../data/model';
import { servicesOf } from '../../data/services';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { serviceNotes } from './serviceNotes';

const MINUTE = 60_000;
const failure = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'It took more than 35 seconds.',
  since: NOW - MINUTE,
  count: 2,
  refusedLogin: false,
  ...over,
});

/** What the window says of one, with this tile and this read. */
function note(id: SourceId, tile: Partial<SourceTile>, read: [ReadId, ReadState]) {
  const base = makeSnapshot();
  const s = {
    ...base,
    sources: { ...base.sources, [id]: { ...base.sources[id], ...tile } },
    reads: { ...base.reads, [read[0]]: read[1] },
  };
  const service = servicesOf(s, { canRead: true, hasLoki: true }).find((one) => one.id === id)!;
  return serviceNotes(service, s);
}
const SLURM = { text: '3 ok', version: '1.2.0', refresh: 30 };
const PROMETHEUS = { text: '2 pending' };
const FRESH: ReadState = { asOf: NOW, failure: null };

describe('what the window says of a service', () => {
  it('is its text, and for a pack its refresh period and its version', () => {
    expect(note('slurm', SLURM, ['slurmSummary', FRESH])).toBe(
      '3 ok. Refreshes every 30 s. Slurm pack 1.2.0.'
    );
    expect(note('prometheus', PROMETHEUS, ['pending', FRESH])).toBe('2 pending.');
  });

  it('is what old data costs, then its text', () => {
    expect(note('slurm', { ...SLURM, asOf: NOW - 9 * MINUTE }, ['slurmSummary', FRESH])).toBe(
      'The node states and the jobs may have changed since. 3 ok. Refreshes every 30 s. Slurm pack 1.2.0.'
    );
  });

  it('is what an outage costs, its reason and the last answer', () => {
    const LOST = 'No charts, no CPU and GPU numbers, and no new alert can fire.';
    const down = (over: Partial<ReadFailure>, asOf: number | null = NOW - MINUTE) =>
      note('prometheus', asOf === null ? { text: '' } : PROMETHEUS, [
        'pending',
        { asOf, failure: failure(over) },
      ]);
    expect(down({})).toBe(`${LOST} It took more than 35 seconds. Last answer: 2 pending.`);
    expect(down({}, null)).toBe(`${LOST} It took more than 35 seconds.`);
    expect(down({ kind: 'refused' })).toBe(
      `${LOST} Your account cannot read Prometheus. Last answer: 2 pending.`
    );
  });

  it('says once why the pack cannot read Slurm', () => {
    const text = 'Slurm not read: timeout';
    expect(note('slurm', { text, refresh: 30 }, ['slurmSummary', FRESH])).toBe(
      'The node states and the jobs may have changed since. Slurm not read: timeout. Refreshes every 30 s.'
    );
  });

  it('is that there is no answer yet, or why', () => {
    const never = (failed: ReadFailure | null) =>
      note('loki', { text: '' }, ['audit', { asOf: null, failure: failed }]);
    expect(never(null)).toBe('No answer yet from Loki.');
    expect(never(failure({ count: 1 }))).toBe('No answer yet from Loki.');
  });
});
