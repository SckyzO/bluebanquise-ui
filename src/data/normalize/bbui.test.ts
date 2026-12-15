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
});
