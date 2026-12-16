import { describe, expect, it } from 'vitest';
import { badgeOf, chipOf } from './journalKinds';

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
      ['claim', 'take', 'actions', 'Claim'],
      ['claim', 'take over', 'actions', 'Claim'],
      ['claim', 'release', 'actions', 'Claim'],
      ['claim', 'ended', 'actions', 'Claim'],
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
});
