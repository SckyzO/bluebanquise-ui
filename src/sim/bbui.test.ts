import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { JournalQuery } from '../data/model';
import { expand } from '../data/nodeset';
import { silence } from './alerts';
import { addLogbookEntry, addNote, claim, endClaims, recordAction, release } from './bbui';
import { STEPS } from './steps';
import { bbuiHost, journalPage } from './serialize/bbui';
import { createWorld, host } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const DAY = 86_400_000;
const ISO_NOW = '2026-12-11T09:00:00.000Z';
const POST = { text: 'entry', part: null, serial: null, ticket: null };

// The seeds take the ids 1 to 9 (six history entries, g013's note, c211's entry, c017's claim):
// a new world's first write is the 10th.

describe('addNote', () => {
  it('adds a note at the world clock with the next id', () => {
    const w = createWorld(NOW);
    const first = addNote(w, ['c017'], '  Swapped the DIMM  ', 'jdoe');
    w.now += 60_000;
    const second = addNote(w, ['c017'], 'Back in production', 'mlefevre');
    expect(first).toEqual({
      id: 'n-10',
      kind: 'note',
      hosts: ['c017'],
      action: null,
      text: 'Swapped the DIMM',
      part: null,
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
    expect(second.id).toBe('n-11');
    expect(second.at).toBe(NOW + 60_000);
    expect(w.bbui.entries.slice(0, 2).map((n) => n.id)).toEqual(['n-11', 'n-10']);
  });

  it('refuses an unknown host, a blank, two-line or too long note, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => addNote(w, ['c017', 'nope'], 'text', 'jdoe')).toThrow('nope');
    expect(() => addNote(w, ['c017'], '   ', 'jdoe')).toThrow('A note is required.');
    expect(() => addNote(w, ['c017'], 'one\ntwo', 'jdoe')).toThrow(
      'One line only: the note holds a line break.'
    );
    expect(() => addNote(w, ['c017'], 'x'.repeat(1001), 'jdoe')).toThrow(
      'At most 1000 characters: this note has 1001.'
    );
    expect(() => addNote(w, ['c017'], 'text', '  ')).toThrow();
    expect(() => addNote(w, [], 'text', 'jdoe')).toThrow('A note needs a node.');
    expect(w.bbui).toEqual(before);
  });

  it('one note on c[001-004] shows on each of the four host records, stored once', () => {
    const w = createWorld(NOW);
    const count = w.bbui.entries.length;
    const note = addNote(w, expand('c[001-004]'), 'PDU A swapped', 'jdoe');
    expect(w.bbui.entries).toHaveLength(count + 1);
    for (const name of ['c001', 'c002', 'c003', 'c004']) {
      expect(bbuiHost(w, name).notes).toEqual([
        {
          id: note.id,
          hosts: 'c[001-004]',
          text: 'PDU A swapped',
          author: 'jdoe',
          created_at: ISO_NOW,
        },
      ]);
    }
    expect(bbuiHost(w, 'c005').notes).toEqual([]);
  });
});

describe('recordAction', () => {
  it('records an action at the world clock with the next id, and moves the revision', () => {
    const w = createWorld(NOW);
    const revision = w.bbui.revision;
    const made = recordAction(
      w,
      { hosts: ['c017', 'c018'], action: 'Drain', text: ' fan ' },
      'jdoe'
    );
    expect(made).toEqual({
      id: 'j-10',
      kind: 'action',
      hosts: ['c017', 'c018'],
      action: 'Drain',
      text: 'fan',
      part: null,
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
    expect(w.bbui.entries[0]).toBe(made);
    expect(w.bbui.revision).toBe(revision + 1);
    // An action that asked for no text, and a silence with no host matcher.
    w.now += 1000;
    expect(recordAction(w, { hosts: [], action: 'Silence', text: '' }, 'jdoe')).toMatchObject({
      id: 'j-11',
      hosts: [],
      text: '',
      at: NOW + 1000,
    });
    expect(w.bbui.revision).toBe(revision + 2);
    // On the wire an entry with no host is an empty node set.
    expect(journalPage(w.bbui.entries, query({})).entries.find((e) => e.id === 'j-11')?.hosts).toBe(
      ''
    );
    // A record dated back takes its place by time: the list stays newest first.
    const back = recordAction(
      w,
      { hosts: ['c018'], action: 'Resume', text: '' },
      'jdoe',
      NOW - DAY
    );
    expect(w.bbui.entries.indexOf(back)).toBeGreaterThan(0);
    const times = w.bbui.entries.map((e) => e.at);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('refuses an unknown host, an empty user or a second line, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    const ok = { hosts: ['c017'], action: 'Drain', text: 'fan' };
    expect(() => recordAction(w, { ...ok, hosts: ['c017', 'nope'] }, 'jdoe')).toThrow('nope');
    expect(() => recordAction(w, ok, ' ')).toThrow();
    expect(() => recordAction(w, { ...ok, text: 'one\ntwo' }, 'jdoe')).toThrow(
      'One line only: the reason holds a line break.'
    );
    expect(() => recordAction(w, { ...ok, text: 'x'.repeat(1001) }, 'jdoe')).toThrow(
      'At most 1000 characters: this reason has 1001.'
    );
    expect(w.bbui).toEqual(before);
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
      id: 'l-10',
      kind: 'logbook',
      hosts: ['c017'],
      action: null,
      text: 'PSU swapped',
      part: 'PSU 800 W',
      serial: 'S1',
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
    expect(w.bbui.entries[0]).toBe(full);
    const bare = addLogbookEntry(
      w,
      'c017',
      { text: 'Reseated', part: '', serial: null, ticket: null },
      'jdoe',
      NOW + 5
    );
    expect(bare).toMatchObject({ id: 'l-11', part: null, serial: null, at: NOW + 5 });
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

describe('one list of entries', () => {
  it('notes and logbook entries are journal rows under their own ids', () => {
    const w = createWorld(NOW);
    addNote(w, ['c017'], 'watching it', 'jdoe');
    addLogbookEntry(
      w,
      'c017',
      { text: 'PSU swapped', part: 'PSU 800 W', serial: null, ticket: 'RMA 1' },
      'mlefevre'
    );
    recordAction(w, { hosts: ['c017'], action: 'End maintenance', text: 'PSU ok' }, 'mlefevre');
    const page = journalPage(w.bbui.entries, query({ hosts: ['c017'] }));
    expect(page.entries).toEqual([
      {
        id: 'j-12',
        kind: 'action',
        hosts: 'c017',
        action: 'End maintenance',
        text: 'PSU ok',
        part: null,
        serial: null,
        ticket: null,
        author: 'mlefevre',
        created_at: ISO_NOW,
      },
      {
        id: 'l-11',
        kind: 'logbook',
        hosts: 'c017',
        action: null,
        text: 'PSU swapped',
        part: 'PSU 800 W',
        serial: null,
        ticket: 'RMA 1',
        author: 'mlefevre',
        created_at: ISO_NOW,
      },
      {
        id: 'n-10',
        kind: 'note',
        hosts: 'c017',
        action: null,
        text: 'watching it',
        part: null,
        serial: null,
        ticket: null,
        author: 'jdoe',
        created_at: ISO_NOW,
      },
      expect.objectContaining({ id: 'j-9', kind: 'claim', action: 'take' }),
    ]);
    // The host record reads the same rows: no text is stored twice.
    const record = bbuiHost(w, 'c017');
    expect(record.notes.map((n) => n.id)).toEqual(['n-10']);
    expect(record.logbook.map((e) => e.id)).toEqual(['l-11']);
  });

  it('claims write take, take over and release, a repeat claim writes nothing, and endClaims writes ended by bbui', () => {
    const w = createWorld(NOW);
    const claims = () =>
      w.bbui.entries
        .filter((e) => e.kind === 'claim')
        .map((e) => [e.id, e.hosts.join(), e.action, e.text, e.by, e.at]);
    claim(w, 'c018', 'jdoe');
    w.now += 60_000;
    claim(w, 'c018', 'mlefevre');
    const revision = w.bbui.revision;
    const entries = w.bbui.entries.length;
    w.now += 60_000;
    claim(w, 'c018', 'mlefevre'); // the holder again
    expect(w.bbui.revision).toBe(revision);
    expect(w.bbui.entries).toHaveLength(entries);
    release(w, 'c018', 'mlefevre');
    claim(w, 'c018', 'jdoe');
    w.now += 60_000;
    // c018 is clear, so its claim ends; c017 stays drained, so its claim stays.
    endClaims(w);
    expect(w.bbui.revision).toBe(revision + 3);
    expect(claims()).toEqual([
      ['j-14', 'c018', 'ended', 'Back in production', 'bbui', NOW + 180_000],
      ['j-13', 'c018', 'take', '', 'jdoe', NOW + 120_000],
      ['j-12', 'c018', 'release', '', 'mlefevre', NOW + 120_000],
      ['j-11', 'c018', 'take over', '', 'mlefevre', NOW + 60_000],
      ['j-10', 'c018', 'take', '', 'jdoe', NOW],
      ['j-9', 'c017', 'take', '', 'mlefevre', NOW - 20 * 60_000],
    ]);
  });

  it('keeps caps.store entries, the oldest dropped first', () => {
    const w = createWorld(NOW);
    expect(w.caps.store).toBe(500);
    for (let i = 0; i < 200; i++) {
      w.now += 1000;
      addNote(w, ['c017'], `note ${i}`, 'jdoe');
      addLogbookEntry(w, 'c017', POST, 'jdoe');
      recordAction(w, { hosts: ['c017'], action: 'Drain', text: '' }, 'jdoe');
    }
    // 9 seeds and 600 writes: the seeds went first, then the writes up to n-109. l-110 was written
    // at the same time as n-109: the lower id went first.
    expect(w.bbui.entries).toHaveLength(500);
    expect(w.bbui.entries[0].id).toBe('j-609');
    expect(w.bbui.entries.at(-1)?.id).toBe('l-110');
  });

  it('breaks a tie on the time by the id: the lower one goes first', () => {
    const w = createWorld(NOW);
    w.caps.store = 4;
    addLogbookEntry(w, 'c017', POST, 'jdoe'); // l-10
    addNote(w, ['c017'], 'same time', 'jdoe'); // n-11
    for (let i = 0; i < 3; i++) addNote(w, ['c017'], `later ${i}`, 'jdoe', NOW + 1 + i);
    // The seeds went first, then l-10 before n-11, which were written at the same time.
    expect(w.bbui.entries.map((e) => e.id)).toEqual(['n-14', 'n-13', 'n-12', 'n-11']);
  });

  it('the same world gives the same ids and times', () => {
    const run = () => {
      const w = createWorld(NOW);
      addNote(w, ['c017'], 'a', 'jdoe');
      w.now += 5000;
      addLogbookEntry(w, 'c018', POST, 'jdoe');
      recordAction(w, { hosts: ['c018'], action: 'Drain', text: 'b' }, 'jdoe');
      claim(w, 'c018', 'jdoe');
      endClaims(w);
      return w.bbui;
    };
    expect(run()).toEqual(run());
  });
});

describe('the seeds', () => {
  it("keeps the host page's seeds as entries, and c017's claim writes its take", () => {
    const w = createWorld(NOW);
    expect(w.bbui.entries.slice(0, 3)).toEqual([
      {
        id: 'j-9',
        kind: 'claim',
        hosts: ['c017'],
        action: 'take',
        text: '',
        part: null,
        serial: null,
        ticket: null,
        by: 'mlefevre',
        at: NOW - 20 * 60_000,
      },
      {
        id: 'l-8',
        kind: 'logbook',
        hosts: ['c211'],
        action: null,
        text: 'DIMM B2 replaced',
        part: '32 GB DDR5 RDIMM',
        serial: 'S2B2C211',
        ticket: 'RMA 88217',
        by: 'jdoe',
        at: NOW - 90 * 60_000,
      },
      {
        id: 'n-7',
        kind: 'note',
        hosts: ['g013'],
        action: null,
        text: 'Firmware 96.00.AF staged, waiting for vendor ack',
        part: null,
        serial: null,
        ticket: null,
        by: 'mlefevre',
        at: NOW - 4 * 3_600_000,
      },
    ]);
    expect([...w.bbui.claims]).toEqual([['c017', { by: 'mlefevre', since: NOW - 20 * 60_000 }]]);
  });

  it('the six history seeds are older than 8 days and none is on c017 or c211', () => {
    const w = createWorld(NOW);
    const history = w.bbui.entries.slice(3);
    expect(history).toHaveLength(6);
    for (const e of history) {
      expect(e.at).toBeLessThan(NOW - 8 * DAY);
      expect(e.hosts).not.toContain('c017');
      expect(e.hosts).not.toContain('c211');
    }
    expect(history).toContainEqual(
      expect.objectContaining({
        kind: 'logbook',
        hosts: ['c145'],
        text: 'NVMe swapped',
        ticket: 'RMA 87120',
        at: NOW - 73 * DAY,
      })
    );
    expect(history).toContainEqual(
      expect.objectContaining({
        kind: 'note',
        hosts: expand('c[321-352]'),
        text: 'BMC firmware 2.14 to 2.16',
        at: NOW - 33 * DAY,
      })
    );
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
    const before = structuredClone(w.bbui);
    expect(() => release(w, 'c017', 'jdoe')).toThrow('mlefevre');
    expect(() => release(w, 'c018', 'jdoe')).toThrow('no claim');
    expect(w.bbui).toEqual(before);
    release(w, 'c017', 'mlefevre');
    expect(w.bbui.claims.has('c017')).toBe(false);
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
    addNote(w, ['c017'], 'old', 'jdoe');
    w.now += 60_000;
    addNote(w, ['c017'], 'new', 'mlefevre');
    addNote(w, ['c018'], 'elsewhere', 'jdoe');
    expect(bbuiHost(w, 'c017')).toEqual({
      host: 'c017',
      notes: [
        {
          id: 'n-11',
          hosts: 'c017',
          text: 'new',
          author: 'mlefevre',
          created_at: '2026-12-11T09:01:00.000Z',
        },
        { id: 'n-10', hosts: 'c017', text: 'old', author: 'jdoe', created_at: ISO_NOW },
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
        id: 'l-8',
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

// Every entry of the last 90 days, unless a case narrows it.
const query = (change: Partial<JournalQuery>): JournalQuery => ({
  text: '',
  chip: null,
  hosts: [],
  by: null,
  since: NOW - 90 * DAY,
  offset: 0,
  limit: 25,
  ...change,
});

describe('journalPage', () => {
  it('the journal page finds "nvme" in a ticket\'s entry, c017 in an entry on c[001-032], a chip, an author, a window, a page', () => {
    const w = createWorld(NOW);
    recordAction(
      w,
      { hosts: expand('c[001-032]'), action: 'Start maintenance', text: 'Rack 1 PDU swap' },
      'alice'
    ); // j-10
    const ids = (change: Partial<JournalQuery>) =>
      journalPage(w.bbui.entries, query(change)).entries.map((e) => e.id);

    // The search looks in the text, part, serial, ticket and author, in any case, and finds a node
    // in the set that holds it.
    const nvme = w.bbui.entries.find((e) => e.text === 'NVMe swapped')!;
    expect(nvme.ticket).toBe('RMA 87120');
    expect(ids({ text: 'nvme' })).toEqual([nvme.id]);
    expect(ids({ text: '87120' })).toEqual([nvme.id]);
    // The action's own name counts too: "reset" finds the Power reset row, a note has none.
    const reset = w.bbui.entries.find((e) => e.action === 'Power reset')!;
    expect(reset.text).not.toMatch(/reset/i);
    expect(ids({ text: 'reset' })).toEqual([reset.id]);
    expect(ids({ text: 'MLEFEVRE' })).toEqual(
      w.bbui.entries.filter((e) => e.by === 'mlefevre').map((e) => e.id)
    );
    expect(ids({ text: 'c017' })).toEqual(['j-10', 'j-9']);
    expect(journalPage(w.bbui.entries, query({ text: 'c017' })).entries[0].hosts).toBe(
      'c[001-032]'
    );
    // The node filter: an entry whose set holds any of the hosts.
    expect(ids({ hosts: ['c017'] })).toEqual(['j-10', 'j-9']);
    expect(ids({ hosts: ['c099', 'c145'] })).toEqual([nvme.id]);

    const kinds = (change: Partial<JournalQuery>) =>
      journalPage(w.bbui.entries, query(change)).entries.map((e) => `${e.kind} ${e.action}`);
    expect(kinds({ chip: 'maintenances' })).toEqual([
      'action Start maintenance',
      'action End maintenance',
      'action Start maintenance',
    ]);
    expect(kinds({ chip: 'notes' })).toEqual(['note null', 'note null', 'note null']);
    expect(kinds({ chip: 'logbook' })).toEqual(['logbook null', 'logbook null']);
    expect(kinds({ chip: 'actions' })).toEqual(['claim take', 'action Power reset']);

    expect(ids({ by: 'alice' })).toEqual(
      w.bbui.entries.filter((e) => e.by === 'alice').map((e) => e.id)
    );
    expect(ids({ by: 'alice' })[0]).toBe('j-10');

    // The window is since <= at; its authors are the Person filter's options, sorted.
    const bmc = w.bbui.entries.find((e) => e.text === 'BMC firmware 2.14 to 2.16')!;
    const from = query({ since: bmc.at });
    expect(journalPage(w.bbui.entries, from).entries.map((e) => e.id)).toContain(bmc.id);
    expect(journalPage(w.bbui.entries, from).total).toBe(
      w.bbui.entries.filter((e) => e.at >= bmc.at).length
    );
    expect(ids({ since: bmc.at + 1 })).not.toContain(bmc.id);
    // The other filters do not narrow the authors.
    expect(journalPage(w.bbui.entries, query({ by: 'alice', chip: 'notes' })).authors).toEqual([
      'alice',
      'jdoe',
      'mlefevre',
    ]);

    // A page: the total counts every entry found.
    const all = ids({});
    expect(all).toHaveLength(10);
    const page = journalPage(w.bbui.entries, query({ offset: 2, limit: 3 }));
    expect(page.entries.map((e) => e.id)).toEqual(all.slice(2, 5));
    expect(page.total).toBe(10);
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
