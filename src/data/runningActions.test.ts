import { describe, expect, it } from 'vitest';
import { jobOf, names } from '../components/actions/fixtures/dialog';
import type { ActionJob, JournalEntry } from './model';
import { BATCH_SILENCE_MS, runningActions as grouped } from './runningActions';

/** With no job that left the lists. */
const runningActions = (jobs: ActionJob[], entries: JournalEntry[], now: number) =>
  grouped(jobs, [], entries, now);

const AT = Date.UTC(2026, 11, 11, 9);
const RESET = { pack: 'operation', action: 'power reset', by: 'mlefevre' } as const;
/** Batch `n` of 2 nodes, 10 s after the one before; it ran 5 s once `over`. */
const batch = (n: number, over = true): ActionJob => {
  const started = AT + (n - 1) * 10_000;
  return jobOf(
    `j-${n}`,
    names(2, 2 * n - 1),
    {},
    {
      ...RESET,
      started,
      ...(over ? { state: 'success', ended: started + 5_000 } : { state: 'running', ended: null }),
    }
  );
};
const entry = (over: Partial<JournalEntry> = {}): JournalEntry =>
  ({
    ...{ id: 'e1', kind: 'action', hosts: names(8), action: 'Power reset', text: 'new BIOS' },
    ...{ removed: null, part: null, serial: null, ticket: null, batches: 4 },
    ...({ by: 'mlefevre', at: AT } as Partial<JournalEntry>),
    ...over,
  }) as JournalEntry;
const stopped = entry({
  id: 'e2',
  action: 'Power reset not sent',
  batches: null,
  text: 'stopped',
  hosts: names(4, 5),
  at: AT + 12_000,
});

describe('the actions that run', () => {
  it('a job that runs is one, with who, where and since when; one that ended is none', () => {
    const drain = jobOf('d', names(3), {}, { by: 'akim', started: AT, reason: 'fan swap' });
    expect(runningActions([drain, batch(1)], [], AT + 20_000)).toEqual([
      {
        ...{ id: 'd', pack: 'slurm', name: 'Drain', by: 'akim', reason: 'fan swap', since: AT },
        ...{ jobs: [drain], hosts: names(3), total: null, isOver: false },
      },
    ]);
  });

  it('the batches of one send are one action, with the reason that the journal has', () => {
    const jobs = [batch(2, false), batch(1)];
    expect(runningActions(jobs, [entry()], AT + 12_000)).toEqual([
      {
        ...{ id: 'e1', pack: 'operation', name: 'Power reset', by: 'mlefevre', since: AT },
        ...{ reason: 'new BIOS', jobs: [batch(1), batch(2, false)], hosts: names(4), total: 8 },
        isOver: false,
      },
    ]);
  });

  it('stays between two batches, and until a while after a page that sends no more', () => {
    const at = (ms: number) => runningActions([batch(1)], [entry()], ms)[0]!.isOver;
    expect(at(AT + 9_000)).toBe(false);
    expect(at(AT + 5_000 + BATCH_SILENCE_MS - 1)).toBe(false);
    expect(at(AT + 5_000 + BATCH_SILENCE_MS)).toBe(true);
  });

  it('ends with the last batch, or with the last one sent once the rest is stopped', () => {
    const isOver = (jobs: ActionJob[], entries: JournalEntry[], now: number) =>
      runningActions(jobs, entries, now).map((action) => action.isOver);
    const four = [1, 2, 3, 4].map((n) => batch(n));
    expect(isOver(four, [entry()], AT + 36_000)).toEqual([true]);
    expect(isOver([batch(1), batch(2)], [stopped, entry()], AT + 16_000)).toEqual([true]);
    expect(isOver([batch(1), batch(2, false)], [stopped, entry()], AT + 13_000)).toEqual([false]);
  });

  it('keeps apart another user, other nodes, and a send from before', () => {
    const now = AT + 2_000;
    const other = { ...batch(1, false), id: 'o', by: 'akim' };
    const far = { ...batch(1, false), id: 'f', hosts: names(2, 40) };
    const found = runningActions([batch(1, false), other, far], [entry()], now);
    expect(found.map(({ id, total }) => [id, total])).toEqual([
      ['o', null],
      ['f', null],
      ['e1', 8],
    ]);
    const old = entry({ id: 'e0', at: AT - 3_600_000, text: 'old' });
    expect(runningActions([batch(1, false)], [entry(), old], now)[0]!.reason).toBe('new BIOS');
  });

  it('a drain that a take-out sent has its reason', () => {
    const drain = jobOf('d', names(2), {}, { by: 'mlefevre', started: AT, reason: '' });
    const out = entry({
      action: 'Take out of production',
      hosts: names(2),
      batches: null,
      text: 'disk',
    });
    expect(runningActions([drain], [out], AT + 1_000)[0]).toMatchObject({
      name: 'Drain',
      reason: 'disk',
    });
  });

  it('a retry on nodes of a send in batches is an action of its own', () => {
    const four = [1, 2, 3, 4].map((n) => batch(n));
    const again = { ...batch(1, false), id: 'r', hosts: names(1), started: AT + 600_000 };
    const now = AT + 601_000;
    const retry = entry({
      id: 'e9',
      hosts: names(1),
      batches: null,
      text: 'again',
      at: again.started,
    });
    const read = (entries: JournalEntry[]) =>
      runningActions([again, ...four], entries, now)
        .filter((action) => !action.isOver)
        .map(({ id, jobs, reason }) => [id, jobs.length, reason]);
    expect(read([retry, entry()])).toEqual([['r', 1, 'again']]);
    // Sent out of BBUI: nothing says why.
    expect(read([entry()])).toEqual([['r', 1, '']]);
    expect(read([entry({ batches: null })])).toEqual([['r', 1, '']]);
  });

  it('the rest of a stopped send is an action of its own once sent, written after its job or before', () => {
    const rest = { ...batch(2, false), id: 'r', hosts: names(6, 3), started: AT + 20_000 };
    for (const late of [-300, 0, 300]) {
      const entries = [
        entry({ id: 'e3', hosts: names(6, 3), batches: null, text: 'go', at: rest.started + late }),
        { ...stopped, hosts: names(6, 3) },
        entry(),
      ];
      expect(
        runningActions([rest, batch(1)], entries, AT + 21_000)
          .filter((action) => !action.isOver)
          .map(({ id, reason }) => [id, reason])
      ).toEqual([['r', 'go']]);
    }
  });

  it('keeps its id and its count when the pack lists its first batches no more', () => {
    const [found] = grouped([batch(3, false)], [batch(1), batch(2)], [entry()], AT + 22_000);
    expect(found).toMatchObject({ id: 'e1', hosts: names(6), isOver: false });
  });

  it('is over as its last batch ends when the pack refused several', () => {
    const refused = [2, 3].map((n) =>
      entry({ ...stopped, id: `n${n}`, hosts: names(2, 2 * n - 1), at: AT + n * 10_000 })
    );
    const [found] = runningActions([batch(4), batch(1)], [...refused, entry()], AT + 36_000);
    expect(found!.isOver).toBe(true);
  });
});
