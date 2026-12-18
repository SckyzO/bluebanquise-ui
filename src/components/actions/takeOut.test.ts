import { describe, expect, it } from 'vitest';
import { jobOf } from './fixtures/dialog';
import { takeOutNext } from './takeOut';

const FOUR = ['c301', 'c302', 'c303', 'c304'];
const DRAINED = { ok: true, detail: 'drained' };
const REFUSED = { ok: false, detail: 'Slurm refused: the node is in reservation maint_r04' };

describe('takeOutNext', () => {
  it('starts maintenance on the hosts whose drain succeeded, once the job ended', () => {
    // Running, even with results for some hosts: nothing yet.
    expect(takeOutNext(jobOf('j-1', FOUR, { c301: DRAINED, c302: REFUSED }))).toBeNull();
    // Ended: the hosts the drain took, in the job's order.
    expect(
      takeOutNext(
        jobOf('j-1', FOUR, { c304: DRAINED, c302: REFUSED, c301: DRAINED, c303: DRAINED })
      )
    ).toEqual(['c301', 'c303', 'c304']);
    // A host the job ended with no result for was not drained.
    expect(
      takeOutNext(
        jobOf('j-1', FOUR, { c301: DRAINED, c302: DRAINED }, { state: 'failed', ended: 1 })
      )
    ).toEqual(['c301', 'c302']);
    // Every drain refused: maintenance goes nowhere.
    expect(takeOutNext(jobOf('j-1', ['c301', 'c302'], { c301: REFUSED, c302: REFUSED }))).toEqual(
      []
    );
  });
});
