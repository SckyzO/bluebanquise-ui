import { expect, it } from 'vitest';
import { END, markOf } from './audit.ts';
import type { Exception } from './exceptions.ts';
import { report, type Expected } from './report.ts';
import type { Run, Seen, Side } from './seen.ts';

const answer = (name: string, body: unknown = {}, status = 200): Seen => ({
  case: name,
  part: 'answer',
  host: 'c001',
  status,
  headers: {},
  body,
});
const run = (side: Side, seen: Seen[], failure: string | null = null): Run => ({
  pack: 'supervision',
  side,
  seen,
  failure,
});
/** The report on what both sides gave, 200 expected of each case the real side has. */
const on = (real: Seen[], lab: Seen[], more: Partial<Parameters<typeof report>[0]> = {}) =>
  report({
    source: 'bluebanquise dfaa2f15',
    real: run('real', real),
    lab: run('lab', lab),
    realLog: '',
    labLog: '',
    expected: new Map(real.map((seen): [string, Expected] => [seen.case, { status: 200 }])),
    exceptions: [],
    ...more,
  });
const exception: Exception = {
  cases: ['a/b'],
  part: 'answer',
  path: 'body.args',
  real: 'null',
  lab: 'empty string',
  reason: 'BBUI takes both',
};

it('passes on two equal runs, and says what ran', () => {
  const { ok, text } = on([answer('a/b')], [answer('a/b')]);
  expect(ok).toBe(true);
  expect(text.split('\n')[0]).toBe('lab-packs: supervision, bluebanquise dfaa2f15');
});

it('fails on a difference with no exception, and shows both sides', () => {
  const { ok, text } = on([answer('a/b', { args: null })], [answer('a/b', { args: '' })]);
  expect(ok).toBe(false);
  expect(text).toContain('a/b');
  expect(text).toContain('body.args');
  expect(text).toMatch(/real: null/);
  expect(text).toMatch(/lab: +empty string/);
});

it('shows a difference that several cases share once, with their names', () => {
  const { text } = on(
    [answer('a/b', { args: null }), answer('a/c', { args: null })],
    [answer('a/b', { args: '' }), answer('a/c', { args: '' })]
  );
  expect(text.match(/body\.args/g)).toHaveLength(1);
  expect(text).toContain('a/b, a/c');
});

it('passes once the difference has its exception, and counts it', () => {
  const { ok, text } = on([answer('a/b', { args: null })], [answer('a/b', { args: '' })], {
    exceptions: [exception],
  });
  expect(ok).toBe(true);
  expect(text).toContain('1 difference covered by 1 exception');
});

it('fails on an exception that matches nothing', () => {
  const { ok, text } = on([answer('a/b')], [answer('a/b')], { exceptions: [exception] });
  expect(ok).toBe(false);
  expect(text).toContain('matches nothing any more, remove it:');
  expect(text).toContain('BBUI takes both');
});

it('fails when the real pack does not give the expected status, even if the lab does the same', () => {
  const { ok, text } = on([answer('a/b', {}, 500)], [answer('a/b', {}, 500)]);
  expect(ok).toBe(false);
  expect(text).toContain('the case does not do what it says: status 500, 200 expected');
});

it('fails when a side stopped early, and names the cases only one side has', () => {
  const { ok, text } = on([answer('a/b')], [answer('a/b'), answer('a/c'), answer('a/d')], {
    real: run('real', [answer('a/b')], 'a/c: connection refused'),
  });
  expect(ok).toBe(false);
  expect(text).toContain('a/c: connection refused');
  expect(text).toContain('only the lab answered: a/c, a/d');
});

it('fails on a case that neither side ran', () => {
  const { ok, text } = on([answer('a/b')], [answer('a/b')], {
    expected: new Map<string, Expected>([
      ['a/b', { status: 200 }],
      ['a/z', { status: 200 }],
    ]),
  });
  expect(ok).toBe(false);
  expect(text).toContain('never ran: a/z');
});

const gpu = (stdout: string, stderr: string) =>
  answer('a/b', { probes: { probes: { ssh_check_gpu_nvidia: { stdout, stderr } } } });
const names = new Map<string, Expected>([
  ['a/b', { status: 200, names: { ssh_check_gpu_nvidia: /Xid/ } }],
]);
/** The kinds of stdout and stderr differ too: an output that names its cause is looked at on its own. */
const output = {
  cases: ['a/b'],
  part: 'answer',
  path: 'body.probes.probes.ssh_check_gpu_nvidia.output',
  real: 'names /Xid/',
  lab: 'does not name /Xid/',
  reason: 'the lab names the heat',
} as const;

it('fails when the lab does not name the cause the real probe names', () => {
  const { ok, text } = on([gpu('Xid 79', 'x')], [gpu('x', 'GPU 2 at 92 °C')], { expected: names });
  expect(ok).toBe(false);
  expect(text).toContain('body.probes.probes.ssh_check_gpu_nvidia.output');
  expect(text).toMatch(/real: names \/Xid\//);
  expect(text).toMatch(/lab: +does not name \/Xid\//);
  const covered = on([gpu('Xid 79', 'x')], [gpu('x', 'GPU 2 at 92 °C')], {
    expected: names,
    exceptions: [{ ...output, cases: ['a/b'] }],
  });
  expect(covered.ok, covered.text).toBe(true);
});

it('fails when the real probe does not name the cause of its own fault', () => {
  const { ok, text } = on([gpu('x', 'x')], [gpu('x', 'x')], { expected: names });
  expect(ok).toBe(false);
  expect(text).toContain(
    'the case does not do what it says: ssh_check_gpu_nvidia does not name /Xid/'
  );
});

it('compares the AUDIT lines of each case', () => {
  const log = (job: string) =>
    [
      `AUDIT user="jdoe" job="${markOf('a/b')}" message="m"`,
      `AUDIT user="jdoe" job="${job}" message="m"`,
      `AUDIT user="jdoe" job="${END}" message="m"`,
    ].join('\n');
  const { ok, text } = on([answer('a/b')], [answer('a/b')], { realLog: log('j'), labLog: log('') });
  expect(ok).toBe(false);
  expect(text).toContain('audit body.0.job');
});
