import { describe, expect, it } from 'vitest';
import { STORE_TEXT_MAX } from '../data/validate';
import type { StoreEntry } from './entries';
import { StoreError } from './errors';
import { alreadyRemovedBy, checkRemoval, removalEvent } from './removal';

const AT = Date.UTC(2026, 11, 11, 8, 40);
const NOW = Date.UTC(2026, 11, 11, 8, 59);

const note: StoreEntry = {
  id: 'n-12',
  kind: 'note',
  hosts: ['c017', 'c018'],
  action: null,
  text: 'its password is now Winter26!',
  part: null,
  serial: null,
  ticket: null,
  by: 'mlefevre',
  at: AT,
};
const logbook: StoreEntry = {
  ...note,
  id: 'l-13',
  kind: 'logbook',
  hosts: ['c017'],
  part: 'BMC',
  serial: 'S1',
  ticket: 'T1',
};
const claim: StoreEntry = { ...note, id: 'j-14', kind: 'claim', action: 'take', text: '' };
const cleaned: StoreEntry = {
  ...note,
  text: '',
  removed: { by: 'alice', at: NOW, reason: 'it held a password' },
};

const refusal = (entry: StoreEntry | undefined, id: string, reason: string) => {
  try {
    checkRemoval(entry, id, reason);
  } catch (error) {
    return error;
  }
  return null;
};

describe('checkRemoval', () => {
  it('gives the entry and the reason to keep, trimmed', () => {
    expect(checkRemoval(note, 'n-12', '  it held a password ')).toEqual({
      entry: note,
      reason: 'it held a password',
    });
    expect(checkRemoval(logbook, 'l-13', 'x').entry).toBe(logbook);
  });

  // Each with a second fault behind it: the first of the list is the one told.
  it.each<[string, StoreEntry | undefined, string, string, StoreError['kind'], string]>([
    ['an unknown entry', undefined, 'n-99', '', 'unknown', 'There is no entry n-99.'],
    [
      'another kind',
      claim,
      'j-14',
      '',
      'invalid',
      'Only a note or a logbook entry can have its text removed.',
    ],
    ['a blank reason', cleaned, 'n-12', '  ', 'invalid', 'A reason is required.'],
    [
      'a reason on two lines',
      cleaned,
      'n-12',
      'a\nb',
      'invalid',
      'One line only: the reason holds a line break.',
    ],
    [
      'a long reason',
      cleaned,
      'n-12',
      'x'.repeat(STORE_TEXT_MAX + 1),
      'invalid',
      'At most 1000 characters: this reason has 1001.',
    ],
    ['a text already removed', cleaned, 'n-12', 'again', 'conflict', 'Already removed by alice'],
  ])('refuses %s', (_, entry, id, reason, kind, message) => {
    expect(refusal(entry, id, reason)).toEqual(new StoreError(kind, message));
    expect(refusal(entry, id, reason)).toHaveProperty('kind', kind);
  });

  it('names who removed it as the page compares it', () => {
    expect(alreadyRemovedBy('alice')).toBe('Already removed by alice');
  });
});

describe('removalEvent', () => {
  it.each([
    [note, 'Removed the text of a note by mlefevre'],
    [logbook, 'Removed the text of a logbook entry by mlefevre'],
  ])('is an entry of its own, on the same nodes', (entry, action) => {
    expect(removalEvent(entry, 'it held a password', 'alice', NOW)).toEqual({
      kind: 'removal',
      hosts: entry.hosts,
      action,
      text: 'it held a password',
      part: null,
      serial: null,
      ticket: null,
      by: 'alice',
      at: NOW,
    });
  });
});
