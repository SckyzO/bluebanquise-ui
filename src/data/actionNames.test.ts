import { describe, expect, it } from 'vitest';
import {
  EXPIRE_SILENCE,
  SILENCE,
  TAKE_OUT_OF_PRODUCTION,
  actionName,
  isOwnActionName,
  jobTitle,
  notSentName,
} from './actionNames';

describe('actionNames', () => {
  it.each([
    ['supervision', 'probe', 'Probe now'],
    ['supervision', 'acknowledge', 'Acknowledge error'],
    ['supervision', 'maintenance start', 'Start maintenance'],
    ['supervision', 'maintenance stop', 'End maintenance'],
    ['slurm', 'drain', 'Drain'],
    ['slurm', 'resume', 'Resume'],
    ['operation', 'power on', 'Power on'],
    ['operation', 'power off', 'Power off'],
    ['operation', 'power reset', 'Power reset'],
    ['operation', 'boot pxe', 'Next boot: network (PXE)'],
    ['operation', 'boot disk', 'Next boot: disk'],
    ['operation', 'boot bios', 'Next boot: BIOS setup'],
  ] as const)('names each pack action as the table does: %s %s', (pack, action, name) => {
    expect(actionName(pack, action)).toBe(name);
  });

  it('shows an action it does not know as the pack wrote it', () => {
    expect(actionName('supervision', 'note')).toBe('note');
  });

  it('isOwnActionName knows the names BBUI records, not sent too, and no other', () => {
    const own = [
      actionName('operation', 'boot pxe'),
      TAKE_OUT_OF_PRODUCTION,
      SILENCE,
      EXPIRE_SILENCE,
    ];
    for (const name of own) {
      expect(isOwnActionName(name), name).toBe(true);
      expect(isOwnActionName(notSentName(name)), name).toBe(true);
    }
    for (const name of [
      'IB cable swapped',
      'IB cable swapped not sent',
      'drain',
      'Drain c017',
      '',
    ]) {
      expect(isOwnActionName(name), name).toBe(false);
    }
  });

  it('jobTitle names the pack then the action', () => {
    expect(jobTitle({ pack: 'supervision', action: 'acknowledge' })).toBe(
      'Supervision: Acknowledge error'
    );
  });
});
