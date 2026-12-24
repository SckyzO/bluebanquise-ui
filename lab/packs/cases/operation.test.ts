import { expect, it } from 'vitest';
import type { Run } from '../seen.ts';
import { expectedCases } from './situation.ts';
import { placeInConsole, SITUATIONS, withoutConsoles } from './operation.ts';

const casesOf = ({ first = [], cases = [] }: (typeof SITUATIONS)[number]) => [...first, ...cases];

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
    'power',
    'off',
    'busy',
    'console',
    'bmc',
  ]);
});

it('expects every case: a job after an accepted write, and its AUDIT line or none after each write', () => {
  const expected = expectedCases(SITUATIONS);
  for (const s of SITUATIONS) {
    expect(casesOf(s).length, s.name).toBeGreaterThan(0);
    for (const c of casesOf(s)) {
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.step.method);
      expect(expected.get(`${s.name}/${c.name}`), `${s.name}/${c.name}`).toEqual({
        status: c.step.status,
        parts: ['answer', ...(c.step.status === 202 ? ['job'] : []), ...(write ? ['audit'] : [])],
        ...(c.name === 'summary' && { listed: true }),
      });
    }
  }
  expect(expected.get('never/console')?.status).toBe(404);
  expect(expected.get('console/negative')?.status).toBe(500);
});

it('asks a console that has grown with what the last answer gave, not the first', () => {
  const answer = (name: string, offset: number) => ({
    case: name,
    part: 'answer' as const,
    host: 'g001',
    body: { offset, inode: 5, reset: false, text: '' },
  });
  const { step } = SITUATIONS.find((s) => s.name === 'console')!.cases!.find(
    (c) => c.name === 'caught-up'
  )!;
  expect(step.path('g001', [answer('console/first', 7), answer('console/grown', 9)])).toBe(
    '/api/hosts/g001/console?offset=9&inode=5'
  );
});

it('says where the text of a console starts', () => {
  const log = [
    '',
    '<ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.',
    '',
    '<ConMan> Console [c001] connected to "ssh.exp" (pid 1106).',
    '2026-12-24 09:30:33 c001 login: ',
  ].join('\n');
  expect(placeInConsole(log, 'c001')).toBe('from the start');
  expect(placeInConsole('', 'c001')).toBe('');
  // The line feed ends the prompt, which was still open.
  expect(placeInConsole('\n2026-12-24 09:30:00 root', 'c001')).toBe('what is new');
  expect(placeInConsole('\n', 'c001')).toBe('what is new');
  // The log of another host.
  expect(placeInConsole(log, 'c002')).toBe('what is new');
  expect(placeInConsole(`root\n${log}`, 'c001')).toBe('what is new');
});

it('replaces the text of each console of a run, and nothing else', () => {
  const answer = (body: unknown) => ({ case: 'a/b', part: 'answer' as const, host: 'c001', body });
  const run: Run = {
    pack: 'operation',
    side: 'lab',
    seen: [
      answer({ offset: 7, inode: 1, reset: false, text: 'Rocky' }),
      // A text that is none is left as it is, for the comparison to show.
      answer({ offset: 7, inode: 1, reset: false, text: null }),
      answer({ error: 'No console log' }),
      answer({ text: 'the log of a job' }),
      answer('a page'),
      answer(null),
    ],
    failure: 'why',
  };
  expect(withoutConsoles(run)).toEqual({
    ...run,
    seen: [
      answer({ offset: 7, inode: 1, reset: false, text: 'what is new' }),
      ...run.seen.slice(1),
    ],
  });
});
