import { describe, expect, it } from 'vitest';
import { MINUTE, NOW } from './fixtures/ops';
import { entryText } from './itemText';

describe('entryText', () => {
  const entry = { kind: 'entry', at: NOW - 25 * MINUTE, by: 'bbui' } as const;

  it.each([
    ['plan', 'Failed', 'PDU swap', '25 min ago: Failed: "PDU swap"'],
    [
      'plan',
      'Not started',
      'Not started: due at 2026-12-11 08:00 UTC',
      '25 min ago: "Not started: due at 2026-12-11 08:00 UTC"',
    ],
    ['plan', null, 'PDU swap', '25 min ago: "PDU swap"'],
    ['plan', 'Failed', null, '25 min ago: Failed by bbui'],
    // What a person wrote says by itself what it is.
    ['action', 'Power reset', 'stuck in POST', '25 min ago: "stuck in POST"'],
    ['note', null, 'rebooting it', '25 min ago: "rebooting it"'],
  ])('a %s, "%s", of text %j', (entryKind, label, text, said) => {
    expect(entryText({ ...entry, entryKind, label, text, isToAuthor: false }, NOW)).toBe(said);
  });

  it('an assignment goes to its author', () => {
    const assigned = { ...entry, entryKind: 'claim' as const, text: null, by: 'alice' };
    expect(entryText({ ...assigned, label: 'Reassigned', isToAuthor: true }, NOW)).toBe(
      '25 min ago: Reassigned to alice'
    );
    expect(entryText({ ...assigned, label: 'Unassigned', isToAuthor: false }, NOW)).toBe(
      '25 min ago: Unassigned by alice'
    );
  });
});
