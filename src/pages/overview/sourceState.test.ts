import { describe, expect, it } from 'vitest';
import type { ReadFailure, SourceTile } from '../../data/model';
import { sourceNote, sourceState, type SourceInput } from './sourceState';

const NOW = Date.UTC(2026, 11, 23, 10);
const MESSAGE = 'invalid parameter "query": parse error';

const failure = (kind: ReadFailure['kind'], over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind,
  message: MESSAGE,
  since: 0,
  count: 2,
  refusedLogin: false,
  ...over,
});

/** A source that answered `age` ms ago, or never when it is null, with the failure of its read. */
function given(
  age: number | null = 0,
  failed: ReadFailure | null = null,
  { tile, ...rest }: Partial<Omit<SourceInput, 'tile'>> & { tile?: Partial<SourceTile> } = {}
): SourceInput {
  const asOf = age === null ? null : NOW - age;
  const text = age === null ? '' : '3 pending';
  return {
    tile: {
      state: 'ok',
      text,
      version: null,
      asOf: asOf ?? 0,
      refresh: 30,
      failure: failed,
      ...tile,
    },
    counted: { asOf, failure: failed },
    installed: true,
    configured: true,
    allowed: true,
    now: NOW,
    ...rest,
  };
}

const OK = { dot: 'ok', words: null };
const NO_ANSWER = { dot: 'bad', words: 'no answer' };
const ERROR = { dot: 'bad', words: 'error' };
const NO_DATA = { dot: 'none', words: 'no data yet' };

describe('the state of a source', () => {
  it.each([
    ['fresh', given(), OK],
    ['three refresh periods old', given(90_000), OK],
    ['1 ms older', given(90_001), { dot: 'old', words: 'old data' }],
    ['down, with its last data', given(60_000, failure('down')), NO_ANSWER],
    ['down, with old data', given(600_000, failure('down')), NO_ANSWER],
    ['down from the start', given(null, failure('down')), NO_ANSWER],
    ['down once, which does not count', given(0, failure('down', { count: 1 })), OK],
    ['down once from the start', given(null, failure('down', { count: 1 })), NO_DATA],
    ['unreadable', given(0, failure('unreadable')), ERROR],
    ['rejecting the question', given(0, failure('rejected')), ERROR],
    ['refusing the account', given(0, failure('refused')), ERROR],
    ['not at its address', given(null, failure('absent')), ERROR],
    ['yet to answer', given(null), NO_DATA],
    [
      'a pack whose refresh period is not known',
      given(null, null, { tile: { refresh: null } }),
      NO_DATA,
    ],
    ['a source with a host in error', given(0, null, { tile: { state: 'error' } }), OK],
  ] as const)('%s', (_, input, expected) => {
    expect(sourceState(input)).toEqual(expected);
  });

  it('puts what the site has before what the reads say', () => {
    const down = (over: Partial<SourceInput>) => given(600_000, failure('down'), over as object);
    expect(sourceState(down({ installed: false, configured: false }))).toEqual({
      dot: 'none',
      words: 'not installed',
    });
    expect(sourceState(down({ configured: false, allowed: false }))).toEqual({
      dot: 'none',
      words: 'not configured',
    });
    expect(sourceState(down({ allowed: false }))).toEqual({
      dot: 'none',
      words: 'for operators only',
    });
  });

  // A tool with two reads: its tile has the failure and the age of the worse one.
  describe('of a tool with two reads', () => {
    const two = (counted: SourceInput['counted'], other: ReadFailure | null, age = 0) =>
      given(age, other, { counted });

    it('dates it by the read that it counts', () => {
      expect(sourceState(two({ asOf: NOW, failure: null }, null, 600_000))).toEqual(OK);
      expect(sourceState(two({ asOf: null, failure: null }, null))).toEqual(NO_DATA);
    });

    it('tells of a refusal first, then of the read that it counts', () => {
      const down = { asOf: NOW, failure: failure('down') };
      expect(sourceState(two(down, failure('refused')))).toEqual(ERROR);
      expect(sourceState(two(down, failure('unreadable')))).toEqual(NO_ANSWER);
      expect(sourceState(two({ asOf: NOW, failure: null }, failure('down')))).toEqual(NO_ANSWER);
    });
  });
});

describe('the note of a source', () => {
  const note = (input: SourceInput, pack = false) => sourceNote(input, 'Slurm', pack).join(' ');

  it('has the text, the age, the refresh period and the version of a pack', () => {
    const input = given(12_000, null, { tile: { version: '1.2.0' } });
    expect(note(input, true)).toBe(
      '3 pending. Updated 12 seconds ago. Refreshes every 30 s. Slurm pack 1.2.0.'
    );
    expect(note(input)).toBe('3 pending. Updated 12 seconds ago.');
  });

  it.each([
    ['never answered', given(null), 'No answer yet from Slurm.'],
    ['is not there', given(null, null, { installed: false }), 'Not installed on this site.'],
    ['is not set up', given(null, null, { configured: false }), 'Not configured on this site.'],
    [
      'is not for a viewer',
      given(0, null, { allowed: false }),
      'Its lines are for operators only.',
    ],
    ['is down', given(120_000, failure('down')), 'Does not answer. 3 pending, 2 minutes ago.'],
    [
      'cannot be read',
      given(120_000, failure('unreadable')),
      `3 pending, 2 minutes ago. ${MESSAGE}.`,
    ],
    ['is down from the start', given(null, failure('down')), `${MESSAGE}.`],
    ['is absent from the start', given(null, failure('absent')), `${MESSAGE}.`],
    [
      'refuses the account',
      given(120_000, failure('refused')),
      'Your account cannot read Slurm. Updated 2 minutes ago.',
    ],
    [
      'refuses the account from the start',
      given(null, failure('refused')),
      'Your account cannot read Slurm.',
    ],
    ['rejects the question', given(1000, failure('rejected')), `${MESSAGE}. Updated 1 second ago.`],
  ])('of one that %s', (_, input, expected) => {
    expect(note(input)).toBe(expected);
  });

  it('says why a tool whose other read answered never gave what it counts', () => {
    const counted = { asOf: null, failure: failure('down') };
    expect(note(given(0, counted.failure, { counted, tile: { text: '' } }))).toBe(`${MESSAGE}.`);
  });

  it('does not say that what it counts is old when only its other read is down', () => {
    const counted = { asOf: NOW - 5000, failure: null };
    expect(note(given(120_000, failure('down'), { counted }))).toBe(
      `3 pending. Updated 5 seconds ago. Another of its reads fails: ${MESSAGE}.`
    );
  });
});
