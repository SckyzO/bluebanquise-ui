import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { silence } from './alerts';
import { addLogbookEntry, addNote, claim, endClaims, release } from './bbui';
import { STEPS } from './steps';
import { bbuiHost } from './serialize/bbui';
import { createWorld, host } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

describe('addNote', () => {
  it('adds a note at the world clock with the next id', () => {
    const w = createWorld(NOW);
    const first = addNote(w, 'c017', '  Swapped the DIMM  ', 'jdoe');
    w.now += 60_000;
    const second = addNote(w, 'c017', 'Back in production', 'mlefevre');
    expect(first).toEqual({
      id: 'n-3',
      host: 'c017',
      text: 'Swapped the DIMM',
      by: 'jdoe',
      at: NOW,
    });
    expect(second.id).toBe('n-4');
    expect(second.at).toBe(NOW + 60_000);
    expect(w.bbui.notes.slice(0, 2).map((n) => n.id)).toEqual(['n-4', 'n-3']);
  });

  it('refuses an unknown host, a blank, two-line or too long note, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => addNote(w, 'nope', 'text', 'jdoe')).toThrow('nope');
    expect(() => addNote(w, 'c017', '   ', 'jdoe')).toThrow('A note is required.');
    expect(() => addNote(w, 'c017', 'one\ntwo', 'jdoe')).toThrow(
      'One line only: the note holds a line break.'
    );
    expect(() => addNote(w, 'c017', 'x'.repeat(1001), 'jdoe')).toThrow(
      'At most 1000 characters: this note has 1001.'
    );
    expect(() => addNote(w, 'c017', 'text', '  ')).toThrow();
    expect(w.bbui).toEqual(before);
  });

  it('the same world gives the same ids and times', () => {
    const run = () => {
      const w = createWorld(NOW);
      addNote(w, 'c017', 'a', 'jdoe');
      w.now += 5000;
      addNote(w, 'c018', 'b', 'jdoe');
      return w.bbui;
    };
    expect(run()).toEqual(run());
  });

  it('keeps caps.store notes and entries together, the oldest first out', () => {
    const w = createWorld(NOW);
    const post = { text: 'entry', part: null, serial: null, ticket: null };
    for (let i = 0; i < 101; i++) {
      w.now += 1000;
      addNote(w, 'c017', `note ${i}`, 'jdoe');
      addLogbookEntry(w, 'c017', post, 'jdoe');
    }
    expect(w.bbui.notes.length + w.bbui.logbook.length).toBe(w.caps.store);
    // The seeds were the oldest (g013's note, then c211's entry), then the first note and entry.
    const ids = [...w.bbui.notes, ...w.bbui.logbook].map((e) => e.id);
    expect(ids).not.toContain('n-1');
    expect(ids).not.toContain('l-2');
    expect(ids).not.toContain('n-3');
    expect(ids).not.toContain('l-4');
    expect(ids).toContain('n-5');
    expect(w.bbui.logbook[0].id).toBe('l-204');
  });

  it('breaks a tie on the time by the id: the lower one goes first', () => {
    const w = createWorld(NOW);
    w.caps.store = 4;
    const post = { text: 'entry', part: null, serial: null, ticket: null };
    addLogbookEntry(w, 'c017', post, 'jdoe'); // l-3
    addNote(w, 'c017', 'same time', 'jdoe'); // n-4
    for (let i = 0; i < 3; i++) addNote(w, 'c017', `later ${i}`, 'jdoe', NOW + 1 + i);
    // The seeds went first, then l-3 before n-4, which were written at the same time.
    expect([...w.bbui.notes, ...w.bbui.logbook].map((e) => e.id).sort()).toEqual([
      'n-4',
      'n-5',
      'n-6',
      'n-7',
    ]);
  });

  it('a new world has only the seeds', () => {
    const w = createWorld(NOW);
    expect(w.bbui.notes).toEqual([
      {
        id: 'n-1',
        host: 'g013',
        text: 'Firmware 96.00.AF staged, waiting for vendor ack',
        by: 'mlefevre',
        at: NOW - 4 * 3_600_000,
      },
    ]);
    expect(w.bbui.logbook).toEqual([
      {
        id: 'l-2',
        host: 'c211',
        text: 'DIMM B2 replaced',
        part: '32 GB DDR5 RDIMM',
        serial: 'S2B2C211',
        ticket: 'RMA 88217',
        by: 'jdoe',
        at: NOW - 90 * 60_000,
      },
    ]);
    expect([...w.bbui.claims]).toEqual([['c017', { by: 'mlefevre', since: NOW - 20 * 60_000 }]]);
  });
});

describe('claim and release', () => {
  it("claim takes a free claim and takes over another's", () => {
    const w = createWorld(NOW);
    claim(w, 'c018', 'jdoe');
    expect(w.bbui.claims.get('c018')).toEqual({ by: 'jdoe', since: NOW });
    w.now += 60_000;
    claim(w, 'c018', 'mlefevre');
    expect(w.bbui.claims.get('c018')).toEqual({ by: 'mlefevre', since: NOW + 60_000 });
    w.now += 60_000;
    claim(w, 'c018', 'mlefevre'); // the holder again: since stays
    expect(w.bbui.claims.get('c018')).toEqual({ by: 'mlefevre', since: NOW + 60_000 });
    expect(() => claim(w, 'nope', 'jdoe')).toThrow('nope');
    expect(() => claim(w, 'c018', ' ')).toThrow();
  });

  it("release ends the holder's claim, and throws for another user or no claim", () => {
    const w = createWorld(NOW);
    expect(() => release(w, 'c017', 'jdoe')).toThrow('mlefevre');
    expect(w.bbui.claims.has('c017')).toBe(true);
    expect(() => release(w, 'c018', 'jdoe')).toThrow('no claim');
    release(w, 'c017', 'mlefevre');
    expect(w.bbui.claims.has('c017')).toBe(false);
  });
});

describe('addLogbookEntry', () => {
  it('adds a logbook entry with its fields, a blank optional one as null', () => {
    const w = createWorld(NOW);
    const full = addLogbookEntry(
      w,
      'c017',
      { text: ' PSU swapped ', part: ' PSU 800 W ', serial: 'S1', ticket: '  ' },
      'jdoe'
    );
    expect(full).toEqual({
      id: 'l-3',
      host: 'c017',
      text: 'PSU swapped',
      part: 'PSU 800 W',
      serial: 'S1',
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
    expect(w.bbui.logbook[0]).toBe(full);
    const bare = addLogbookEntry(
      w,
      'c017',
      { text: 'Reseated', part: '', serial: null, ticket: null },
      'jdoe',
      NOW + 5
    );
    expect(bare).toMatchObject({ id: 'l-4', part: null, serial: null, at: NOW + 5 });
  });

  it('refuses a blank text, a two-line field or a part of 101 characters, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    const ok = { text: 'text', part: null, serial: null, ticket: null };
    // Each refusal names its field, as the dialog does.
    expect(() => addLogbookEntry(w, 'c017', { ...ok, text: '  ' }, 'jdoe')).toThrow(
      'An entry is required.'
    );
    expect(() => addLogbookEntry(w, 'c017', { ...ok, serial: 'a\nb' }, 'jdoe')).toThrow(
      'One line only: the serial holds a line break.'
    );
    expect(() => addLogbookEntry(w, 'c017', { ...ok, part: 'x'.repeat(101) }, 'jdoe')).toThrow(
      'At most 100 characters: this part has 101.'
    );
    expect(() => addLogbookEntry(w, 'c017', { ...ok, ticket: 'a\tb' }, 'jdoe')).toThrow(
      'No control character (tab, escape…) in a ticket.'
    );
    expect(() => addLogbookEntry(w, 'nope', ok, 'jdoe')).toThrow('nope');
    expect(() => addLogbookEntry(w, 'c017', ok, ' ')).toThrow();
    expect(w.bbui).toEqual(before);
  });
});

describe('endClaims', () => {
  it('is the last step', () => {
    expect(STEPS.at(-1)).toBe(endClaims);
  });

  it('ends a claim once the host is back in production with no alert firing, and keeps it before', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c018');
    const alert = {
      name: 'Probe',
      severity: 'warning',
      host: 'c018',
      summary: 'x',
      since: NOW,
      state: 'firing',
      derived: false,
    } as const;
    claim(w, 'c018', 'jdoe');
    const hold = (mutate: () => void, undo: () => void) => {
      mutate();
      endClaims(w);
      expect(w.bbui.claims.has('c018')).toBe(true);
      undo();
    };
    hold(
      () => (h.sup.latched = true),
      () => (h.sup.latched = false)
    );
    hold(
      () => (h.sup.maintenance = { reason: 'r', by: 'u', since: NOW }),
      () => (h.sup.maintenance = null)
    );
    hold(
      () => (h.slurm!.drain = true),
      () => (h.slurm!.drain = false)
    );
    hold(
      () => (h.slurm!.down = true),
      () => (h.slurm!.down = false)
    );
    hold(
      () => w.alerts.push(alert),
      () => w.alerts.pop()
    );
    // A pending alert does not hold it, and neither does another host's.
    w.alerts.push({ ...alert, state: 'pending' }, { ...alert, host: 'c019' });
    endClaims(w);
    expect(w.bbui.claims.has('c018')).toBe(false);
    expect(w.bbui.claims.has('c017')).toBe(true); // still drained
  });

  it('a silenced alert does not hold it', () => {
    const w = createWorld(NOW);
    claim(w, 'c018', 'jdoe');
    w.alerts.push({
      name: 'Probe',
      severity: 'warning',
      host: 'c018',
      summary: 'x',
      since: NOW,
      state: 'firing',
      derived: false,
    });
    endClaims(w);
    expect(w.bbui.claims.has('c018')).toBe(true);
    silence(w, { alertname: 'Probe', host: 'c018' }, 1, 'jdoe');
    endClaims(w);
    expect(w.bbui.claims.has('c018')).toBe(false);
  });
  it('an inhibited alert keeps the claim', () => {
    const w = createWorld(NOW);
    claim(w, 'c018', 'jdoe');
    const base = {
      severity: 'critical',
      host: 'c018',
      summary: 'x',
      since: NOW,
      state: 'firing',
      derived: false,
    } as const;
    w.alerts.push({ ...base, name: 'NodeDown' }, { ...base, name: 'BlueBanquiseHostError' });
    // The silence takes NodeDown out. The host error stays, inhibited by it: a rule's doing, not a person's.
    silence(w, { alertname: 'NodeDown', host: 'c018' }, 1, 'jdoe');
    endClaims(w);
    expect(w.bbui.claims.has('c018')).toBe(true);
  });
});

describe('bbuiHost', () => {
  it('writes ISO times, newest first', () => {
    const w = createWorld(NOW);
    addNote(w, 'c017', 'old', 'jdoe');
    w.now += 60_000;
    addNote(w, 'c017', 'new', 'mlefevre');
    addNote(w, 'c018', 'elsewhere', 'jdoe');
    expect(bbuiHost(w, 'c017')).toEqual({
      host: 'c017',
      notes: [
        { id: 'n-4', text: 'new', author: 'mlefevre', created_at: '2026-12-11T09:01:00.000Z' },
        { id: 'n-3', text: 'old', author: 'jdoe', created_at: '2026-12-11T09:00:00.000Z' },
      ],
      claim: { user: 'mlefevre', since: '2026-12-11T08:40:00.000Z' },
      logbook: [],
    });
  });

  it('answers an empty list for a host with no note, and throws for an unknown one', () => {
    const w = createWorld(NOW);
    expect(bbuiHost(w, 'c018')).toEqual({ host: 'c018', notes: [], claim: null, logbook: [] });
    expect(bbuiHost(w, 'c211').logbook).toEqual([
      {
        id: 'l-2',
        text: 'DIMM B2 replaced',
        part: '32 GB DDR5 RDIMM',
        serial: 'S2B2C211',
        ticket: 'RMA 88217',
        author: 'jdoe',
        created_at: '2026-12-11T07:30:00.000Z',
      },
    ]);
    expect(() => bbuiHost(w, 'nope')).toThrow('nope');
  });
});

describe('the store stays deterministic', () => {
  it('uses no real clock, random source or timer', () => {
    for (const file of ['bbui.ts', 'serialize/bbui.ts']) {
      const text = readFileSync(`src/sim/${file}`, 'utf8');
      expect(text).not.toMatch(/Date\.now|Math\.random|setTimeout|setInterval/);
    }
  });
});
