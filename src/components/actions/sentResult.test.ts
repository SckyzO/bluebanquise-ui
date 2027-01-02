import { describe, expect, it } from 'vitest';
import type { ActionJob } from '../../data/model';
import { jobOf, names, SENT_AT } from './fixtures/dialog';
import { callsOf, countOf, hasNoTime, nextText, resultOf, type Sent } from './sentResult';
import type { BatchState } from './useBatches';

/** `count` batches of 2 nodes, 10 s apart, the first `gone` of them sent as jobs j-1, j-2… */
function batched(count: number, gone: number, over: Partial<Sent> = {}): Sent {
  const batches: BatchState[] = Array.from({ length: count }, (_, i) => ({
    hosts: names(2, 2 * i + 1),
    due: SENT_AT + i * 10_000,
    sentAt: i < gone ? SENT_AT + i * 10_000 : null,
    job: i < gone ? `j-${i + 1}` : null,
    refused: null,
  }));
  return {
    id: 'j-1',
    hosts: names(2 * count),
    reason: '',
    by: 'jdoe',
    sentAt: SENT_AT,
    jobs: batches.flatMap(({ job }) => job ?? []),
    batches,
    asking: false,
    maintenance: null,
    answered: null,
    ...over,
  };
}

/** The result `after` ms from the start, with these jobs seen. */
function read(sent: Sent, after: number, seen: ActionJob[] = []) {
  const jobs = new Map(seen.map((job) => [job.id, job]));
  const noTime = hasNoTime(sent, SENT_AT + after);
  const words = { call: 'batch', noTime, timeZone: 'UTC' } as const;
  const result = resultOf(sent, jobs, words);
  return { ...result, count: countOf(result, sent), next: nextText(sent, result, jobs, words) };
}

const ended = (id: string, hosts: string[]) =>
  jobOf(id, hosts, Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: 'reset' }])));

describe('the batches of a result', () => {
  it('past three left, says the first and the last alone', () => {
    const { waiting, next } = read(batched(40, 1), 1000);
    expect(waiting.map((g) => g.why)).toEqual([
      'Not sent yet: batches 2 to 40, from 11:21:10 to 11:27:30',
    ]);
    expect(next).toBe('Batch 1 of 40 is running. The next one goes at 11:21:10.');
  });

  it('gives no time that is past: a batch late behind a slow job goes when that job ends', () => {
    const { waiting, next } = read(batched(3, 1), 15_000);
    expect(waiting.map((g) => g.why)).toEqual(['Not sent yet: batches 2 and 3']);
    expect(next).toBe('Batch 1 of 3 is running. The next one goes when this one ends.');
  });

  it('two that run at once are said together', () => {
    const { running, next } = read(batched(4, 2), 11_000);
    expect(running.map((g) => g.why)).toEqual(['Running: batches 1 and 2']);
    expect(next).toBe('Batches 1 and 2 of 4 are running. The next one goes at 11:21:20.');
  });

  it('once the last one is sent, nothing comes next', () => {
    const { next, count } = read(batched(2, 2), 11_000, [ended('j-1', names(2))]);
    expect(next).toBeNull();
    expect(count).toBe('2 of 4 done');
  });

  it('two that went in one request and got no result are one group, and no failure', () => {
    const sent = batched(3, 3);
    sent.batches![1]!.job = 'j-3';
    const lost = jobOf('j-3', names(4, 3), {}, { state: 'failed', ended: SENT_AT });
    const result = read({ ...sent, jobs: ['j-1', 'j-3'] }, 30_000, [ended('j-1', names(2)), lost]);
    expect(result.lost).toEqual([{ job: lost, hosts: names(4, 3) }]);
    expect(result.failures).toEqual([]);
    expect(result.count).toBe('no result for 4 of 6');
  });

  it('counts the batches that were sent once some are left behind', () => {
    expect(callsOf(batched(4, 2), 'batch')).toBe('4 batches of 2');
    expect(callsOf(batched(4, 2, { asking: true }), 'batch')).toBe('2 of 4 batches sent');
    expect(callsOf(batched(4, 2), 'part')).toBe('4 parts of 2');
    expect(callsOf({ ...batched(4, 2), batches: null }, 'batch')).toBeNull();
  });
});
