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

  it('dates what the list says by the list, while a check fails', () => {
    const failing = { state: 'error', failed: ['ssh'], latched: false };
    const own = { latched: true, at: 30 };
    expect(latchedOf(failing, own, { summary: 40, list: 20 })[0]).toBe(true);
    expect(latchedOf(failing, own, { summary: 20, list: 40 })[0]).toBe(false);
  });

  // The tile, the verdict and the steps would otherwise contradict each other until the next summary.
  it('leaves a host whose state in the summary says it already', () => {
    expect(latchedOf({ state: 'ok', latched: false }, { latched: true, at: 30 })).toEqual([
      false,
      false,
    ]);
    expect(latchedOf({ state: 'error', latched: true }, { latched: false, at: 30 })).toEqual([
      true,
      true,
    ]);
  });
});
