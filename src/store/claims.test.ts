import { describe, expect, it } from 'vitest';
import {
  endedClaims,
  isClear,
  leave,
  releaseOf,
  takeOf,
  type ClearFacts,
  type StoreClaim,
} from './claims';

const SINCE = Date.UTC(2026, 11, 21, 9, 0, 0);

// A claim by hand, no world: each case builds its own, as leave changes the claims it is given.
const claim = (id: string, by: string, hosts: string[]): StoreClaim => ({
  id,
  hosts,
  by,
  since: SINCE,
});

describe('the claim rules', () => {
  it('takes the free nodes, each once, in the order given', () => {
    expect(takeOf([], ['c2', 'c1', 'c2'], 'jdoe', false)).toEqual({
      hosts: ['c2', 'c1'],
      action: 'take',
    });
  });

  it("takes another's nodes only with take over, never the user's own", () => {
    const claims = [claim('c-1', 'alice', ['c1', 'c2']), claim('c-2', 'jdoe', ['c3'])];
    expect(takeOf(claims, ['c1', 'c3', 'c4'], 'jdoe', false)).toEqual({
      hosts: ['c4'],
      action: 'take',
    });
    expect(takeOf(claims, ['c1', 'c3', 'c4'], 'jdoe', true)).toEqual({
      hosts: ['c1', 'c4'],
      action: 'take over',
    });
    expect(takeOf(claims, ['c3'], 'jdoe', false)).toBeNull();
    expect(takeOf(claims, ['c3'], 'jdoe', true)).toBeNull();
  });

  it('leave takes the nodes out of their claims and drops a claim left empty', () => {
    const alice = claim('c-1', 'alice', ['c1', 'c2']);
    const kept = leave([alice, claim('c-2', 'jdoe', ['c3'])], ['c2', 'c3']);
    expect(kept).toEqual([claim('c-1', 'alice', ['c1'])]);
    // In place: the claim kept is alice's own record.
    expect(kept[0]).toBe(alice);
  });

  it("releaseOf gives the user's own nodes, and refuses when the user holds none", () => {
    const claims = [claim('c-1', 'alice', ['c1']), claim('c-2', 'jdoe', ['c3'])];
    expect(releaseOf(claims, ['c1', 'c3', 'c4'], 'jdoe')).toEqual(['c3']);
    // Nobody holds c5 and c6.
    expect(() => releaseOf(claims, ['c5', 'c6'], 'jdoe')).toThrow(
      'c[5-6] are not assigned to anyone.'
    );
    expect(() => releaseOf(claims, ['c1'], 'jdoe')).toThrow(
      'c1 is assigned to alice, not to jdoe.'
    );
    const withMlefevre = [...claims, claim('c-3', 'mlefevre', ['c5'])];
    expect(() => releaseOf(withMlefevre, ['c1', 'c5'], 'jdoe')).toThrow(
      'c[1,5] are assigned to alice, mlefevre, not to jdoe.'
    );
  });

  it('a claim ends once every node is clear, not when one is', () => {
    const both = claim('c-1', 'alice', ['c1', 'c2']);
    const one = claim('c-2', 'jdoe', ['c3']);
    expect(endedClaims([both, one], (h) => h !== 'c2')).toEqual([one]);
  });
});

describe('isClear', () => {
  it.each<[ClearFacts['supervision'], ClearFacts['slurm'], boolean, boolean]>([
    ['ok', 'up', false, true],
    // Not a Slurm node.
    ['ok', null, false, true],
    // A site without Supervision.
    [null, 'up', false, true],
    // No pack vouches for it.
    [null, null, false, false],
    ['error', 'up', false, false],
    ['maintenance', 'up', false, false],
    ['unknown', 'up', false, false],
    ['error', null, false, false],
    ['maintenance', null, false, false],
    ['unknown', null, false, false],
    ['ok', 'out', false, false],
    ['ok', 'unknown', false, false],
    [null, 'out', false, false],
    [null, 'unknown', false, false],
    ['ok', 'up', true, false],
    ['ok', null, true, false],
    [null, 'up', true, false],
  ])('Supervision %s, Slurm %s, an alert %s: %s', (supervision, slurm, alerting, clear) => {
    expect(isClear({ supervision, slurm, alerting })).toBe(clear);
  });
});
