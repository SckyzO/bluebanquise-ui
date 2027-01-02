import { describe, expect, it } from 'vitest';
import { badgeOf, chipOf, eventLabel, isAssignment } from './journalKinds';

describe('journal kinds', () => {
  it('files each action under its chip and its badge', () => {
    const cases: [kind: string, action: string | null, chip: string, badge: string][] = [
      ['note', null, 'notes', 'Note'],
      ['logbook', null, 'logbook', 'Logbook'],
      ['action', 'Start maintenance', 'maintenances', 'Maintenance'],
      ['action', 'End maintenance', 'maintenances', 'Maintenance'],
      ['action', 'Take out of production', 'maintenances', 'Maintenance'],
      ['plan', 'created', 'maintenances', 'Plan'],
      ['plan', 'cancelled', 'maintenances', 'Plan'],
      ['action', 'Drain', 'actions', 'Action'],
      ['action', 'Power reset', 'actions', 'Action'],
      ['action', 'Silence', 'actions', 'Action'],
      ['claim', 'take', 'actions', 'Assignment'],
      ['claim', 'take over', 'actions', 'Assignment'],
      ['claim', 'release', 'actions', 'Assignment'],
      ['claim', 'ended', 'actions', 'Assignment'],
      ['removal', 'Removed the text of a note by mlefevre', 'actions', 'Removal'],
    ];
    for (const [kind, action, chip, badge] of cases) {
      expect(chipOf(kind, action), `${kind} ${action}`).toBe(chip);
      expect(badgeOf(kind, action), `${kind} ${action}`).toBe(badge);
    }
  });

  it('an unknown kind is named by itself, under no chip', () => {
    expect(chipOf('watch', 'added')).toBeNull();
    expect(badgeOf('watch', 'added')).toBe('Watch');
    expect(badgeOf('redaction', null)).toBe('Redaction');
  });

  it.each([
    ['claim', 'take', true],
    ['claim', 'take over', true],
    ['claim', 'release', false],
    ['claim', 'ended', false],
    ['action', 'take', false],
  ])('a %s, "%s", gives the nodes to its author: %s', (kind, action, given) => {
    expect(isAssignment(kind, action)).toBe(given);
  });

  it('names a claim event in words, an action by itself, and leaves the rest to its text', () => {
    const cases: [string, string | null, string | null][] = [
      ['claim', 'take', 'Assigned'],
      ['claim', 'take over', 'Reassigned'],
      ['claim', 'release', 'Unassigned'],
      ['claim', 'ended', 'Assignment ended'],
      ['action', 'Drain', 'Drain'],
      ['removal', 'Removed the text of a note by jdoe', 'Removed the text of a note by jdoe'],
      ['note', null, null],
      ['logbook', null, null],
      ['future', 'x', null],
      ['plan', 'created', 'Planned'],
      ['plan', 'drained', 'Drained'],
      ['plan', 'start now', 'Started now'],
      ['plan', 'end now', 'Ended early'],
      ['plan', 'ended', 'Ended'],
      ['plan', 'held', 'Held'],
      ['plan', 'cancelled', 'Cancelled'],
      ['plan', 'failed', 'Failed'],
      ['plan', 'not started', 'Not started'],
      // A pack action's name reads as it does for an action; an unknown event reads its text alone.
      ['plan', 'Start maintenance', 'Start maintenance'],
      ['plan', 'End maintenance', 'End maintenance'],
      ['plan', 'Resume', 'Resume'],
      ['plan', 'rescheduled', null],
      ['plan', null, null],
    ];
    for (const [kind, action, label] of cases) {
      expect(eventLabel(kind, action), `${kind} ${action}`).toBe(label);
    }
  });
});
