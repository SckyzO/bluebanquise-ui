import { describe, expect, it } from 'vitest';
import { hostFixture } from '../pages/host/fixtures/hosts';
import type { ClusterEvent, HostNote, LogbookEntry } from './model';
import {
  JOURNAL_CARD_MAX,
  JOURNAL_DAY_MS,
  JOURNAL_LABELS,
  cardLines,
  filterLines,
  journalOf,
  type JournalLine,
} from './hostJournal';

const T = 1_700_000_000_000;

function note(id: string, at: number, over: Partial<HostNote> = {}): HostNote {
  return { id, hosts: ['c017'], text: `note ${id}`, by: 'jdoe', at, ...over };
}

function entry(id: string, at: number, over: Partial<LogbookEntry> = {}): LogbookEntry {
  return { id, text: `entry ${id}`, part: null, serial: null, ticket: null, by: 'jdoe', at, ...over };
}

function event(id: string, ts: number, over: Partial<ClusterEvent> = {}): ClusterEvent {
  return {
    id,
    ts,
    host: 'c017',
    hosts: ['c017'],
    src: 'supervision',
    kind: 'Error',
    text: 'Failed: dmesg',
    user: 'supervision',
    ...over,
  } as ClusterEvent;
}

/** A host's input with literal notes, logbook entries and events. */
function inputWith(
  parts: { notes?: HostNote[]; logbook?: LogbookEntry[]; events?: ClusterEvent[] },
  fixture: 'c017' | 'c017-mockup' = 'c017'
) {
  const base = hostFixture(fixture);
  return {
    detail: {
      ...base.detail,
      store: { ...base.detail.store, notes: parts.notes ?? [], logbook: parts.logbook ?? [] },
    },
    events: parts.events ?? [],
  };
}

const LIVE_ON_FAIL = (ts = T) =>
  event('e-live', ts, { kind: 'Action', text: 'on_fail exited with code 0' });

describe('journalOf', () => {
  it('merges notes, logbook entries and events, newest first', () => {
    const lines = journalOf(
      inputWith({
        notes: [note('n', T + 2)],
        logbook: [entry('l', T + 1)],
        events: [event('e', T)],
      })
    );
    expect(lines.map((l) => l.id)).toEqual(['note:n', 'logbook:l', 'event:e']);
    const tied = journalOf(
      inputWith({ notes: [note('n', T)], logbook: [entry('l', T)], events: [event('e', T)] })
    );
    expect(tied.map((l) => l.id)).toEqual(['note:n', 'logbook:l', 'event:e']);
  });

  it("names each line's source", () => {
    expect(JOURNAL_LABELS.alertmanager).toBe('ALERTS');
    expect(JOURNAL_LABELS.note).toBe('NOTE');
    const lines = journalOf(
      inputWith({
        notes: [note('n', T + 2)],
        logbook: [entry('l', T + 1)],
        events: [event('e', T, { src: 'alertmanager', user: 'alertmanager' })],
      })
    );
    expect(lines.map((l) => l.source)).toEqual(['note', 'logbook', 'alertmanager']);
  });

  it('writes an event as its kind and its text', () => {
    const [line] = journalOf(inputWith({ events: [event('e', T)] }));
    expect(line!.text).toBe('Error: Failed: dmesg');
  });

  it('writes the seeded on_fail as the drain it did', () => {
    const lines = journalOf(hostFixture('c017'));
    expect(lines.map((l) => l.text)).toContain('drained c017 in Slurm: [supervision] dmesg');
  });

  it("writes the live on_fail with Slurm's reason", () => {
    const [line] = journalOf(inputWith({ events: [LIVE_ON_FAIL()] }));
    expect(line!.text).toBe('drained c017 in Slurm: [supervision] dmesg');
  });

  it('leaves out a reason Slurm no longer holds', () => {
    const [line] = journalOf(inputWith({ events: [LIVE_ON_FAIL()] }, 'c017-mockup'));
    expect(line!.text).toBe('drained c017 in Slurm');
  });

  it("keeps a failed on_fail in the pack's words", () => {
    const [line] = journalOf(
      inputWith({
        events: [event('e', T, { kind: 'Action', text: 'on_fail exited with code 1' })],
      })
    );
    expect(line!.text).toBe('Action: on_fail exited with code 1');
  });

  it("keeps the author, not an automatic event's pack", () => {
    const lines = journalOf(
      inputWith({ notes: [note('n', T + 1)], events: [LIVE_ON_FAIL(T)] })
    );
    expect(lines.map((l) => l.by)).toEqual(['jdoe', null]);
  });

  it("keeps a logbook entry's fields", () => {
    const [line] = journalOf(
      inputWith({ logbook: [entry('l', T, { part: 'PSU', ticket: 'RMA-1' })] })
    );
    expect(line!.entry).toEqual({ part: 'PSU', serial: null, ticket: 'RMA-1' });
  });

  it('folds the set of a note on several nodes', () => {
    const lines = journalOf(
      inputWith({
        notes: [note('a', T + 1, { hosts: ['c017', 'c018'] }), note('b', T)],
      })
    );
    expect(lines.map((l) => l.set)).toEqual(['c[017-018]', null]);
  });
});

function line(at: number, over: Partial<JournalLine> = {}): JournalLine {
  return { id: `note:${at}`, source: 'note', text: 't', by: 'jdoe', at, set: null, ...over };
}

describe('cardLines', () => {
  it('keeps 24 h and at most 8', () => {
    const now = T;
    const ten = Array.from({ length: 10 }, (_, i) => line(now - i * 60_000));
    expect(cardLines(ten, now)).toHaveLength(JOURNAL_CARD_MAX);
    const edge = [line(now - JOURNAL_DAY_MS), line(now - JOURNAL_DAY_MS - 1)];
    expect(cardLines(edge, now).map((l) => l.at)).toEqual([now - JOURNAL_DAY_MS]);
  });
});

describe('filterLines', () => {
  const all = [
    line(3, { source: 'note' }),
    line(2, { source: 'logbook' }),
    line(1, { source: 'supervision' }),
    line(0, { source: 'slurm' }),
  ];
  it.each([
    ['all', [3, 2, 1, 0]],
    ['notes', [3]],
    ['logbook', [2]],
    ['events', [1, 0]],
  ] as const)('%s', (filter, ats) => {
    expect(filterLines(all, filter).map((l) => l.at)).toEqual(ats);
  });
});
