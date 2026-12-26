import { expect, it } from 'vitest';
import type { Seen } from '../seen.ts';
import { expectedCases } from './situation.ts';
import { SITUATIONS } from './slurm.ts';

const situation = (name: string) => SITUATIONS.find((s) => s.name === name)!;
const casesOf = ({ first = [], cases = [] }: (typeof SITUATIONS)[number]) => [...first, ...cases];
const stepOf = (name: string, caseName: string) =>
  casesOf(situation(name)).find((c) => c.name === caseName)!.step;
const answer = (name: string, body: unknown): Seen => ({
  case: name,
  part: 'answer',
  host: 'c001',
  body,
});

it('gives each case one name, which travels in a header', () => {
  const names = SITUATIONS.flatMap((s) => casesOf(s).map((c) => `${s.name}/${c.name}`));
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
});

it('has the situations in the order that the real nodes need', () => {
  expect(SITUATIONS.map((s) => s.name)).toEqual([
    'never',
    'healthy',
    'protocol',
    'order',
    'drain',
    'resumed',
    'draining',
    'down',
    'lost',
    'on-fail',
    'busy',
    'ctld',
  ]);
});

it('expects every case: a job after an accepted write, and its AUDIT line or none after each write', () => {
  const expected = expectedCases(SITUATIONS);
  for (const s of SITUATIONS) {
    expect(casesOf(s).length, s.name).toBeGreaterThan(0);
    for (const c of casesOf(s)) {
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.step.method);
      // Before the worker's first read, neither list has a node.
      const listed = ['summary', 'hosts', 'settled'].includes(c.name) && s.name !== 'never';
      expect(expected.get(`${s.name}/${c.name}`), `${s.name}/${c.name}`).toEqual({
        status: c.step.status,
        parts: ['answer', ...(c.step.status === 202 ? ['job'] : []), ...(write ? ['audit'] : [])],
        ...(listed && { listed: true }),
      });
    }
  }
  expect(expected.get('never/host')?.status).toBe(404);
  expect(expected.get('healthy/host')?.status).toBe(200);
  expect(expected.get('busy/resume-two')?.status).toBe(409);
});

it('asks for the job that this side has given', () => {
  const jobs = answer('busy/jobs', { jobs: [{ job: 'j1' }] });
  expect(stepOf('busy', 'job').path('c001', [jobs])).toBe('/api/jobs/j1');
  const drain = answer('drain/drain', { job: 'j2' });
  expect(stepOf('drain', 'job-viewer').path('c002', [drain])).toBe('/api/jobs/j2');
});

it("keeps only the case's host of the lists, and its newest job", () => {
  const kept = (name: string, body: unknown) => stepOf('healthy', name).keep!(body, 'c001');
  expect(kept('summary', { refresh: 3, hosts: { c001: 1, c002: 2 } })).toEqual({
    refresh: 3,
    hosts: { c001: 1 },
  });
  expect(kept('hosts', { refresh: 3, hosts: [{ host: 'c001' }, { host: 'c002' }] })).toEqual({
    refresh: 3,
    hosts: [{ host: 'c001' }],
  });
  // None on the real side before the worker's first read.
  expect(kept('summary', { hosts: {} })).toEqual({ hosts: {} });
  expect(kept('hosts', { hosts: [] })).toEqual({ hosts: [] });
  expect(stepOf('drain', 'jobs').keep!({ jobs: [{ job: 'j2' }, { job: 'j1' }] }, 'c002')).toEqual({
    jobs: [{ job: 'j2' }],
  });
});

it('sends the longest reason that Slurm takes, then one more character', () => {
  const reasonOf = (name: string, caseName: string) =>
    (stepOf(name, caseName).jsonOf!('c002') as { reason: string }).reason;
  // The pack stores `[<user>] <reason>`, of 200 characters at most.
  expect(`[jdoe] ${reasonOf('drain', 'again')}`).toHaveLength(200);
  expect(`[jdoe] ${reasonOf('protocol', 'reason-long')}`).toHaveLength(201);
});
