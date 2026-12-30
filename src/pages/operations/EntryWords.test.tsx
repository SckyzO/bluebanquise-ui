import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { JournalEntry } from '../../data/model';
import { EntryWords } from './EntryWords';

const said = (entry: Partial<JournalEntry>) => {
  const whole: JournalEntry = {
    id: 'j-1',
    kind: 'plan',
    hosts: ['c001'],
    action: null,
    text: '',
    part: null,
    serial: null,
    ticket: null,
    batches: null,
    by: 'bbui',
    at: 0,
    removed: null,
    ...entry,
  };
  return render(<EntryWords entry={whole} when={String} />).container.textContent;
};

it.each([
  [
    'not started',
    'Not started: due at 2026-12-28 10:00 UTC',
    'Not started: due at 2026-12-28 10:00 UTC',
  ],
  ['not started', '', 'Not started'],
  [
    'failed',
    'PDU swap (plan p-1, alice). Failed on c001: No room.',
    'Failed: PDU swap (plan p-1, alice). Failed on c001: No room.',
  ],
  ['cancelled', 'Not started before its end', 'Cancelled: Not started before its end'],
])('an entry "%s" of a plan says what happened once: %s', (action, text, words) => {
  expect(said({ action, text })).toBe(words);
});
