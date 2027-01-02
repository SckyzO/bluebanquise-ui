import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { JournalQuery } from '../data/model';
import { expand } from '../data/nodeset';
import { SILENCE_UNTIL_MAINTENANCE_MS } from '../data/silences';
import type { StoreEntry } from '../store/entries';
import { journalPage, threadOf } from '../store/reads';
import { expireSilence, silence, silenceState } from './alerts';
import {
  addLogbookEntry,
  addNote,
  bbuiWorker,
  claimHosts,
  linkSilence,
  markRead,
  recordAction,
  releaseHosts,
  removeText,
  reportFirstSeen,
  write,
} from './bbui';
import { STEPS } from './steps';
import { bbuiHost, boardOf } from './serialize/bbui';
import { advance, createWorld, host, type SimAlert, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 86_400_000;
const ISO_NOW = '2026-12-11T09:00:00.000Z';
const JDOE = { user: 'jdoe', role: 'operator' } as const;
const POST = { text: 'entry', part: null, serial: null, ticket: null };

// The seeds take the ids before FIRST: twenty entries, five claims that take two ids each (one for
// the claim, one for its entry), then three plans that do the same. A new world's first write
// takes FIRST; `id('n', 2)` is the note two ids after it.
const FIRST = createWorld(NOW).bbui.nextId;
const id = (prefix: 'n' | 'l' | 'j' | 'c', after = 0) => `${prefix}-${FIRST + after}`;

const firingOn = (name: string): SimAlert => ({
  name: 'NodeHighLoad',
  severity: 'warning',
  host: name,
  summary: 'x',
  since: NOW,
  state: 'firing',
  derived: false,
});

const claimIds = (w: World) => w.bbui.claims.map((c) => c.id);
const claimOf = (w: World, name: string) => w.bbui.claims.find((c) => c.hosts.includes(name));

describe('addNote', () => {
  it('adds a note at the world clock with the next id', () => {
    const w = createWorld(NOW);
    const first = addNote(w, ['c017'], '  Swapped the DIMM  ', 'jdoe');
    w.now += 60_000;
    const second = addNote(w, ['c017'], 'Back in production', 'mlefevre');
    expect(first).toEqual({
      id: id('n'),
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
    expect(second.id).toBe(id('n', 1));
    expect(second.at).toBe(NOW + 60_000);
    expect(w.bbui.entries.slice(0, 2).map((n) => n.id)).toEqual([id('n', 1), id('n')]);
  });

  it('refuses an unknown host, a blank or too long note, or one with a tab, and changes nothing', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => addNote(w, ['c017', 'nope'], 'text', 'jdoe')).toThrow('nope');
    expect(() => addNote(w, ['c017'], '   ', 'jdoe')).toThrow('A note is required.');
    expect(() => addNote(w, ['c017'], 'one\ttwo', 'jdoe')).toThrow(
      'No control character (tab, escape…) in a note.'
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
      expect(bbuiHost(w, name, JDOE).notes).toEqual([
        {
          id: note.id,
          hosts: 'c[001-004]',
          text: 'PDU A swapped',
          redacted: null,
          author: 'jdoe',
          created_at: ISO_NOW,
        },
      ]);
    }
    expect(bbuiHost(w, 'c005', JDOE).notes).toEqual([]);
  });
});

describe('removeText', () => {
  it('puts another entry in the place of the note, which a snapshot may hold', () => {
    const w = createWorld(NOW);
    const note = addNote(w, ['c017'], 'BMC password: hunter2', 'jdoe');
    const before = { ...note };
    w.now += MIN;
    removeText(w, note.id, ' It held a password ', 'alice');
    expect(note).toEqual(before);
    const removed = { by: 'alice', at: NOW + MIN, reason: 'It held a password' };
    expect(w.bbui.entries.slice(0, 2)).toEqual([
      expect.objectContaining({ kind: 'removal', by: 'alice', at: NOW + MIN }),
      { ...note, text: '', removed },
    ]);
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
      id: id('j'),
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
      id: id('j', 1),
      hosts: [],
      text: '',
      at: NOW + 1000,
    });
    expect(w.bbui.revision).toBe(revision + 2);
    // On the wire an entry with no host is an empty node set.
    expect(
      journalPage(w.bbui.entries, query({})).entries.find((e) => e.id === id('j', 1))?.hosts
    ).toBe('');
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

  it('keeps the time End maintenance and Resume say their hosts left production, and only theirs', () => {
    const w = createWorld(NOW);
    const resume = recordAction(
      w,
      { hosts: ['c018'], action: 'Resume', text: '', outSince: NOW - 3 * HOUR },
      'jdoe'
    );
    expect(resume.outSince).toBe(NOW - 3 * HOUR);
    // The client saw no time: the record says so.
    const end = recordAction(
      w,
      { hosts: ['c019'], action: 'End maintenance', text: 'ok', outSince: null },
      'jdoe'
    );
    expect(end.outSince).toBeNull();
    const drain = recordAction(w, { hosts: ['c018'], action: 'Drain', text: 'fan' }, 'jdoe');
    expect(drain).not.toHaveProperty('outSince');
  });

  it('keeps how many batches an action went in, on the journal wire only when it has them', () => {
    const w = createWorld(NOW);
    recordAction(
      w,
      { hosts: ['c018', 'c019'], action: 'Power off', text: 'rack', batches: 2 },
      'jdoe'
    );
    recordAction(w, { hosts: ['c020'], action: 'Drain', text: 'fan' }, 'jdoe');
    const wire = journalPage(w.bbui.entries, query({})).entries;
    const of = (action: string) => wire.find((e) => e.action === action);
    expect(of('Power off')?.batches).toBe(2);
    expect(of('Drain')).not.toHaveProperty('batches');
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
      id: id('l'),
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
    expect(bare).toMatchObject({ id: id('l', 1), part: null, serial: null, at: NOW + 5 });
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
        id: id('j', 2),
        kind: 'action',
        hosts: 'c017',
        action: 'End maintenance',
        text: 'PSU ok',
        redacted: null,
        part: null,
        serial: null,
        ticket: null,
        plan: null,
        author: 'mlefevre',
        created_at: ISO_NOW,
      },
      {
        id: id('l', 1),
        kind: 'logbook',
        hosts: 'c017',
        action: null,
        text: 'PSU swapped',
        redacted: null,
        part: 'PSU 800 W',
        serial: null,
        ticket: 'RMA 1',
        plan: null,
        author: 'mlefevre',
        created_at: ISO_NOW,
      },
      {
        id: id('n'),
        kind: 'note',
        hosts: 'c017',
        action: null,
        text: 'watching it',
        redacted: null,
        part: null,
        serial: null,
        ticket: null,
        plan: null,
        author: 'jdoe',
        created_at: ISO_NOW,
      },
      expect.objectContaining({ id: 'j-25', kind: 'claim', action: 'take' }),
    ]);
    // The host record reads the same rows: no text is stored twice.
    const record = bbuiHost(w, 'c017', JDOE);
    expect(record.notes.map((n) => n.id)).toEqual([id('n')]);
    expect(record.logbook.map((e) => e.id)).toEqual([id('l', 1)]);
  });

  it('claims write take, take over and release, a repeat claim writes nothing, and the worker writes ended by bbui', () => {
    const w = createWorld(NOW);
    const claims = () =>
      w.bbui.entries
        .filter((e) => e.kind === 'claim' && e.at >= NOW - 20 * MIN)
        .map((e) => [e.id, e.hosts.join(), e.action, e.text, e.by, e.at]);
    // The clock moves through the timers, so the packs read on: the worker reads Slurm fresh.
    const later = () => advance(w, w.now + 60_000);
    claimHosts(w, ['c018'], 'jdoe', true);
    later();
    claimHosts(w, ['c018'], 'mlefevre', true);
    const revision = w.bbui.revision;
    const entries = w.bbui.entries.length;
    later();
    claimHosts(w, ['c018'], 'mlefevre', true); // the holder again
    expect(w.bbui.revision).toBe(revision);
    expect(w.bbui.entries).toHaveLength(entries);
    releaseHosts(w, ['c018'], 'mlefevre');
    claimHosts(w, ['c018'], 'jdoe', true);
    later();
    // c018 is clear, so its claim ends; c017 stays drained, so its claim stays.
    bbuiWorker(w, w.now);
    expect(w.bbui.revision).toBe(revision + 3);
    // Each claim takes an id of its own, from the same counter: FIRST, FIRST + 2, FIRST + 5.
    expect(claims()).toEqual([
      [id('j', 7), 'c018', 'ended', 'Back in production', 'bbui', NOW + 180_000],
      [id('j', 6), 'c018', 'take', '', 'jdoe', NOW + 120_000],
      [id('j', 4), 'c018', 'release', '', 'mlefevre', NOW + 120_000],
      [id('j', 3), 'c018', 'take over', '', 'mlefevre', NOW + 60_000],
      [id('j', 1), 'c018', 'take', '', 'jdoe', NOW],
      ['j-25', 'c017', 'take', '', 'mlefevre', NOW - 20 * MIN],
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
    // The seeded entries and 600 writes: the seeds went first, then the first 100 writes, up to
    // the note FIRST + 99. The logbook entry after it was written at the same time: the lower id
    // went first.
    expect(w.bbui.entries).toHaveLength(500);
    expect(w.bbui.entries[0].id).toBe(id('j', 599));
    expect(w.bbui.entries.at(-1)?.id).toBe(id('l', 100));
  });

  it('breaks a tie on the time by the id: the lower one goes first', () => {
    const w = createWorld(NOW);
    w.caps.store = 4;
    addLogbookEntry(w, 'c017', POST, 'jdoe'); // FIRST
    addNote(w, ['c017'], 'same time', 'jdoe'); // FIRST + 1
    for (let i = 0; i < 3; i++) addNote(w, ['c017'], `later ${i}`, 'jdoe', NOW + 1 + i);
    // The seeds went first, then the logbook entry before the note written at the same time.
    expect(w.bbui.entries.map((e) => e.id)).toEqual([
      id('n', 4),
      id('n', 3),
      id('n', 2),
      id('n', 1),
    ]);
  });

  it('the same world gives the same ids and times', () => {
    const run = () => {
      const w = createWorld(NOW);
      addNote(w, ['c017'], 'a', 'jdoe');
      w.now += 5000;
      addLogbookEntry(w, 'c018', POST, 'jdoe');
      recordAction(w, { hosts: ['c018', 'c019'], action: 'Drain', text: 'b' }, 'jdoe');
      claimHosts(w, ['c017', 'c018', 'c019', 'c020'], 'jdoe', false);
      w.now += 5000;
      claimHosts(w, ['c017', 'c020', 'c021'], 'alice', true);
      releaseHosts(w, ['c019'], 'jdoe');
      // jdoe's c018 is clear: its claim ends. alice's holds c017, still drained.
      bbuiWorker(w, w.now);
      markRead(w, 'alice');
      reportFirstSeen(w, w.now, ['c018|check:ssh']);
      return w.bbui;
    };
    const first = run();
    expect(first).toEqual(run());
    // Ids and times, not only a shape: the run took and ended claims.
    expect(first.entries[0]).toMatchObject({ action: 'ended', by: 'bbui', at: NOW + 10_000 });
  });
});

describe('write', () => {
  const PLAN_ENTRY: Omit<StoreEntry, 'id' | 'at'> = {
    kind: 'plan',
    hosts: ['c033', 'c034'],
    action: 'drained',
    text: 'PDU swap (plan p-26, alice)',
    part: null,
    serial: null,
    ticket: null,
    by: 'bbui',
    plan: 'p-26',
  };

  it("files a plan's entry under a j- id with its plan, in its place by time, and moves the revision", () => {
    const w = createWorld(NOW);
    const revision = w.bbui.revision;
    const made = write(w, { ...PLAN_ENTRY, at: NOW });
    expect(made).toEqual({ id: id('j'), ...PLAN_ENTRY, at: NOW });
    expect(w.bbui.entries[0]).toBe(made);
    expect(w.bbui.revision).toBe(revision + 1);
    // The returns of a plan carry when its nodes left production.
    const back = write(w, {
      ...PLAN_ENTRY,
      action: 'Resume',
      at: NOW + MIN,
      outSince: NOW - HOUR,
    });
    expect(back).toMatchObject({ id: id('j', 1), plan: 'p-26', outSince: NOW - HOUR });
    // Dated back, it takes its place by time.
    const old = write(w, { ...PLAN_ENTRY, action: 'created', at: NOW - DAY });
    expect(w.bbui.entries.indexOf(old)).toBeGreaterThan(1);
  });

  it('the entries of no plan keep their shape: no plan field', () => {
    const w = createWorld(NOW);
    const note = addNote(w, ['c017'], 'watching it', 'jdoe');
    const action = recordAction(w, { hosts: ['c017'], action: 'Drain', text: 'fan' }, 'jdoe');
    claimHosts(w, ['c018'], 'jdoe', false);
    for (const e of [note, action, w.bbui.entries[0]]) expect(e).not.toHaveProperty('plan');
  });
});

describe('the seeds', () => {
  it('a new world holds the seeds', () => {
    const w = createWorld(NOW);
    // The claims, on nodes that are not clear, so the worker keeps them.
    expect(w.bbui.claims).toEqual([
      { id: 'c-8', hosts: ['g013'], by: 'mlefevre', since: NOW - 5 * HOUR },
      { id: 'c-14', hosts: ['c098'], by: 'alice', since: NOW - 2 * HOUR - 40 * MIN },
      { id: 'c-16', hosts: ['c211', 'c212'], by: 'jdoe', since: NOW - HOUR - 50 * MIN },
      { id: 'c-21', hosts: ['io11'], by: 'jdoe', since: NOW - 30 * MIN },
      { id: 'c-24', hosts: ['c017'], by: 'mlefevre', since: NOW - 20 * MIN },
    ]);
    bbuiWorker(w, w.now);
    expect(claimIds(w)).toEqual(['c-8', 'c-14', 'c-16', 'c-21', 'c-24']);

    // The last day, newest first, in minutes ago: each claim wrote its take.
    const ago = (at: number) => (NOW - at) / MIN;
    const recent = w.bbui.entries
      .filter((e) => e.at > NOW - 8 * DAY && e.kind !== 'plan')
      .map((e) => [e.id, e.kind, e.hosts.join(), e.action, e.text, e.by, ago(e.at)]);
    expect(recent).toEqual([
      ['j-25', 'claim', 'c017', 'take', '', 'mlefevre', 20],
      ['n-23', 'note', 'io11', null, 'Purging old scratch, 4 TB to go', 'jdoe', 25],
      ['j-22', 'claim', 'io11', 'take', '', 'jdoe', 30],
      ['j-20', 'action', 'c088', 'Resume', '', 'alice', 40],
      ['l-19', 'logbook', 'c088', null, 'Fan replaced', 'alice', 60],
      ['l-18', 'logbook', 'c211', null, 'DIMM B2 replaced', 'jdoe', 90],
      ['j-17', 'claim', 'c211,c212', 'take', '', 'jdoe', 110],
      ['j-15', 'claim', 'c098', 'take', '', 'alice', 160],
      ['j-13', 'action', 'c122', 'Resume', '', 'mlefevre', 195],
      ['j-12', 'action', 'c122', 'End maintenance', 'DIMM A1 swapped', 'mlefevre', 195],
      ['l-11', 'logbook', 'c122', null, 'DIMM A1 swapped', 'mlefevre', 240],
      [
        'n-10',
        'note',
        'g013',
        null,
        'Firmware 96.00.AF staged, waiting for vendor ack',
        'mlefevre',
        240,
      ],
      ['j-9', 'claim', 'g013', 'take', '', 'mlefevre', 300],
      ['n-7', 'note', 'c098', null, 'IB port 1 errors climb, cable to check', 'mlefevre', 1200],
    ]);
    // Back today: the returns say when their nodes left production, 3 h 52 min and 27 h ago.
    expect(
      w.bbui.entries.filter((e) => e.outSince !== undefined).map((e) => [e.id, ago(e.outSince!)])
    ).toEqual([
      ['j-20', 232],
      ['j-13', 1620],
      ['j-12', 1620],
    ]);
    expect(w.bbui.entries.find((e) => e.id === 'l-18')).toMatchObject({
      part: '32 GB DDR5 RDIMM',
      serial: 'S2B2C211',
      ticket: 'RMA 88217',
    });
    // The plans' created entries, two days back, by their authors: planner.test.ts pins the plans.
    expect(
      w.bbui.entries
        .filter((e) => e.kind === 'plan')
        .map((e) => [e.id, e.plan, e.action, e.by, ago(e.at)])
    ).toEqual([
      ['j-31', 'p-30', 'created', 'jdoe', 2880],
      ['j-29', 'p-28', 'created', 'alice', 2880],
      ['j-27', 'p-26', 'created', 'mlefevre', 2880],
    ]);
    expect(w.bbui.entries).toHaveLength(23);
    expect(w.bbui.nextId).toBe(32);
    expect(w.bbui.lastVisit).toEqual(new Map([['jdoe', NOW - 16 * HOUR]]));
    expect(w.bbui.firstSeen.size).toBe(0);
  });

  it('the six history seeds are older than 8 days and none is on c017 or c211', () => {
    const w = createWorld(NOW);
    const history = w.bbui.entries.filter((e) => e.at < NOW - 8 * DAY);
    expect(history).toHaveLength(6);
    for (const e of history) {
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

describe('claimHosts and releaseHosts', () => {
  it('claimHosts takes the free hosts, every host with takeOver, and ends a claim left empty', () => {
    const w = createWorld(NOW);
    const revision = w.bbui.revision;
    // Without takeOver, mlefevre's c017 stays hers; a host named twice is taken once.
    expect(claimHosts(w, ['c017', 'c018', 'c019', 'c018'], 'jdoe', false)).toEqual([
      'c018',
      'c019',
    ]);
    expect(w.bbui.claims.at(-1)).toEqual({
      id: id('c'),
      hosts: ['c018', 'c019'],
      by: 'jdoe',
      since: NOW,
    });
    expect(w.bbui.entries[0]).toEqual({
      id: id('j', 1),
      kind: 'claim',
      hosts: ['c018', 'c019'],
      action: 'take',
      text: '',
      part: null,
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
    expect(w.bbui.revision).toBe(revision + 1);

    // With takeOver, alice takes c017 from mlefevre, c019 from jdoe and c020 that nobody held.
    w.now += MIN;
    expect(claimHosts(w, ['c017', 'c019', 'c020'], 'alice', true)).toEqual([
      'c017',
      'c019',
      'c020',
    ]);
    expect(claimOf(w, 'c019')).toEqual({
      id: id('c', 2),
      hosts: ['c017', 'c019', 'c020'],
      by: 'alice',
      since: NOW + MIN,
    });
    expect(w.bbui.entries[0]).toMatchObject({
      id: id('j', 3),
      hosts: ['c017', 'c019', 'c020'],
      action: 'take over',
      by: 'alice',
    });
    // jdoe keeps c018. mlefevre's claim held c017 alone: it ended, and the take over says so.
    expect(claimOf(w, 'c018')).toMatchObject({ id: id('c'), hosts: ['c018'], since: NOW });
    expect(claimIds(w)).not.toContain('c-24');
    expect(w.bbui.entries.filter((e) => e.action === 'ended')).toEqual([]);
    expect(w.bbui.revision).toBe(revision + 2);

    // The user's own hosts are skipped, another's are left without takeOver: nothing to take
    // writes nothing.
    const before = structuredClone(w.bbui);
    expect(claimHosts(w, ['c018'], 'jdoe', true)).toEqual([]);
    expect(claimHosts(w, ['c018'], 'alice', false)).toEqual([]);
    expect(claimHosts(w, [], 'jdoe', true)).toEqual([]);
    expect(w.bbui).toEqual(before);

    // takeOver on free hosts takes over nobody: a take.
    expect(claimHosts(w, ['c021'], 'jdoe', true)).toEqual(['c021']);
    expect(w.bbui.entries[0]).toMatchObject({ hosts: ['c021'], action: 'take' });

    // An unknown host or no user: it throws, and changes nothing.
    const kept = structuredClone(w.bbui);
    expect(() => claimHosts(w, ['c022', 'nope'], 'jdoe', false)).toThrow('nope');
    expect(() => claimHosts(w, ['c022'], ' ', false)).toThrow();
    expect(w.bbui).toEqual(kept);
  });

  it('an Assign to me on an item someone just claimed takes only what is still free', () => {
    const w = createWorld(NOW);
    // jdoe's Now shows c[018-021] with nobody on it; mlefevre takes c019 from its host page first.
    claimHosts(w, ['c019'], 'mlefevre', true);
    w.now += 5000;
    expect(claimHosts(w, expand('c[018-021]'), 'jdoe', false)).toEqual(['c018', 'c020', 'c021']);
    expect(claimOf(w, 'c019')?.by).toBe('mlefevre');
    expect(w.bbui.entries[0]).toMatchObject({
      hosts: ['c018', 'c020', 'c021'],
      action: 'take',
      by: 'jdoe',
    });
    // alice's Assign to me on the same item, a moment later, finds nothing free: no claim, no
    // entry.
    const before = structuredClone(w.bbui);
    expect(claimHosts(w, expand('c[018-021]'), 'alice', false)).toEqual([]);
    expect(w.bbui).toEqual(before);
  });

  it("releaseHosts keeps the user's other hosts, and throws for hosts the user does not hold", () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019', 'c020'], 'jdoe', false); // FIRST
    w.now += MIN;
    releaseHosts(w, ['c019'], 'jdoe');
    expect(claimOf(w, 'c018')).toEqual({
      id: id('c'),
      hosts: ['c018', 'c020'],
      by: 'jdoe',
      since: NOW,
    });
    expect(claimOf(w, 'c019')).toBeUndefined();
    expect(w.bbui.entries[0]).toMatchObject({
      id: id('j', 2),
      kind: 'claim',
      hosts: ['c019'],
      action: 'release',
      text: '',
      by: 'jdoe',
      at: NOW + MIN,
    });
    // Of a list, only the user's hosts go: c017 stays mlefevre's.
    releaseHosts(w, ['c017', 'c018'], 'jdoe');
    expect(w.bbui.entries[0]).toMatchObject({ hosts: ['c018'], action: 'release' });
    expect(claimOf(w, 'c017')?.by).toBe('mlefevre');
    // Its last host released, the claim ends: the release says it, with no ended entry.
    releaseHosts(w, ['c020'], 'jdoe');
    expect(claimIds(w)).not.toContain(id('c'));
    expect(w.bbui.entries.filter((e) => e.action === 'ended')).toEqual([]);

    // jdoe holds none of these: 9.5's 409, and nothing changes.
    const before = structuredClone(w.bbui);
    expect(() => releaseHosts(w, ['c017'], 'jdoe')).toThrow(
      'c017 is assigned to mlefevre, not to jdoe.'
    );
    expect(() => releaseHosts(w, ['c018', 'c019'], 'jdoe')).toThrow(
      'c[018-019] are not assigned to anyone.'
    );
    expect(() => releaseHosts(w, ['nope'], 'jdoe')).toThrow('nope');
    expect(() => releaseHosts(w, [], 'jdoe')).toThrow();
    expect(w.bbui).toEqual(before);
  });
});

describe('claimHosts and releaseHosts on one host, as the host page calls them', () => {
  it("a take-over claim takes a free host and takes over another's", () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018'], 'jdoe', true);
    expect(claimOf(w, 'c018')).toMatchObject({ by: 'jdoe', since: NOW });
    w.now += 60_000;
    claimHosts(w, ['c018'], 'mlefevre', true);
    expect(claimOf(w, 'c018')).toMatchObject({ by: 'mlefevre', since: NOW + 60_000 });
    w.now += 60_000;
    claimHosts(w, ['c018'], 'mlefevre', true); // the holder again: since stays
    expect(claimOf(w, 'c018')).toMatchObject({ by: 'mlefevre', since: NOW + 60_000 });
    expect(() => claimHosts(w, ['nope'], 'jdoe', true)).toThrow('nope');
    expect(() => claimHosts(w, ['c018'], ' ', true)).toThrow();
  });

  it("a release ends the holder's claim, and throws for another user or no claim", () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => releaseHosts(w, ['c017'], 'jdoe')).toThrow('mlefevre');
    expect(() => releaseHosts(w, ['c018'], 'jdoe')).toThrow('c018 is not assigned to anyone.');
    expect(w.bbui).toEqual(before);
    releaseHosts(w, ['c017'], 'mlefevre');
    expect(claimOf(w, 'c017')).toBeUndefined();
  });
});

describe('bbuiWorker', () => {
  it('is the last step', () => {
    expect(STEPS.at(-1)).toBe(bbuiWorker);
  });

  it('the worker ends a claim once all its hosts are clear, not when one is, with "Back in production" by bbui', () => {
    const w = createWorld(NOW);
    const [a, b] = [host(w, 'c018'), host(w, 'c019')];
    a.slurm!.drain = true;
    b.sup.maintenance = { reason: 'r', by: 'jdoe', since: NOW };
    claimHosts(w, ['c018', 'c019'], 'jdoe', false); // FIRST
    bbuiWorker(w, w.now);
    // c018 comes back: c019 still holds the claim, whole.
    a.slurm!.drain = false;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toMatchObject({ id: id('c'), hosts: ['c018', 'c019'] });

    w.now += MIN;
    b.sup.maintenance = null;
    const revision = w.bbui.revision;
    bbuiWorker(w, w.now);
    expect(claimIds(w)).not.toContain(id('c'));
    expect(w.bbui.entries[0]).toEqual({
      id: id('j', 2),
      kind: 'claim',
      hosts: ['c018', 'c019'],
      action: 'ended',
      text: 'Back in production',
      part: null,
      serial: null,
      ticket: null,
      by: 'bbui',
      at: NOW + MIN,
    });
    expect(w.bbui.revision).toBe(revision + 1);
    // The seeded claims are on nodes that are not clear, so they stay; nothing to end writes nothing.
    expect(claimIds(w)).toEqual(['c-8', 'c-14', 'c-16', 'c-21', 'c-24']);
    bbuiWorker(w, w.now);
    expect(w.bbui.revision).toBe(revision + 1);
  });

  it('keeps a claim while a host is latched, failing, in maintenance, drained, down or alerting', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c018');
    const alert = firingOn('c018');
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    const hold = (mutate: () => void, undo: () => void) => {
      mutate();
      bbuiWorker(w, w.now);
      expect(claimOf(w, 'c018')).toBeDefined();
      undo();
    };
    hold(
      () => (h.sup.latched = true),
      () => (h.sup.latched = false)
    );
    // Acknowledged but still failing: Supervision says error.
    hold(
      () => (h.sup.failed = { ssh: 'timeout' }),
      () => (h.sup.failed = {})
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
    w.alerts.push({ ...alert, state: 'pending' }, { ...alert, host: 'c020' });
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
    expect(claimOf(w, 'c017')).toBeDefined(); // still drained
  });

  it('keeps a claim while its node does not respond: its slurmd fails, or its host boots', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c018');
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    // No probe pass since: Supervision still vouches for it, and only Slurm says idle*.
    h.faults.ssh_check_services = 'slurmd inactive (failed), sshd active';
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    delete h.faults.ssh_check_services;
    h.upAt = w.now + 1;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    // Booted, its slurmd answers: nothing holds the claim any more.
    h.upAt = w.now;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
  });

  it('an alert-only claim ends with its alert', () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    w.alerts.push(firingOn('c019'));
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    // The alert resolves: nothing holds the claim any more.
    w.alerts.pop();
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
    expect(w.bbui.entries[0]).toMatchObject({
      hosts: ['c018', 'c019'],
      action: 'ended',
      by: 'bbui',
    });
  });

  it('a silenced alert keeps the claim, as Now keeps its item', () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    w.alerts.push({ ...firingOn('c018'), name: 'Probe' });
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    // The silence mutes the alert, not the problem: Now still lists it, "Silenced until …".
    silence(w, { alertname: 'Probe', hosts: ['c018'], endsAt: NOW + HOUR, comment: 'c' }, 'jdoe');
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    // Resolved, it holds nothing any more.
    w.alerts.pop();
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
  });

  it('an inhibited alert keeps the claim', () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    const base = { ...firingOn('c018'), severity: 'critical' } as const;
    w.alerts.push({ ...base, name: 'NodeDown' }, { ...base, name: 'BlueBanquiseHostError' });
    // The silence takes NodeDown out. The host error stays, inhibited by it: a rule's doing, not a person's.
    silence(
      w,
      { alertname: 'NodeDown', hosts: ['c018'], endsAt: NOW + HOUR, comment: 'c' },
      'jdoe'
    );
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
  });

  it('a host whose Slurm read is stale keeps its claim', () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019'], 'jdoe', false);
    // io01 is no Slurm node: a stale Slurm says nothing of it, so it holds nothing there.
    claimHosts(w, ['io01'], 'alice', false);
    // Older than three of Slurm's 30 s refresh periods.
    w.packs.slurm.asOf = w.now - 90_001;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeDefined();
    expect(claimOf(w, 'io01')).toBeUndefined();
    // Fresh again, it says c018 and c019 are back.
    w.packs.slurm.asOf = w.now;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
  });

  it('a host Supervision never probed, or last probed too long ago, keeps its claim', () => {
    const w = createWorld(NOW);
    // c301 is new to the inventory: Supervision never probed it.
    claimHosts(w, ['c301'], 'jdoe', false);
    claimHosts(w, ['c018'], 'jdoe', false);
    // Supervision passes every 30 min: past three periods, what it said of c018 is stale.
    host(w, 'c018').sup.last = w.now - 90 * MIN - 1;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c301')).toBeDefined();
    expect(claimOf(w, 'c018')).toBeDefined();
    host(w, 'c018').sup.last = w.now;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
    expect(claimOf(w, 'c301')).toBeDefined();
  });

  it('a new problem on a host whose claim ended starts with no claim', () => {
    const w = createWorld(NOW);
    claimHosts(w, ['c018', 'c019'], 'jdoe', false); // FIRST
    bbuiWorker(w, w.now); // FIRST + 2
    expect(claimOf(w, 'c018')).toBeUndefined();
    host(w, 'c018').slurm!.drain = true;
    w.now += MIN;
    bbuiWorker(w, w.now);
    expect(claimOf(w, 'c018')).toBeUndefined();
    expect(bbuiHost(w, 'c018', JDOE).claim).toBeNull();
    // Whoever takes it next takes a free node: a new claim, its own id and time, and a take.
    expect(claimHosts(w, ['c018'], 'mlefevre', false)).toEqual(['c018']);
    expect(claimOf(w, 'c018')).toEqual({
      id: id('c', 3),
      hosts: ['c018'],
      by: 'mlefevre',
      since: NOW + MIN,
    });
    expect(w.bbui.entries[0]).toMatchObject({ hosts: ['c018'], action: 'take' });
  });
});

describe('silences until a maintenance ends', () => {
  // c018 and c019 in maintenance, silenced together until it ends: the 7-day end the dialog gives,
  // and the link. No claim is left, so the worker's claim part has nothing to do.
  function linked() {
    const w = createWorld(NOW);
    w.bbui.claims = [];
    for (const name of ['c018', 'c019']) {
      host(w, name).sup.maintenance = { reason: 'fan swap', by: 'jdoe', since: NOW };
    }
    const endsAt = NOW + SILENCE_UNTIL_MAINTENANCE_MS;
    const sid = silence(w, { hosts: ['c018', 'c019'], endsAt, comment: 'fan swap' }, 'jdoe');
    linkSilence(w, sid, ['c018', 'c019']);
    const made = w.silences.find((s) => s.id === sid)!;
    return { w, sid, made, state: () => silenceState(made, w.now) };
  }
  const expiries = (w: World) => w.bbui.entries.filter((e) => e.action === 'Expire silence');
  const leave = (w: World, name: string) => (host(w, name).sup.maintenance = null);

  it('the worker expires a linked silence once the last host leaves maintenance, with its entry', () => {
    const { w, made, state } = linked();
    w.now += MIN;
    leave(w, 'c018');
    leave(w, 'c019');
    const revision = w.bbui.revision;
    bbuiWorker(w, w.now);
    expect(state()).toBe('expired');
    expect(made.endsAt).toBe(NOW + MIN);
    expect(w.bbui.entries[0]).toEqual({
      id: id('j'),
      kind: 'action',
      hosts: ['c018', 'c019'],
      action: 'Expire silence',
      text: 'Silence expired: the maintenance of c[018-019] ended',
      part: null,
      serial: null,
      ticket: null,
      by: 'bbui',
      at: NOW + MIN,
    });
    expect(w.bbui.revision).toBe(revision + 1);
    // The link went with it: the next pass writes nothing.
    expect(w.bbui.silenceLinks).toEqual([]);
    bbuiWorker(w, w.now);
    expect(expiries(w)).toHaveLength(1);
  });

  it('keeps it while one host is still in maintenance', () => {
    const { w, state } = linked();
    leave(w, 'c018');
    w.now += MIN;
    bbuiWorker(w, w.now);
    expect(state()).toBe('active');
    expect(expiries(w)).toEqual([]);
    expect(w.bbui.silenceLinks).toHaveLength(1);
  });

  it('the 7-day endsAt stays as a safety expiry', () => {
    const { w, made, state } = linked();
    expect(made.endsAt - made.startsAt).toBe(7 * DAY);
    // The maintenance never ends: the silence ends at its own end all the same, and the worker
    // drops the link with no entry, as Alertmanager ended it.
    w.now = made.endsAt - 1;
    bbuiWorker(w, w.now);
    expect(state()).toBe('active');
    w.now = made.endsAt;
    bbuiWorker(w, w.now);
    expect(state()).toBe('expired');
    expect(made.endsAt).toBe(NOW + 7 * DAY);
    expect(w.bbui.silenceLinks).toEqual([]);
    expect(expiries(w)).toEqual([]);
  });

  it('drops with no entry a link whose silence was expired by hand, or that Alertmanager forgot', () => {
    const byHand = linked();
    expireSilence(byHand.w, byHand.sid);
    leave(byHand.w, 'c018');
    leave(byHand.w, 'c019');
    bbuiWorker(byHand.w, byHand.w.now);
    expect(byHand.w.bbui.silenceLinks).toEqual([]);
    expect(expiries(byHand.w)).toEqual([]);
    // Alertmanager forgets a silence 120 h after it ended, maintenance or not.
    const gone = linked();
    gone.w.silences = [];
    bbuiWorker(gone.w, gone.w.now);
    expect(gone.w.bbui.silenceLinks).toEqual([]);
  });

  it('linkSilence throws, and changes nothing, for no node, an unknown node or silence; it moves no revision', () => {
    const w = createWorld(NOW);
    const sid = silence(w, { hosts: ['c018'], endsAt: NOW + HOUR, comment: 'c' }, 'jdoe');
    const before = structuredClone(w.bbui);
    expect(() => linkSilence(w, sid, [])).toThrow(/node/);
    expect(() => linkSilence(w, sid, ['c018', 'nope'])).toThrow(/nope/);
    expect(() => linkSilence(w, 'nope', ['c018'])).toThrow(/silence/);
    expect(w.bbui).toEqual(before);
    linkSilence(w, sid, ['c018']);
    expect(w.bbui.silenceLinks).toEqual([{ silence: sid, hosts: ['c018'] }]);
    expect(w.bbui.revision).toBe(before.revision);
  });
});

describe('last visits and first-seen times', () => {
  it("markRead sets the user's last visit to the world clock", () => {
    const w = createWorld(NOW);
    const revision = w.bbui.revision;
    const entries = w.bbui.entries.length;
    w.now += MIN;
    expect(markRead(w, 'alice')).toBe(NOW + MIN);
    expect(markRead(w, 'jdoe')).toBe(NOW + MIN);
    expect(w.bbui.lastVisit).toEqual(
      new Map([
        ['jdoe', NOW + MIN],
        ['alice', NOW + MIN],
      ])
    );
    // The board's windows follow the visit, so the revision moves; a visit writes no entry.
    expect(w.bbui.revision).toBe(revision + 2);
    expect(w.bbui.entries).toHaveLength(entries);
    expect(() => markRead(w, ' ')).toThrow();
    expect(w.bbui.revision).toBe(revision + 2);
  });

  it('reportFirstSeen keeps, sets and drops keys, and moves the revision only on a change', () => {
    const w = createWorld(NOW);
    const DRAIN = 'c018|slurm:drain:bad fan';
    const SSH = 'c019|check:ssh';
    const DMESG = 'c020|check:ssh_check_dmesg_errors';
    const revision = w.bbui.revision;
    reportFirstSeen(w, NOW, [DRAIN, SSH]);
    expect(w.bbui.firstSeen).toEqual(
      new Map([
        [DRAIN, { at: NOW, lastSent: NOW }],
        [SSH, { at: NOW, lastSent: NOW }],
      ])
    );
    expect(w.bbui.revision).toBe(revision + 1);

    // A known key keeps its time: the board shows nothing new, so the revision stays.
    w.now += MIN;
    reportFirstSeen(w, w.now, [DRAIN, SSH]);
    expect(w.bbui.firstSeen.get(DRAIN)).toEqual({ at: NOW, lastSent: NOW + MIN });
    expect(w.bbui.revision).toBe(revision + 1);

    // A new key takes the time the UI saw it.
    w.now += MIN;
    reportFirstSeen(w, NOW + MIN + 500, [DRAIN, DMESG]);
    expect(w.bbui.firstSeen.get(DMESG)).toEqual({ at: NOW + MIN + 500, lastSent: NOW + 2 * MIN });
    expect(w.bbui.revision).toBe(revision + 2);

    // A key not sent stays a day after it was last sent: a UI whose pack went stale sends none, and
    // the times must not start over when the pack comes back.
    w.now = NOW + MIN + DAY - 1;
    reportFirstSeen(w, w.now, [DRAIN]);
    expect(w.bbui.firstSeen.has(SSH)).toBe(true);
    expect(w.bbui.revision).toBe(revision + 2);
    w.now = NOW + MIN + DAY;
    reportFirstSeen(w, w.now, [DRAIN]);
    expect([...w.bbui.firstSeen.keys()]).toEqual([DRAIN, DMESG]);
    expect(w.bbui.revision).toBe(revision + 3);

    // Sent again after more than a day, a key starts over.
    w.now += 2 * DAY;
    reportFirstSeen(w, w.now, [DRAIN]);
    expect(w.bbui.firstSeen).toEqual(new Map([[DRAIN, { at: w.now, lastSent: w.now }]]));
  });
});

describe('a first-seen time that is not a time', () => {
  it('is refused, and the board still reads', () => {
    const w = createWorld(NOW);
    const before = structuredClone(w.bbui);
    expect(() => reportFirstSeen(w, NaN, ['c018|check:ssh'])).toThrow(
      'The time a signal was first seen is not a valid time.'
    );
    expect(w.bbui).toEqual(before);
    expect(() => boardOf(w, JDOE, NOW)).not.toThrow();
  });
});

describe('bbuiHost', () => {
  it('writes ISO times, newest first', () => {
    const w = createWorld(NOW);
    addNote(w, ['c017'], 'old', 'jdoe');
    w.now += 60_000;
    addNote(w, ['c017'], 'new', 'mlefevre');
    addNote(w, ['c018'], 'elsewhere', 'jdoe');
    expect(bbuiHost(w, 'c017', JDOE)).toEqual({
      host: 'c017',
      notes: [
        {
          id: id('n', 1),
          hosts: 'c017',
          text: 'new',
          redacted: null,
          author: 'mlefevre',
          created_at: '2026-12-11T09:01:00.000Z',
        },
        {
          id: id('n'),
          hosts: 'c017',
          text: 'old',
          redacted: null,
          author: 'jdoe',
          created_at: ISO_NOW,
        },
      ],
      claim: { user: 'mlefevre', since: '2026-12-11T08:40:00.000Z' },
      logbook: [],
    });
  });

  it('answers an empty list for a host with no note, and throws for an unknown one', () => {
    const w = createWorld(NOW);
    expect(bbuiHost(w, 'c018', JDOE)).toEqual({
      host: 'c018',
      notes: [],
      claim: null,
      logbook: [],
    });
    expect(bbuiHost(w, 'c211', JDOE).logbook).toEqual([
      {
        id: 'l-18',
        text: 'DIMM B2 replaced',
        redacted: null,
        part: '32 GB DDR5 RDIMM',
        serial: 'S2B2C211',
        ticket: 'RMA 88217',
        author: 'jdoe',
        created_at: '2026-12-11T07:30:00.000Z',
      },
    ]);
    expect(() => bbuiHost(w, 'nope', JDOE)).toThrow('nope');
  });
});

// Every entry of the last 90 days, unless a case narrows it.
const query = (change: Partial<JournalQuery>): JournalQuery => ({
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since: NOW - 90 * DAY,
  offset: 0,
  limit: 25,
  ...change,
});

describe('boardOf', () => {
  const TODAY = Date.UTC(2026, 11, 11);
  const resume = (w: World, name: string, text: string, outSince: number | null) =>
    recordAction(w, { hosts: [name], action: 'Resume', text, outSince }, 'alice');

  it('titles a return by the logbook written while its nodes were out, else a note, else its text', () => {
    const w = createWorld(NOW);
    const out = NOW - 2 * HOUR;
    // c050: a logbook entry beats a newer note.
    addLogbookEntry(w, 'c050', { ...POST, text: 'PSU swapped' }, 'alice', NOW - HOUR);
    addNote(w, ['c050', 'c051'], 'cable reseated', 'alice', NOW - 30 * MIN);
    resume(w, 'c050', '', out);
    // c051: its logbook entry is older than its time out; the note on both nodes is not.
    addLogbookEntry(w, 'c051', { ...POST, text: 'old repair' }, 'alice', NOW - 3 * HOUR);
    resume(w, 'c051', '', out);
    // c052: no time out known, so nothing is known to be of that time.
    addLogbookEntry(w, 'c052', { ...POST, text: 'fan swapped' }, 'alice', NOW - HOUR);
    resume(w, 'c052', 'probes green', null);
    // c053: nothing written while out.
    recordAction(
      w,
      { hosts: ['c053'], action: 'End maintenance', text: 'done', outSince: out },
      'alice'
    );
    // Newest first, then the seeded returns of c088 and c122.
    expect(boardOf(w, JDOE, TODAY).back.map((e) => [e.hosts, e.title])).toEqual([
      ['c053', 'done'],
      ['c052', 'probes green'],
      ['c051', 'cable reseated'],
      ['c050', 'PSU swapped'],
      ['c088', 'Fan replaced'],
      ['c122', 'DIMM A1 swapped'],
      ['c122', 'DIMM A1 swapped'],
    ]);
  });

  it('keeps 7 days at most: the last updates, and the returns since a visit older than that', () => {
    const w = createWorld(NOW);
    const back = (name: string, ago: number) =>
      recordAction(
        w,
        { hosts: [name], action: 'Resume', text: '', outSince: null },
        'alice',
        NOW - ago
      );
    back('c070', 8 * DAY);
    back('c071', 6 * DAY);
    markRead(w, 'jdoe', NOW - 10 * DAY);
    const board = boardOf(w, JDOE, TODAY);
    expect(board.back.map((e) => e.hosts)).toEqual(['c088', 'c122', 'c122', 'c071']);
    const updateOf = (name: string) =>
      board.last_updates.find((e) => expand(e.hosts).includes(name));
    expect(updateOf('c070')).toBeUndefined();
    expect(updateOf('c071')).toMatchObject({ action: 'Resume', out_since: null });
    expect(board.me).toEqual({ user: 'jdoe', last_visit: '2026-12-01T09:00:00.000Z' });
  });
});

describe('journalPage', () => {
  it('the journal page finds "nvme" in a ticket\'s entry, c017 in an entry on c[001-032], a chip, an author, a window, a page', () => {
    const w = createWorld(NOW);
    recordAction(
      w,
      { hosts: expand('c[001-032]'), action: 'Start maintenance', text: 'Rack 1 PDU swap' },
      'alice'
    ); // FIRST
    const ids = (change: Partial<JournalQuery>) =>
      journalPage(w.bbui.entries, query(change)).entries.map((e) => e.id);

    // The search looks in the text, part, serial, ticket and author, in any case, and finds a node
    // in the set that holds it.
    const nvme = w.bbui.entries.find((e) => e.text === 'NVMe swapped')!;
    expect(nvme.ticket).toBe('RMA 87120');
    expect(ids({ text: 'nvme' })).toEqual([nvme.id]);
    expect(ids({ text: '87120' })).toEqual([nvme.id]);
    // "nvme" is in its text too: its part alone and its serial alone find it as well.
    expect([nvme.part, nvme.serial]).toEqual(['NVMe 3.84 TB U.2', 'S6EUNX0T187']);
    expect(ids({ text: '3.84 tb' })).toEqual([nvme.id]);
    expect(ids({ text: 's6eunx0t187' })).toEqual([nvme.id]);
    // The action's own name counts too: "reset" finds the Power reset row, a note has none.
    const reset = w.bbui.entries.find((e) => e.action === 'Power reset')!;
    expect(reset.text).not.toMatch(/reset/i);
    expect(ids({ text: 'reset' })).toEqual([reset.id]);
    expect(ids({ text: 'MLEFEVRE' })).toEqual(
      w.bbui.entries.filter((e) => e.by === 'mlefevre').map((e) => e.id)
    );
    expect(ids({ text: 'c017' })).toEqual([id('j'), 'j-25']);
    expect(journalPage(w.bbui.entries, query({ text: 'c017' })).entries[0].hosts).toBe(
      'c[001-032]'
    );
    // The node filter: an entry whose set holds any of the hosts.
    expect(ids({ hosts: ['c017'] })).toEqual([id('j'), 'j-25']);
    expect(ids({ hosts: ['c099', 'c145'] })).toEqual([nvme.id]);

    const kinds = (change: Partial<JournalQuery>) =>
      journalPage(w.bbui.entries, query(change)).entries.map((e) => `${e.kind} ${e.action}`);
    expect(kinds({ chip: 'maintenances' })).toEqual([
      'action Start maintenance',
      'action End maintenance',
      'plan created',
      'plan created',
      'plan created',
      'action End maintenance',
      'action Start maintenance',
    ]);
    expect(kinds({ chip: 'notes' })).toEqual(Array(5).fill('note null'));
    expect(kinds({ chip: 'logbook' })).toEqual(Array(4).fill('logbook null'));
    expect(kinds({ chip: 'actions' })).toEqual([
      'claim take',
      'claim take',
      'action Resume',
      'claim take',
      'claim take',
      'action Resume',
      'claim take',
      'action Power reset',
    ]);

    expect(ids({ by: 'alice' })).toEqual(
      w.bbui.entries.filter((e) => e.by === 'alice').map((e) => e.id)
    );
    expect(ids({ by: 'alice' })[0]).toBe(id('j'));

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
    expect(all).toHaveLength(24);
    const page = journalPage(w.bbui.entries, query({ offset: 2, limit: 3 }));
    expect(page.entries.map((e) => e.id)).toEqual(all.slice(2, 5));
    expect(page.total).toBe(24);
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

describe('threadOf', () => {
  it('the thread of c[301-304] since a time, oldest first', () => {
    const w = createWorld(NOW);
    const since = NOW + MIN;
    recordAction(w, { hosts: ['c301'], action: 'Drain', text: 'before' }, 'jdoe', NOW);
    recordAction(w, { hosts: ['c302'], action: 'Drain', text: 'first' }, 'jdoe', since);
    recordAction(w, { hosts: ['c101'], action: 'Drain', text: 'elsewhere' }, 'jdoe', since + MIN);
    recordAction(w, { hosts: [], action: 'Silence', text: 'no host' }, 'jdoe', since + MIN);
    recordAction(
      w,
      { hosts: ['c303', 'c101'], action: 'Resume', text: 'second' },
      'mlefevre',
      since + 2 * MIN
    );
    const thread = threadOf(w.bbui.entries, ['c301', 'c302', 'c303', 'c304'], since);
    expect(thread.entries.map((e) => e.text)).toEqual(['first', 'second']);
    expect(thread.more).toBe(false);
  });

  it('breaks a tie on the time by the id: the lower one, written first, comes first', () => {
    const w = createWorld(NOW);
    const at = NOW + MIN;
    recordAction(w, { hosts: ['c301'], action: 'Drain', text: 'written first' }, 'jdoe', at);
    recordAction(w, { hosts: ['c302'], action: 'Resume', text: 'written second' }, 'alice', at);
    const thread = threadOf(w.bbui.entries, ['c301', 'c302'], at);
    expect(thread.entries.map((e) => [e.id, e.text])).toEqual([
      [id('j'), 'written first'],
      [id('j', 1), 'written second'],
    ]);
  });

  it('past 200 entries, the 200 newest, and more is true', () => {
    const w = createWorld(NOW);
    for (let i = 0; i < 250; i++) {
      recordAction(
        w,
        { hosts: ['c301'], action: 'Probe', text: `e${i}` },
        'jdoe',
        NOW + (i + 1) * MIN
      );
    }
    const thread = threadOf(w.bbui.entries, ['c301'], NOW + MIN);
    expect(thread.entries).toHaveLength(200);
    expect(thread.entries[0].text).toBe('e50');
    expect(thread.entries[199].text).toBe('e249');
    expect(thread.more).toBe(true);
    expect(threadOf(w.bbui.entries, ['c301'], NOW + 51 * MIN).more).toBe(false);
  });
});
