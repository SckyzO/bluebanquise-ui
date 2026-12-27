import { describe, expect, it } from 'vitest';
import type { Host, HostDetail, ReadState, Snapshot } from '../data/model';
import { withLatched } from './latched';

const at = (asOf: number | null): ReadState => ({ asOf, failure: null });

/** What the page reads: the lists at `summary` and `list`, the answer on the host at `own`. */
function latchedOf(
  host: Pick<Host, 'latched'> & { state: string; failed?: string[]; fed?: string },
  own: { latched: boolean; at: number } | null,
  { summary = 20, list = 20 as number | null } = {}
) {
  const { state, latched, failed = [], fed = state } = host;
  const given = { packs: { supervision: state }, latched, failed, fed, hiddenError: latched };
  const read = withLatched(
    given as unknown as Host,
    {
      supervision: own && { latched: own.latched },
      reads: { supervision: at(own?.at ?? null) },
    } as unknown as HostDetail,
    { supervisionSummary: at(summary), supervisionHosts: at(list) } as Snapshot['reads']
  );
  return [read.latched, read.hiddenError];
}

describe('withLatched', () => {
  const maintenance = { state: 'maintenance', latched: true };

  it('takes the newer of the two answers', () => {
    expect(latchedOf(maintenance, { latched: false, at: 30 })).toEqual([false, false]);
    expect(latchedOf(maintenance, { latched: false, at: 10 })).toEqual([true, true]);
    expect(latchedOf({ ...maintenance, latched: false }, { latched: true, at: 30 })).toEqual([
      true,
      true,
    ]);
    expect(latchedOf({ ...maintenance, latched: false }, { latched: true, at: 10 })).toEqual([
      false,
      false,
    ]);
  });

  it('takes the one there is', () => {
    expect(latchedOf(maintenance, null)).toEqual([true, true]);
    const unlisted = { state: 'maintenance', latched: false };
    expect(latchedOf(unlisted, { latched: true, at: 10 }, { list: null })).toEqual([true, true]);
  });

  it('dates what the lists say by the one that says it', () => {
    const own = { latched: true, at: 30 };
    const times = { summary: 40, list: 20 };
    // The summary has no word for an error to acknowledge while a check fails.
    expect(latchedOf({ state: 'error', failed: ['ssh'], latched: false }, own, times)[0]).toBe(
      true
    );
    expect(latchedOf({ state: 'ok', latched: false }, own, times)[0]).toBe(false);
    expect(latchedOf({ state: 'error', latched: true }, { ...own, latched: false }, times)[0]).toBe(
      true
    );
  });
});
