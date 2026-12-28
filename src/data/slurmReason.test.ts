import { describe, expect, it } from 'vitest';
import { supervisionReason } from './slurmReason';

describe('supervisionReason', () => {
  it.each([
    ["the role's README", 'supervision: ssh,check_bmc'],
    ['a user in brackets', '[supervision] ssh,check_bmc'],
  ])("reads Supervision's reason as %s writes it", (_, reason) => {
    expect(supervisionReason(reason)).toBe('ssh,check_bmc');
  });

  it("is Supervision's with nothing after the prefix", () => {
    expect(supervisionReason('supervision:')).toBe('');
    expect(supervisionReason('[supervision]')).toBe('');
  });

  it.each([
    '',
    'Not responding',
    '[jdoe] supervision: ssh',
    'supervision moved this node',
    '[supervision2] ssh',
    'disk swap, supervision: off',
  ])('leaves %j to whoever wrote it', (reason) => {
    expect(supervisionReason(reason)).toBeNull();
  });
});
