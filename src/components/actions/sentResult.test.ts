import { describe, expect, it } from 'vitest';
import type { ActionJob } from '../../data/model';
import { jobOf, names, SENT_AT } from './fixtures/dialog';
import { callsOf, countOf, hasNoTime, nextText, resultOf, type Sent } from './sentResult';
import { NOT_SENT_ROLE, type BatchState } from './useBatches';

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
  const words = { call: 'batch', noTime, isMine: false, timeZone: 'UTC' } as const;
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

  it('gives no count while the only batch that ended gave no result, or was refused', () => {
    const lost = jobOf('j-1', names(2), {}, { state: 'failed', ended: SENT_AT });
    expect(read(batched(4, 2), 11_000, [lost]).count).toBe('running, 4 of 8 nodes sent');
    const refused = batched(4, 2);
    Object.assign(refused.batches![0]!, { job: null, refused: 'Busy' });
    expect(read({ ...refused, jobs: ['j-2'] }, 11_000).count).toBe('running, 4 of 8 nodes sent');
  });

  it('names the batches that run, and not the one between them that has ended', () => {
    const { running } = read(batched(4, 4), 31_000, [ended('j-2', names(2, 3))]);
    expect(running.map((g) => g.why)).toEqual(['Running: batches 1, 3 and 4']);
  });

  it('says that the last batch was refused, and not that it has ended', () => {
    const sent = batched(3, 1);
    Object.assign(sent.batches![0]!, { job: null, refused: 'Busy' });
    expect(read({ ...sent, jobs: [] }, 1000).next).toBe(
      'Batch 1 of 3 was refused. The next one goes at 11:21:10.'
    );
  });
});

describe('the steps of a take-out', () => {
  const takeOut = (hosts: string[], maintenance: Sent['maintenance']): Sent => ({
    ...batched(1, 1, { batches: null, maintenance }),
    hosts,
  });

  it('speaks of one node as one', () => {
    const one = names(1);
    expect(read(takeOut(one, { job: null, refused: null }), 1000).next).toBe(
      'Step 1 of 2: Slurm drains the node. Its maintenance starts when this ends.'
    );
    const kept = read(takeOut(one, { job: null, refused: NOT_SENT_ROLE }), 1000, [
      ended('j-1', one),
    ]);
    expect(kept.count).toBe('c001 drained only');
    expect(kept.notSent.map((g) => g.why)).toEqual([
      'Drained, but its maintenance was not sent: your role changed.',
    ]);
  });

  it('ends on a drain that took no node', () => {
    const hosts = names(2);
    const refused = Object.fromEntries(hosts.map((h) => [h, { ok: false, detail: 'refused' }]));
    const job = jobOf('j-1', hosts, refused, { state: 'failed', ended: SENT_AT });
    const result = read(takeOut(hosts, { job: null, refused: null }), 1000, [job]);
    expect(result.count).toBe('2 of 2 failed');
    expect(result.next).toBeNull();
  });
});

describe('the batches that another page sends', () => {
  const two = [ended('j-1', names(2)), jobOf('j-2', names(2, 3), {}, { state: 'running' })];
  const from = (isSending: boolean, seen = two) =>
    read(
      {
        ...batched(1, 1, { batches: null, elsewhere: { total: 8, isSending } }),
        ...{ hosts: names(4), jobs: ['j-1', 'j-2'], by: 'mlefevre' },
      },
      11_000,
      seen
    );

  it('are counted as they were sent, and promise nothing of the rest', () => {
    const { count, next, done, running } = from(true);
    expect(count).toBe('running, 4 nodes sent so far');
    expect(next).toBe('mlefevre sends it in batches. The next ones show here once sent.');
    expect(done).toEqual(names(2));
    expect(running).toEqual([{ why: 'Running', hosts: names(2, 3) }]);
  });

  it('say so once no more come, with the nodes never sent out of what is done', () => {
    const { count, next } = from(false, [two[0]!, ended('j-2', names(2, 3))]);
    expect(count).toBe('stopped, 4 of 8 done');
    expect(next).toBeNull();
  });
});
