import { describe, expect, it } from 'vitest';
import type { BbuiJournalEntry, BbuiHostRecord } from '../wire';
import { fromBbuiBoard, fromBbuiHost, fromBbuiJournal } from './bbui';

const record = (notes: BbuiHostRecord['notes']): BbuiHostRecord => ({
  host: 'c017',
  notes,
  claim: null,
  logbook: [],
});

describe('fromBbuiHost', () => {
  it('turns a wire note into a model note, times in ms, its node set expanded', () => {
    const store = fromBbuiHost(
      record([
        {
          id: 'n-1',
          hosts: 'c[016-017]',
          text: 'Swapped the DIMM',
          author: 'jdoe',
          created_at: '2026-12-11T09:00:00Z',
        },
      ])
    );
    expect(store.notes).toEqual([
      {
        id: 'n-1',
        hosts: ['c016', 'c017'],
        text: 'Swapped the DIMM',
        by: 'jdoe',
        at: Date.UTC(2026, 11, 11, 9),
      },
    ]);
  });

  it('sorts newest first', () => {
    const store = fromBbuiHost(
      record([
        { id: 'n-1', hosts: 'c017', text: 'a', author: 'jdoe', created_at: '2026-12-11T08:00:00Z' },
        { id: 'n-3', hosts: 'c017', text: 'c', author: 'jdoe', created_at: '2026-12-11T10:00:00Z' },
        { id: 'n-2', hosts: 'c017', text: 'b', author: 'jdoe', created_at: '2026-12-11T09:00:00Z' },
      ])
    );
    expect(store.notes.map((n) => n.id)).toEqual(['n-3', 'n-2', 'n-1']);
  });

  it('drops a note whose created_at does not parse, whose text is empty or whose node set does not expand', () => {
    const at = '2026-12-11T09:00:00Z';
    const store = fromBbuiHost(
      record([
        {
          id: 'n-1',
          hosts: 'c017',
          text: 'kept',
          author: 'jdoe',
          created_at: '2026-12-11T08:00:00Z',
        },
        { id: 'n-2', hosts: 'c017', text: 'bad time', author: 'jdoe', created_at: 'yesterday' },
        { id: 'n-3', hosts: 'c017', text: '   ', author: 'jdoe', created_at: at },
        { id: 'n-4', hosts: 'c017', text: '', author: 'jdoe', created_at: at },
        { id: 'n-5', hosts: 'c[017-', text: 'bad set', author: 'jdoe', created_at: at },
      ])
    );
    expect(store.notes.map((n) => n.id)).toEqual(['n-1']);
  });

  it('turns the claim and the logbook into the model, newest first, and drops a bad entry', () => {
    const store = fromBbuiHost({
      host: 'c017',
      notes: [],
      claim: { user: 'mlefevre', since: '2026-12-11T09:10:00Z' },
      logbook: [
        {
          id: 'l-1',
          text: 'Swapped the DIMM',
          part: 'DIMM A3',
          serial: null,
          ticket: 'INC-42',
          author: 'jdoe',
          created_at: '2026-12-11T08:00:00Z',
        },
        {
          id: 'l-3',
          text: 'Reseated the cable',
          part: null,
          serial: 'SN1',
          ticket: null,
          author: 'mlefevre',
          created_at: '2026-12-11T10:00:00Z',
        },
        {
          id: 'l-2',
          text: 'bad time',
          part: null,
          serial: null,
          ticket: null,
          author: 'jdoe',
          created_at: 'yesterday',
        },
        {
          id: 'l-4',
          text: '  ',
          part: null,
          serial: null,
          ticket: null,
          author: 'jdoe',
          created_at: '2026-12-11T09:00:00Z',
        },
      ],
    });
    expect(store.claim).toEqual({ by: 'mlefevre', since: Date.UTC(2026, 11, 11, 9, 10) });
    expect(store.logbook).toEqual([
      {
        id: 'l-3',
        text: 'Reseated the cable',
        part: null,
        serial: 'SN1',
        ticket: null,
        by: 'mlefevre',
        at: Date.UTC(2026, 11, 11, 10),
      },
      {
        id: 'l-1',
        text: 'Swapped the DIMM',
        part: 'DIMM A3',
        serial: null,
        ticket: 'INC-42',
        by: 'jdoe',
        at: Date.UTC(2026, 11, 11, 8),
      },
    ]);
  });

  it('has no claim when the wire has none, or when its time does not parse', () => {
    expect(fromBbuiHost(record([])).claim).toBeNull();
    const bad = { ...record([]), claim: { user: 'jdoe', since: 'soon' } };
    expect(fromBbuiHost(bad).claim).toBeNull();
  });
});

// A wire entry: an action on c[001-002] unless a case changes it.
const entry = (change: Partial<BbuiJournalEntry>): BbuiJournalEntry => ({
  id: 'j-1',
  kind: 'action',
  hosts: 'c[001-002]',
  action: 'Drain',
  text: 'fan',
  part: null,
  serial: null,
  ticket: null,
  author: 'jdoe',
  created_at: '2026-12-11T09:00:00Z',
  ...change,
});

describe('fromBbuiJournal', () => {
  it('turns a journal page into the model, times in ms', () => {
    const page = fromBbuiJournal({
      entries: [
        entry({}),
        entry({
          id: 'l-2',
          kind: 'logbook',
          hosts: 'c145',
          action: null,
          text: 'NVMe swapped',
          part: 'NVMe 3.84 TB',
          serial: 'S6EUNX0T187',
          ticket: 'RMA 87120',
          author: 'mlefevre',
          created_at: '2026-12-11T10:00:00Z',
        }),
      ],
      total: 12,
      authors: ['jdoe', 'mlefevre'],
    });
    expect(page).toEqual({
      // Newest first.
      entries: [
        {
          id: 'l-2',
          kind: 'logbook',
          hosts: ['c145'],
          action: null,
          text: 'NVMe swapped',
          part: 'NVMe 3.84 TB',
          serial: 'S6EUNX0T187',
          ticket: 'RMA 87120',
          by: 'mlefevre',
          at: Date.UTC(2026, 11, 11, 10),
        },
        {
          id: 'j-1',
          kind: 'action',
          hosts: ['c001', 'c002'],
          action: 'Drain',
          text: 'fan',
          part: null,
          serial: null,
          ticket: null,
          by: 'jdoe',
          at: Date.UTC(2026, 11, 11, 9),
        },
      ],
      total: 12,
      authors: ['jdoe', 'mlefevre'],
    });
  });

  it('drops an entry whose time does not parse or whose node set does not expand, and keeps an empty set', () => {
    const page = fromBbuiJournal({
      entries: [
        entry({ id: 'j-1', created_at: 'yesterday' }),
        entry({ id: 'j-2', hosts: 'c[001-' }),
        entry({ id: 'j-3', hosts: '', action: 'Silence', text: '' }),
        entry({ id: 'j-4' }),
      ],
      total: 4,
      authors: ['jdoe'],
    });
    expect(page.entries.map((e) => [e.id, e.hosts])).toEqual([
      ['j-3', []],
      ['j-4', ['c001', 'c002']],
    ]);
    // The page's count is the store's: it pages the entries it holds.
    expect(page.total).toBe(4);
  });

  it('keeps an entry of a kind it does not know', () => {
    const page = fromBbuiJournal({
      entries: [entry({ id: 'w-1', kind: 'watch', action: 'added', text: 'flaky IB port' })],
      total: 1,
      authors: ['jdoe'],
    });
    expect(page.entries).toEqual([
      expect.objectContaining({ id: 'w-1', kind: 'watch', action: 'added', text: 'flaky IB port' }),
    ]);
  });
});

describe('fromBbuiBoard', () => {
  it("turns the board's revision into the model", () => {
    expect(fromBbuiBoard({ revision: 42 })).toEqual({ revision: 42 });
  });
});
