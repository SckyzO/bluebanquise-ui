import { describe, expect, it } from 'vitest';
import type { BbuiHostRecord } from '../wire';
import { fromBbuiHost } from './bbui';

const record = (notes: BbuiHostRecord['notes']): BbuiHostRecord => ({
  host: 'c017',
  notes,
  claim: null,
  logbook: [],
});

describe('fromBbuiHost', () => {
  it('turns a wire note into a model note, times in ms', () => {
    const store = fromBbuiHost(
      record([
        { id: 'n-1', text: 'Swapped the DIMM', author: 'jdoe', created_at: '2026-12-11T09:00:00Z' },
      ])
    );
    expect(store.notes).toEqual([
      { id: 'n-1', text: 'Swapped the DIMM', by: 'jdoe', at: Date.UTC(2026, 11, 11, 9) },
    ]);
  });

  it('sorts newest first', () => {
    const store = fromBbuiHost(
      record([
        { id: 'n-1', text: 'a', author: 'jdoe', created_at: '2026-12-11T08:00:00Z' },
        { id: 'n-3', text: 'c', author: 'jdoe', created_at: '2026-12-11T10:00:00Z' },
        { id: 'n-2', text: 'b', author: 'jdoe', created_at: '2026-12-11T09:00:00Z' },
      ])
    );
    expect(store.notes.map((n) => n.id)).toEqual(['n-3', 'n-2', 'n-1']);
  });

  it('drops a note whose created_at does not parse or whose text is empty', () => {
    const store = fromBbuiHost(
      record([
        { id: 'n-1', text: 'kept', author: 'jdoe', created_at: '2026-12-11T08:00:00Z' },
        { id: 'n-2', text: 'bad time', author: 'jdoe', created_at: 'yesterday' },
        { id: 'n-3', text: '   ', author: 'jdoe', created_at: '2026-12-11T09:00:00Z' },
        { id: 'n-4', text: '', author: 'jdoe', created_at: '2026-12-11T09:00:00Z' },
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
