import { describe, expect, it } from 'vitest';
import type { StoreClaim } from './claims';
import type { StoreEntry } from './entries';
import { hostRecord, newestRecords } from './reads';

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
        { id: 'n-1', hosts: 'c[1-2]', text: 'n-1', author: 'alice', created_at: ISO_NOW },
        { id: 'n-5', hosts: 'c1', text: 'n-5', author: 'alice', created_at: ISO_NOW },
      ],
      claim: { user: 'alice', since: ISO_NOW },
      logbook: [
        {
          id: 'l-2',
          text: 'l-2',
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
    expect(record.notes.map((n) => [n.id, n.text, n.author])).toEqual([
      ['n-1', null, 'alice'],
      ['n-5', null, 'alice'],
    ]);
    expect(record.logbook).toEqual([
      {
        id: 'l-2',
        text: null,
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
