import { describe, expect, it } from 'vitest';
import {
  NOTE_LINE_END,
  onOneLine,
  isFirstSeenKey,
  DRAIN_LEADS_H,
  assigneeError,
  drainReasonMax,
  parseNodeset,
  planReasonMax,
  planSuffix,
  planWindowError,
  validateLogbookField,
  validateOptionalLine,
  validateNote,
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

describe('validateNote', () => {
  it('takes several lines, blank ones too', () => {
    expect(validateNote('fan swapped\n\nto watch until Monday\n')).toBeNull();
  });

  it('checks the text without what is around it, a carriage return included', () => {
    expect(validateNote('fan swapped\r\n')).toBeNull();
  });

  it('counts a line break as one character', () => {
    expect(validateNote(`${'x'.repeat(499)}\n${'x'.repeat(500)}`)).toBeNull();
    expect(validateNote(`${'x'.repeat(500)}\n${'x'.repeat(500)}`)).toBe(
      'At most 1000 characters: this note has 1001.'
    );
  });

  it.each(['a\r\nb', 'a\rb', 'a\vb', 'a\fb', 'a\u0085b', 'a\u2028b', 'a\u2029b'])(
    'refuses %j: a line ends with a line feed alone',
    (text) => {
      expect(validateNote(text)).toBe(NOTE_LINE_END);
    }
  );

  it('refuses another control character, and a blank text', () => {
    expect(validateNote('a\nb\tc')).toBe('No control character (tab, escape…) in a note.');
    expect(validateNote('a\n\u001bb')).toBe('No control character (tab, escape…) in a note.');
    expect(validateNote(' \n\n ')).toBe('A note is required.');
  });
});

describe('onOneLine', () => {
  it('puts one space for the line breaks, blank lines and the spaces around them', () => {
    expect(onOneLine('fan swapped \n\n  to watch')).toBe('fan swapped to watch');
  });

  it('leaves a text of one line as it is', () => {
    expect(onOneLine('fan  swapped')).toBe('fan  swapped');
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

describe('planWindowError', () => {
  const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const at = (startsAt: number, endsAt: number, lead = 0) => ({
    drainAt: startsAt - lead,
    startsAt,
    endsAt,
  });

  it('takes a start 5 minutes from now, an end after it, up to 7 days, drained up to 24 h before', () => {
    expect(planWindowError(at(NOW + 5 * MIN, NOW + 6 * MIN), NOW)).toBeNull();
    expect(planWindowError(at(NOW + HOUR, NOW + HOUR + 7 * DAY, 24 * HOUR), NOW)).toBeNull();
    // A lead that reaches into the past is taken: the store drains at once.
    expect(planWindowError(at(NOW + 30 * MIN, NOW + HOUR, 4 * HOUR), NOW)).toBeNull();
  });

  it('refuses a start too soon, an end not after it, and a plan longer than 7 days', () => {
    expect(planWindowError(at(NOW + 5 * MIN - 1, NOW + HOUR), NOW)).toBe(
      'Start at least 5 minutes from now.'
    );
    expect(planWindowError(at(NOW + HOUR, NOW + HOUR), NOW)).toBe('End after the start.');
    expect(planWindowError(at(NOW + HOUR, NOW + HOUR + 7 * DAY + 1), NOW)).toBe(
      'A plan lasts 7 days at most.'
    );
  });

  it('refuses a drain after the start, or more than 24 hours before it', () => {
    const late = { drainAt: NOW + 2 * HOUR, startsAt: NOW + HOUR, endsAt: NOW + 3 * HOUR };
    const message = 'Drain from comes before the start, at most 24 hours before.';
    expect(planWindowError(late, NOW)).toBe(message);
    expect(planWindowError(at(NOW + HOUR, NOW + 2 * HOUR, 24 * HOUR + 1), NOW)).toBe(message);
  });

  it('refuses a time that is not a number', () => {
    expect(planWindowError(at(NaN, NOW + HOUR), NOW)).toBe('Start at least 5 minutes from now.');
    expect(planWindowError(at(NOW + HOUR, NaN), NOW)).toBe('End after the start.');
    const drain = { drainAt: NaN, startsAt: NOW + HOUR, endsAt: NOW + 2 * HOUR };
    expect(planWindowError(drain, NOW)).toMatch(/^Drain from/);
  });

  it('offers the leads of the dialog, the longest being the limit', () => {
    expect(DRAIN_LEADS_H).toEqual([0, 1, 4, 12, 24]);
  });
});

describe('planReasonMax and planSuffix', () => {
  it('signs a plan\'s reason as " (plan p-3, alice)"', () => {
    expect(planSuffix('p-3', 'alice')).toBe(' (plan p-3, alice)');
  });

  it("leaves what the drain takes for bbui once BBUI's suffix for p-9999 is counted", () => {
    // 193 for bbui, less " (plan p-9999, alice)" (21) and " (plan p-9999, mlefevre)" (24).
    expect(planReasonMax('alice')).toBe(drainReasonMax('bbui') - 21);
    expect(planReasonMax('alice')).toBe(172);
    expect(planReasonMax('mlefevre')).toBe(169);
  });
});

describe('assigneeError', () => {
  const CHARS = 'Who intervenes is a user name: letters, digits, . _ or -.';

  it('takes a user name of 1 to 64 characters for who intervenes', () => {
    expect(assigneeError('jdoe')).toBeNull();
    expect(assigneeError('J.Doe_2-ops')).toBeNull();
    expect(assigneeError('0day')).toBeNull();
    expect(assigneeError('x'.repeat(64))).toBeNull();
    // Checked without the spaces around it, as the store keeps it.
    expect(assigneeError(' mlefevre ')).toBeNull();
    expect(assigneeError('  ')).toBe('A user name is required.');
    expect(assigneeError('x'.repeat(65))).toBe('At most 64 characters: this name has 65.');
  });

  it('refuses any other character, and a name that does not start with a letter or a digit', () => {
    for (const name of ['j doe', 'jdoe@corp', 'jdoe,alice', 'Jérôme', 'a\nb', 'a\tb']) {
      expect(assigneeError(name)).toBe(CHARS);
    }
    for (const name of ['-jdoe', '.jdoe', '_jdoe']) {
      expect(assigneeError(name)).toBe('A user name starts with a letter or a digit.');
    }
  });
});

describe('isFirstSeenKey', () => {
  it.each([
    ['1000 characters', 'x'.repeat(1000), true],
    ['1001 characters', 'x'.repeat(1001), false],
    ['2000 bytes', 'é'.repeat(1000), true],
    ['2001 bytes', '€'.repeat(667), false],
  ])('of %s', (_, key, fits) => {
    expect(isFirstSeenKey(key)).toBe(fits);
  });
});
