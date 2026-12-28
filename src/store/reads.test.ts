import { describe, expect, it } from 'vitest';
import type { StoreClaim } from './claims';
import type { StoreEntry } from './entries';
import type { JournalQuery } from '../data/model';
import { hostRecord, journalPage, newestRecords, threadOf } from './reads';

// 11 December 2026, 09:00 UTC.
const NOW = Date.UTC(2026, 11, 11, 9);
const ISO_NOW = '2026-12-11T09:00:00.000Z';
const JDOE = { user: 'jdoe', role: 'operator' } as const;
const AKIM = { user: 'akim', role: 'viewer' } as const;

const entry = (id: string, change: Partial<StoreEntry>): StoreEntry => ({
  id,
  kind: 'note',
  hosts: ['c1'],
  action: null,
  text: id,
  part: null,
  serial: null,
  ticket: null,
  by: 'alice',
  at: NOW,
  ...change,
});

const claim: StoreClaim = { id: 'c-1', hosts: ['c1', 'c2'], by: 'alice', since: NOW };

const store = {
  entries: [
    entry('n-1', { hosts: ['c1', 'c2'] }),
    entry('l-2', { kind: 'logbook', part: 'PSU', serial: 'S1', ticket: 'T1' }),
    entry('j-3', { kind: 'action', action: 'Drain' }),
    entry('n-4', { hosts: ['c3'] }),
    entry('n-5', {}),
  ],
  claims: [claim],
};

describe('hostRecord', () => {
  it('gives the notes and the logbook that hold the host, in order, and its claim', () => {
    expect(hostRecord(store, 'c1', JDOE)).toEqual({
      host: 'c1',
      notes: [
        {
          id: 'n-1',
          hosts: 'c[1-2]',
          text: 'n-1',
          redacted: null,
          author: 'alice',
          created_at: ISO_NOW,
        },
        {
          id: 'n-5',
          hosts: 'c1',
          text: 'n-5',
          redacted: null,
          author: 'alice',
          created_at: ISO_NOW,
        },
      ],
      claim: { user: 'alice', since: ISO_NOW },
      logbook: [
        {
          id: 'l-2',
          text: 'l-2',
          redacted: null,
          part: 'PSU',
          serial: 'S1',
          ticket: 'T1',
          author: 'alice',
          created_at: ISO_NOW,
        },
      ],
    });
  });

  it('gives a viewer who and when, with null for what was typed', () => {
    const record = hostRecord(store, 'c1', AKIM);
    expect(record.notes.map((n) => [n.id, n.text, n.redacted, n.author])).toEqual([
      ['n-1', null, null, 'alice'],
      ['n-5', null, null, 'alice'],
    ]);
    expect(record.logbook).toEqual([
      {
        id: 'l-2',
        text: null,
        redacted: null,
        part: null,
        serial: null,
        ticket: null,
        author: 'alice',
        created_at: ISO_NOW,
      },
    ]);
  });

  it('gives no claim for a host nobody holds', () => {
    expect(hostRecord(store, 'c3', JDOE)).toMatchObject({ claim: null, logbook: [] });
  });
});

describe('newestRecords', () => {
  const note = entry('n-1', {});
  const logbook = entry('l-9', { kind: 'logbook' });
  const ids = (entries: StoreEntry[]) => newestRecords(entries, ['c1']).records.map((r) => r.id);

  // The store lists the higher id first in a millisecond: neither order nor id may decide.
  it('gives the note of a note and a logbook entry of the same millisecond', () => {
    expect(ids([logbook, note])).toEqual(['n-1']);
    expect(ids([note, logbook])).toEqual(['n-1']);
  });

  it('gives the first listed of two records of a kind of the same millisecond', () => {
    expect(ids([entry('n-2', {}), note])).toEqual(['n-2']);
    expect(ids([logbook, entry('l-3', { kind: 'logbook' })])).toEqual(['l-9']);
  });

  it('gives a newer logbook entry before an older note', () => {
    expect(ids([logbook, entry('n-1', { at: NOW - 1 })])).toEqual(['l-9']);
  });
});

describe('an entry whose text was removed', () => {
  const removed = { by: 'jdoe', at: NOW + 60_000, reason: 'it held a password' };
  const redacted = {
    by: 'jdoe',
    at: '2026-12-11T09:01:00.000Z',
    reason: 'it held a password',
  };
  const note = entry('n-1', { hosts: ['c1', 'c2'], text: '', removed });
  const repair = entry('l-2', {
    kind: 'logbook',
    text: '',
    part: 'PSU',
    serial: 'S1',
    ticket: 'T1',
    at: NOW - 1,
    removed,
  });
  const event = entry('j-3', {
    kind: 'removal',
    action: 'Removed the text of a note by alice',
    text: 'it held a password',
    by: 'jdoe',
    at: NOW + 60_000,
  });
  const entries = [event, note, repair];

  const query = (change: Partial<JournalQuery>): JournalQuery => ({
    text: '',
    chip: null,
    hosts: [],
    by: null,
    plan: null,
    since: 0,
    offset: 0,
    limit: 50,
    ...change,
  });

  it('stays on the record of its hosts, and says who, when and why', () => {
    const record = hostRecord({ entries, claims: [] }, 'c1', JDOE);
    expect(record.notes).toEqual([
      { id: 'n-1', hosts: 'c[1-2]', text: null, redacted, author: 'alice', created_at: ISO_NOW },
    ]);
    expect(record.logbook).toMatchObject([
      { id: 'l-2', text: null, redacted, part: 'PSU', serial: 'S1', ticket: 'T1' },
    ]);
  });

  it('says who and when to a viewer, not why', () => {
    const record = hostRecord({ entries, claims: [] }, 'c1', AKIM);
    for (const kept of [...record.notes, ...record.logbook]) {
      expect(kept).toMatchObject({ text: null, redacted: { ...redacted, reason: null } });
    }
  });

  it('is in the journal, the thread and the newest records', () => {
    const inJournal = journalPage(entries, query({})).entries;
    expect(inJournal.map((e) => [e.id, e.text, e.redacted])).toEqual([
      ['j-3', 'it held a password', null],
      ['n-1', null, redacted],
      ['l-2', null, redacted],
    ]);
    expect(threadOf(entries, ['c2'], 0).entries).toMatchObject([{ id: 'n-1', redacted }]);
    expect(newestRecords(entries, ['c1']).records).toEqual([
      {
        id: 'n-1',
        kind: 'note',
        hosts: 'c1',
        text: null,
        redacted,
        author: 'alice',
        created_at: ISO_NOW,
      },
    ]);
  });

  it('is found by the reason of its removal, and the removal is under Actions', () => {
    const ids = (change: Partial<JournalQuery>) =>
      journalPage(entries, query(change)).entries.map((e) => e.id);
    expect(ids({ text: 'HELD a password' })).toEqual(['j-3', 'n-1', 'l-2']);
    expect(ids({ chip: 'actions' })).toEqual(['j-3']);
    expect(ids({ chip: 'notes', text: 'password' })).toEqual(['n-1']);
    // Not by who removed it: that is the removal's own author.
    expect(ids({ chip: 'notes', text: 'jdoe' })).toEqual([]);
  });
});
