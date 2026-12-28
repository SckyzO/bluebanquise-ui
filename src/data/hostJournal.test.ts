import { describe, expect, it } from 'vitest';
import { hostFixture, type WholeInput } from './fixtures/hosts';
import type { ClusterEvent, HostNote, LogbookEntry, ReadFailure } from './model';
import {
  JOURNAL_CARD_MAX,
  JOURNAL_DAY_MS,
  JOURNAL_LABELS,
  cardLines,
  eventsSilence,
  lastDay,
  filterLines,
  journalOf,
  type JournalLine,
} from './hostJournal';

const T = 1_700_000_000_000;

function note(id: string, at: number, over: Partial<HostNote> = {}): HostNote {
  return { id, hosts: ['c017'], text: `note ${id}`, removed: null, by: 'jdoe', at, ...over };
}

function entry(id: string, at: number, over: Partial<LogbookEntry> = {}): LogbookEntry {
  return {
    id,
    text: `entry ${id}`,
    removed: null,
    part: null,
    serial: null,
    ticket: null,
    by: 'jdoe',
    at,
    ...over,
  };
}

function event(
  id: string,
  ts: number,
  over: Partial<Pick<ClusterEvent, 'src' | 'kind' | 'text' | 'user'>> = {}
): ClusterEvent {
  return {
    id,
    ts,
    host: 'c017',
    src: 'supervision',
    kind: 'Error',
    text: 'Failed: ssh_check_dmesg_errors',
    user: 'supervision',
    ...over,
  };
}

/** A host's input with literal notes, logbook entries and events. */
function inputWith(
  parts: { notes?: HostNote[]; logbook?: LogbookEntry[]; events?: ClusterEvent[] },
  base: WholeInput = hostFixture('c017')
) {
  return {
    detail: {
      ...base.detail,
      store: { ...base.detail.store, notes: parts.notes ?? [], logbook: parts.logbook ?? [] },
    },
    events: parts.events ?? [],
  };
}

const LIVE_ON_FAIL = (ts = T, id = 'e-live') =>
  event(id, ts, { kind: 'Action', text: 'on_fail exited with code 0' });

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

  it('gives what the store keeps of a line: its id, its whole set, who removed its text', () => {
    const removed = { by: 'alice', at: T + 9, reason: 'It held a password' };
    const lines = journalOf(
      inputWith({
        notes: [
          note('n-1', T + 3, { hosts: ['c017', 'c018'], text: '', removed }),
          note('n-2', T + 2),
        ],
        logbook: [entry('l-3', T + 1)],
        events: [event('e', T)],
      })
    );
    expect(lines.map((l) => l.stored)).toEqual([
      { id: 'n-1', hosts: ['c017', 'c018'], removed },
      { id: 'n-2', hosts: ['c017'], removed: null },
      { id: 'l-3', hosts: ['c017'], removed: null },
      null,
    ]);
    // Still a line, among the notes too.
    expect(filterLines(lines, 'notes').map((l) => l.id)).toEqual(['note:n-1', 'note:n-2']);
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
    expect(line!.text).toBe('Error: Failed: ssh_check_dmesg_errors');
  });

  it('writes the seeded on_fail as the drain it did', () => {
    const lines = journalOf(hostFixture('c017'));
    expect(lines.map((l) => l.text)).toContain('drained c017 in Slurm: ssh_check_dmesg_errors');
  });

  it("writes the live on_fail with Slurm's reason", () => {
    const base = hostFixture('c017');
    const [line] = journalOf(
      inputWith({ events: [LIVE_ON_FAIL(base.detail.host.slurmReasonAt!)] }, base)
    );
    expect(line!.text).toBe('drained c017 in Slurm: ssh_check_dmesg_errors');
  });

  it.each(['supervision: ssh,check_bmc', '[supervision] ssh,check_bmc'])(
    'gives the checks of the reason %j',
    (slurmReason) => {
      const base = hostFixture('c017');
      const host = { ...base.detail.host, slurmReason };
      const [line] = journalOf(
        inputWith(
          { events: [LIVE_ON_FAIL(host.slurmReasonAt!)] },
          { ...base, detail: { ...base.detail, host } }
        )
      );
      expect(line!.text).toBe('drained c017 in Slurm: ssh,check_bmc');
    }
  );

  it("reads the on_fail of the Slurm pack's own command, which says the node is drained", () => {
    const base = hostFixture('c017');
    const text = 'on_fail exited with code 0: c017 drained';
    const at = base.detail.host.slurmReasonAt!;
    const [line] = journalOf(
      inputWith({ events: [{ ...LIVE_ON_FAIL(at), host: 'c017', text }] }, base)
    );
    expect(line!.text).toBe('drained c017 in Slurm: ssh_check_dmesg_errors');
  });

  it('leaves another on_fail as the pack wrote it', () => {
    const text = 'on_fail exited with code 0: ticket opened';
    const [line] = journalOf(inputWith({ events: [{ ...LIVE_ON_FAIL(), host: 'c017', text }] }));
    expect(line!.text).toBe(`Action: ${text}`);
  });

  it('leaves out a reason Slurm no longer holds', () => {
    const base = hostFixture('c017-mockup');
    const [line] = journalOf(
      inputWith({ events: [LIVE_ON_FAIL(base.detail.host.slurmReasonAt!)] }, base)
    );
    expect(line!.text).toBe('drained c017 in Slurm');
  });

  it('never gives an older on_fail line the reason written after it', () => {
    const base = hostFixture('c017');
    const at = base.detail.host.slurmReasonAt!;
    const lines = journalOf(
      inputWith({ events: [LIVE_ON_FAIL(at - 1000, 'old'), LIVE_ON_FAIL(at, 'new')] }, base)
    );
    expect(lines.map((l) => [l.id, l.text])).toEqual([
      ['event:new', 'drained c017 in Slurm: ssh_check_dmesg_errors'],
      ['event:old', 'drained c017 in Slurm'],
    ]);
  });

  it('gives the reason of a drain whose time is lost to the last on_fail line only', () => {
    const base = hostFixture('c017');
    const host = { ...base.detail.host, notResponding: true, slurmReasonAt: null };
    const lines = journalOf(
      inputWith(
        { events: [LIVE_ON_FAIL(T, 'old'), LIVE_ON_FAIL(T + 1000, 'new')] },
        { ...base, detail: { ...base.detail, host } }
      )
    );
    expect(lines.map((l) => [l.id, l.text])).toEqual([
      ['event:new', 'drained c017 in Slurm: ssh_check_dmesg_errors'],
      ['event:old', 'drained c017 in Slurm'],
    ]);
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
    const lines = journalOf(inputWith({ notes: [note('n', T + 1)], events: [LIVE_ON_FAIL(T)] }));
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
  const stored = { id: `${at}`, hosts: ['c017'], removed: null };
  return {
    id: `note:${at}`,
    source: 'note',
    text: 't',
    by: 'jdoe',
    at,
    set: null,
    stored,
    ...over,
  };
}

describe('journalOf, without a store', () => {
  it('has the events alone', () => {
    const { detail } = hostFixture('c017');
    const lines = journalOf({ detail: { ...detail, store: null }, events: [event('e', T)] });
    expect(lines.map((l) => l.id)).toEqual(['event:e']);
  });
});

describe('eventsSilence', () => {
  /** The events of c017 answered once, and are a 404 now. */
  const gone = (listed: boolean) => {
    const input = hostFixture('c017');
    const failure: ReadFailure = {
      kind: 'absent',
      message: 'no',
      since: T,
      count: 2,
      refusedLogin: false,
    };
    const reads = { ...input.detail.reads, events: { asOf: T, failure } };
    const host = listed ? input.detail.host : { ...input.detail.host, packs: {} };
    return eventsSilence({ ...input, detail: { ...input.detail, host, reads } });
  };

  it('does not read an answer that is gone as no event', () => {
    expect(gone(false)).toBe('Supervision does not watch this host');
    expect(gone(true)).toBe('No data yet from Supervision');
  });
});

describe('cardLines', () => {
  it('keeps 24 h and at most 8', () => {
    const now = T;
    const ten = Array.from({ length: 10 }, (_, i) => line(now - i * 60_000));
    expect(cardLines(ten, now)).toHaveLength(JOURNAL_CARD_MAX);
    const edge = [line(now - JOURNAL_DAY_MS), line(now - JOURNAL_DAY_MS - 1)];
    expect(cardLines(edge, now).map((l) => l.at)).toEqual([now - JOURNAL_DAY_MS]);
  });
});

describe('lastDay', () => {
  it('keeps the line at exactly 24 h, drops the one before, and has no cap of 8', () => {
    const many = Array.from({ length: 12 }, (_, i) => line(T - i * 60_000));
    expect(lastDay(many, T)).toHaveLength(12);
    const edge = [line(T - JOURNAL_DAY_MS), line(T - JOURNAL_DAY_MS - 1)];
    expect(lastDay(edge, T).map((l) => l.at)).toEqual([T - JOURNAL_DAY_MS]);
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
