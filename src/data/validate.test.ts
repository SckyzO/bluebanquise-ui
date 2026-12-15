import { describe, expect, it } from 'vitest';
import {
  drainReasonMax,
  parseNodeset,
  validateLogbookField,
  validateOptionalLine,
  validateReason,
} from './validate';

const SLURM_NODES = new Set(['c001', 'c002', 'c003', 'c004', 'g042']);
const KNOWN = new Set([...SLURM_NODES, 'io01', 'io02']);

const slurmOnly = (name: string) =>
  !KNOWN.has(name)
    ? `${name} is not in the inventory`
    : SLURM_NODES.has(name)
      ? null
      : `${name} is not a Slurm node`;

describe('parseNodeset', () => {
  it('gives the hosts of a valid node set', () => {
    expect(parseNodeset(' c[001-003],g042 ', slurmOnly)).toEqual({
      hosts: ['c001', 'c002', 'c003', 'g042'],
    });
  });

  it('gives an error for a malformed node set', () => {
    expect(parseNodeset('c[001-', slurmOnly)).toEqual({ error: expect.any(String) });
    expect(parseNodeset('c[010-001]', slurmOnly)).toEqual({ error: expect.any(String) });
  });

  it('gives an error naming a host it refuses, and no host', () => {
    const result = parseNodeset('io01', slurmOnly);
    expect(result).toEqual({ error: expect.stringContaining('io01') });
    expect(result).not.toHaveProperty('hosts');
  });

  it('refuses the whole set when one host of it is refused', () => {
    expect(parseNodeset('c[001-002],zz9,io[01-02]', slurmOnly)).toEqual({
      error: 'zz9 is not in the inventory (and 2 more)',
    });
  });

  it('asks for a node set when there is none', () => {
    expect(parseNodeset('   ', slurmOnly)).toEqual({ error: 'Enter a node set' });
  });

  it('lists a host given twice once', () => {
    expect(parseNodeset('c001,c[001-002]', slurmOnly)).toEqual({ hosts: ['c001', 'c002'] });
  });
});

describe('validateReason', () => {
  it('accepts one line of text', () => {
    expect(validateReason('disk swap', 200)).toBeNull();
  });

  it('refuses a multi-line reason', () => {
    expect(validateReason('a\nb', 200)).toMatch(/one line/i);
    expect(validateReason('a\r\nb', 1000)).toMatch(/one line/i);
    expect(validateReason('a b', 1000)).toMatch(/one line/i);
  });

  it('refuses a reason over the limit, never cuts it', () => {
    expect(validateReason('x'.repeat(201), 200)).toMatch(/200/);
    expect(validateReason('x'.repeat(200), 200)).toBeNull();
    expect(validateReason('x'.repeat(1001), 1000)).toMatch(/1000/);
  });

  it('takes any limit, such as a drain reason once "[jdoe] " is counted', () => {
    expect(validateReason('x'.repeat(193), 200 - '[jdoe] '.length)).toBeNull();
    expect(validateReason('x'.repeat(194), 200 - '[jdoe] '.length)).toMatch(/193/);
  });

  it('counts characters, not UTF-16 units', () => {
    expect(validateReason('é'.normalize('NFD').repeat(100), 200)).toBeNull();
    expect(validateReason('😀'.repeat(200), 200)).toBeNull();
  });

  it('refuses a leading dash when asked to', () => {
    expect(validateReason('-x', 200, { noLeadingDash: true })).toMatch(/-/);
    expect(validateReason('-x', 1000)).toBeNull();
  });

  it('refuses a control character', () => {
    expect(validateReason('a\tb', 1000)).toMatch(/control/i);
    expect(validateReason('a\u001bb', 200)).toMatch(/control/i);
  });

  it('requires a reason: empty or blank text is refused', () => {
    expect(validateReason('', 200)).toMatch(/required/i);
    expect(validateReason('   ', 1000)).toMatch(/required/i);
  });

  it('checks the text without the spaces around it, as the packs do', () => {
    expect(validateReason('  disk swap\n', 200)).toBeNull();
    expect(validateReason(' -x', 200, { noLeadingDash: true })).toMatch(/-/);
  });

  it('says "reason" by default, and names what it checks when told', () => {
    expect(validateReason('x'.repeat(12), 10)).toBe('At most 10 characters: this reason has 12.');
    expect(validateReason('', 1000, { noun: 'entry' })).toBe('An entry is required.');
    expect(validateReason('a\nb', 1000, { noun: 'entry' })).toBe(
      'One line only: the entry holds a line break.'
    );
    expect(validateReason('a\tb', 1000, { noun: 'entry' })).toBe(
      'No control character (tab, escape…) in an entry.'
    );
    expect(validateReason('x'.repeat(1001), 1000, { noun: 'entry' })).toBe(
      'At most 1000 characters: this entry has 1001.'
    );
  });
});

describe('drainReasonMax', () => {
  it('leaves what is left of 200 characters once "[<user>] " is counted', () => {
    expect(drainReasonMax('jdoe')).toBe(193);
    expect(drainReasonMax('mlefevre')).toBe(189);
  });
});

describe('validateOptionalLine', () => {
  it('takes a blank text and checks any other', () => {
    expect(validateOptionalLine('', 100, 'ticket')).toBeNull();
    expect(validateOptionalLine('   ', 100, 'ticket')).toBeNull();
    expect(validateOptionalLine('RMA 88217', 100, 'ticket')).toBeNull();
    expect(validateOptionalLine('a\nb', 100, 'ticket')).toMatch(/one line/i);
    expect(validateOptionalLine('x'.repeat(101), 100, 'ticket')).toMatch(/100/);
  });

  it('names the field it checks: a part, a serial, a ticket, never a reason', () => {
    expect(validateOptionalLine('x'.repeat(101), 100, 'part')).toBe(
      'At most 100 characters: this part has 101.'
    );
    expect(validateOptionalLine('a\nb', 100, 'serial')).toBe(
      'One line only: the serial holds a line break.'
    );
    expect(validateOptionalLine('a\tb', 100, 'ticket')).toBe(
      'No control character (tab, escape…) in a ticket.'
    );
  });
});

describe('validateLogbookField', () => {
  it('requires what was done, up to 1000 characters, and takes a blank part, serial or ticket', () => {
    expect(validateLogbookField('text', ' ')).toBe('An entry is required.');
    expect(validateLogbookField('text', 'x'.repeat(1000))).toBeNull();
    expect(validateLogbookField('text', 'x'.repeat(1001))).toBe(
      'At most 1000 characters: this entry has 1001.'
    );
    for (const field of ['part', 'serial', 'ticket'] as const) {
      expect(validateLogbookField(field, '')).toBeNull();
      expect(validateLogbookField(field, 'x'.repeat(100))).toBeNull();
      expect(validateLogbookField(field, 'x'.repeat(101))).toBe(
        `At most 100 characters: this ${field} has 101.`
      );
    }
  });
});
