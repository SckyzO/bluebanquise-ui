import { describe, expect, it } from 'vitest';
import { auditLine, MAX_AUDIT_LINE } from '../../server/auth/audit';
import { auditMessage, frame, hostMessage } from './syslog';

const XID = 'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.';
const T = Date.UTC(2026, 11, 20, 10, 0, 0, 250);

describe('hostMessage', () => {
  it('writes a kernel error as kern facility, severity 3', () => {
    expect(hostMessage({ ts: T, host: 'g042', unit: 'kernel', level: 'error', text: XID })).toBe(
      `<3>1 2026-12-20T10:00:00.250Z g042 kernel - - - ${XID}`
    );
  });

  it('derives the priority from the unit and the level', () => {
    const pri = (unit: string, level: 'info' | 'warning' | 'error') =>
      hostMessage({ ts: T, host: 'c001', unit, level, text: 'x' }).split('>')[0] + '>';
    expect(pri('systemd', 'info')).toBe('<30>');
    expect(pri('kernel', 'warning')).toBe('<4>');
    expect(pri('smartd', 'error')).toBe('<27>');
  });
});

describe('auditMessage', () => {
  it('writes a pack line as the management host daemon', () => {
    const line =
      'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c003" result="ok" job="" message=""';
    expect(auditMessage({ ts: Date.UTC(2026, 11, 20, 10, 0, 1), pack: 'supervision', line })).toBe(
      `<30>1 2026-12-20T10:00:01.000Z mg1 bluebanquise-supervision-api - - - ${line}`
    );
  });
});

describe('frame', () => {
  it('counts the message and its line feed', () => {
    expect(frame('<30>1 x')).toBe('8 <30>1 x\n');
  });

  it('counts bytes, not characters', () => {
    expect(frame('SHA256:q1XkT…Zp4').startsWith('19 ')).toBe(true);
  });

  it('keeps the longest audit line within 8192 bytes', () => {
    const line = auditLine({
      user: 'jdoe',
      pack: 'supervision',
      action: 'probe',
      hosts: 'c003',
      result: 'ok',
      job: '',
      message: 'x'.repeat(9000),
    });
    expect(line.length).toBeLessThanOrEqual(MAX_AUDIT_LINE + '... (cut)'.length);
    const count = Number(
      frame(auditMessage({ ts: T, pack: 'supervision', line })).split(' ', 1)[0]
    );
    expect(count).toBeLessThanOrEqual(8192);
  });
});
