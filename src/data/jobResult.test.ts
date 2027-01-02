import { describe, expect, it } from 'vitest';
import { byReason, doneHosts, failedHosts, hasNoResult, reasonOf, tallyOf } from './jobResult';
import type { ActionJob } from './model';

type Results = ActionJob['results'];

const job = (
  hosts: string[],
  results: Results,
  state: ActionJob['state'] = 'failed'
): ActionJob => ({
  id: 'j1',
  pack: 'slurm',
  action: 'resume',
  hosts,
  by: 'jdoe',
  reason: '',
  state,
  message: '',
  started: 0,
  ended: 1000,
  done: Object.keys(results).length,
  results,
});
const refused = (host: string) => ({
  ok: false,
  detail: `scontrol update NodeName=${host} State=RESUME failed: Invalid node state transition`,
});
const OK = { ok: true, detail: 'resumed' };

const failuresOf = (one: ActionJob) =>
  byReason(failedHosts(one).map((host) => ({ host, reason: reasonOf(one, host) })));

describe('byReason', () => {
  it('puts together the nodes whose reasons differ by their name alone, the most first', () => {
    const down = { ok: false, detail: 'Unable to contact slurm controller' };
    const failures = failuresOf(
      job(['c001', 'c002', 'c003', 'c004'], {
        c001: down,
        c002: refused('c002'),
        c003: OK,
        c004: refused('c004'),
      })
    );
    expect(failures).toEqual([
      {
        hosts: ['c002', 'c004'],
        reason: [
          'scontrol update NodeName=',
          ' State=RESUME failed: Invalid node state transition',
        ],
      },
      { hosts: ['c001'], reason: ['Unable to contact slurm controller'] },
    ]);
  });

  it('keeps the reason of a node alone as its pack wrote it', () => {
    expect(failuresOf(job(['c002'], { c002: refused('c002') }))[0]!.reason).toEqual([
      refused('c002').detail,
    ]);
  });

  it('takes the name out as a whole word only', () => {
    const failures = failuresOf(
      job(['c1', 'c2'], {
        c1: { ok: false, detail: 'c1: c10 and c1-bmc are busy' },
        c2: { ok: false, detail: 'c2: c10 and c1-bmc are busy' },
      })
    );
    expect(failures).toEqual([{ hosts: ['c1', 'c2'], reason: ['', ': c10 and c1-bmc are busy'] }]);
  });

  it('reads a name with a dot as it is written', () => {
    const detail = (name: string) => ({ ok: false, detail: `${name} or cx1: no` });
    const failures = failuresOf(
      job(['c.1', 'c.2'], { 'c.1': detail('c.1'), 'c.2': detail('c.2') })
    );
    expect(failures.map((f) => f.reason)).toEqual([['', ' or cx1: no']]);
  });

  it('says so for a node with no reason, and for one with no result beside others', () => {
    const failures = failuresOf(job(['c1', 'c2', 'c3'], { c1: { ok: false, detail: '' }, c2: OK }));
    expect(failures).toEqual([
      { hosts: ['c1'], reason: ['The pack gave no reason.'] },
      { hosts: ['c3'], reason: ['The job ended with no result for this node.'] },
    ]);
  });
});

describe('the tally of a job', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => `c${i + 1}`);
  const results = (hosts: string[], failed: number): Results =>
    Object.fromEntries(hosts.map((h, i) => [h, i < failed ? refused(h) : OK]));

  it.each([
    [147, 44, '44 of 147 nodes failed'],
    [147, 147, 'all 147 nodes failed'],
    [32, 0, '32 nodes done'],
    [1, 1, 'c1 failed'],
    [1, 0, 'c1 done'],
  ])('of %i nodes, %i of them failed: %s', (n, failed, text) => {
    const hosts = many(n);
    const one = job(hosts, results(hosts, failed), failed > 0 ? 'failed' : 'success');
    expect(tallyOf(one)).toBe(text);
    expect(failedHosts(one)).toEqual(hosts.slice(0, failed));
    expect(doneHosts(one)).toEqual(hosts.slice(failed));
    expect(hasNoResult(one)).toBe(false);
  });

  it('never says that the nodes of a job with no result failed', () => {
    expect(hasNoResult(job(many(60), {}))).toBe(true);
    expect(tallyOf(job(many(60), {}))).toBe('no result for the 60 nodes');
    expect(tallyOf(job(['c017'], {}))).toBe('no result for c017');
  });

  it('takes the word of a pack that says success for a node it gives no result of', () => {
    const one = job(['c1', 'c2'], { c1: OK }, 'success');
    expect(tallyOf(one)).toBe('2 nodes done');
    expect(hasNoResult(job(['c1'], {}, 'success'))).toBe(false);
  });
});
