import { describe, expect, it } from 'vitest';
import { auditLine, MAX_AUDIT_LINE, type AuditFields } from './audit';

const base: AuditFields = {
  user: 'jdoe',
  pack: 'supervision',
  action: 'maintenance.start',
  hosts: 'c001',
  result: 'ok',
  job: '',
  message: 'c001 is now in maintenance (DIMM swap)',
};

describe('auditLine', () => {
  it("writes the Supervision README's example field for field", () => {
    expect(auditLine(base)).toBe(
      String.raw`AUDIT user="jdoe" pack="supervision" action="maintenance.start" hosts="c001" result="ok" job="" message="c001 is now in maintenance (DIMM swap)"`
    );
  });

  it("escapes a value as Python's json.dumps does", () => {
    const message = (m: string) => auditLine({ ...base, message: m }).split(' message=')[1];
    expect(message('a"b\\c')).toBe(String.raw`"a\"b\\c"`);
    expect(message('a\nb\tc')).toBe(String.raw`"a\nb\tc"`);
    expect(message('pâté 😀')).toBe(String.raw`"p\u00e2t\u00e9 \ud83d\ude00"`);
    expect(message('a\u007fb')).toBe(String.raw`"a\u007fb"`);
  });

  it('writes a refused write with no host', () => {
    expect(
      auditLine({
        user: 'akim',
        pack: 'supervision',
        action: 'POST /api/hosts/c001/probe',
        hosts: '',
        result: 'refused',
        job: '',
        message: 'operator level needed, akim is viewer',
      })
    ).toBe(
      String.raw`AUDIT user="akim" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="" message="operator level needed, akim is viewer"`
    );
  });

  it('cuts the whole line at MAX_AUDIT_LINE characters', () => {
    const line = auditLine({ ...base, message: 'x'.repeat(9000) });
    const head = auditLine({ ...base, message: '' }).slice(0, -1);
    expect(line).toBe(`${head}${'x'.repeat(MAX_AUDIT_LINE - head.length)}... (cut)`);
    expect(line.startsWith('AUDIT user="jdoe"')).toBe(true);
    expect(line.length).toBe(MAX_AUDIT_LINE + '... (cut)'.length);
  });
});
