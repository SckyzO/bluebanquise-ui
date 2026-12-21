import { describe, expect, it } from 'vitest';
import {
  checkActionRecord,
  checkClaim,
  checkNote,
  checkRelease,
  checkSilenceLink,
  logbookFields,
} from './checks';

// The store knows c1 to c6.
const KNOWN = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
const known = (host: string) => KNOWN.has(host);

describe("the writes' checks", () => {
  it('checkNote refuses the nodes, the user, then the text, in that order', () => {
    // Each call fails every later check too: the message says which one comes first.
    expect(() => checkNote([], '', '', known)).toThrow('A note needs a node.');
    expect(() => checkNote(['c1', 'c9'], '', '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkNote(['c1'], '', '', known)).toThrow('A note needs a user.');
    expect(() => checkNote(['c1'], '', 'jdoe', known)).toThrow('A note is required.');
  });

  it('a note counts code points, trimmed, on one line', () => {
    expect(() => checkNote(['c1'], '🔥'.repeat(1000), 'jdoe', known)).not.toThrow();
    expect(() => checkNote(['c1'], ' ok ', 'jdoe', known)).not.toThrow();
    // The spaces around it do not count.
    expect(() => checkNote(['c1'], ` ${'🔥'.repeat(1000)} `, 'jdoe', known)).not.toThrow();
    expect(() => checkNote(['c1'], '🔥'.repeat(1001), 'jdoe', known)).toThrow(
      'At most 1000 characters: this note has 1001.'
    );
    expect(() => checkNote(['c1'], 'a\u2028b', 'jdoe', known)).toThrow(
      'One line only: the note holds a line break.'
    );
  });

  it('logbookFields keeps the fields trimmed, a blank one as null, and names the field it refuses', () => {
    expect(
      logbookFields(
        'c1',
        { text: ' Swapped DIMM ', part: ' DIMM B2 ', serial: '  ', ticket: null },
        'jdoe',
        known
      )
    ).toEqual({ text: 'Swapped DIMM', part: 'DIMM B2', serial: null, ticket: null });
    const entry = { text: 'Swapped DIMM', part: null, serial: null, ticket: null };
    expect(() => logbookFields('c1', { ...entry, part: 'p'.repeat(101) }, 'jdoe', known)).toThrow(
      'At most 100 characters: this part has 101.'
    );
    expect(() => logbookFields('c1', { ...entry, text: '  ' }, 'jdoe', known)).toThrow(
      'An entry is required.'
    );
  });

  it('checkActionRecord takes an action on no node, and refuses an unknown node, no user and a reason on two lines', () => {
    const record = { hosts: [], action: 'Silence', text: '' };
    expect(() => checkActionRecord(record, 'jdoe', known)).not.toThrow();
    expect(() => checkActionRecord({ ...record, hosts: ['c9'] }, 'jdoe', known)).toThrow(
      'c9 is not in the inventory'
    );
    expect(() => checkActionRecord(record, ' ', known)).toThrow('An action needs a user.');
    expect(() => checkActionRecord({ ...record, text: 'fan\nswap' }, 'jdoe', known)).toThrow(
      'One line only: the reason holds a line break.'
    );
  });

  it('checkClaim, checkRelease and checkSilenceLink refuse in their order', () => {
    // No node is nothing to take, not a refusal.
    expect(() => checkClaim([], 'jdoe', known)).not.toThrow();
    expect(() => checkClaim(['c9'], '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkClaim([], '', known)).toThrow('A claim needs a user.');
    expect(() => checkRelease([], '', known)).toThrow('A release needs a node.');
    expect(() => checkRelease(['c9'], '', known)).toThrow('c9 is not in the inventory');
    expect(() => checkRelease(['c1'], '', known)).toThrow('A release needs a user.');
    expect(() => checkSilenceLink([], known)).toThrow('A silence link needs a node.');
    expect(() => checkSilenceLink(['c1', 'c9'], known)).toThrow('c9 is not in the inventory');
    expect(() => checkSilenceLink(['c1'], known)).not.toThrow();
  });
});
