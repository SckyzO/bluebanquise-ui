import { expect, it } from 'vitest';
import { auditByCase, END, markOf } from './audit.ts';
import type { Pack } from './seen.ts';

const mark = (job: string) =>
  `AUDIT user="jdoe" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="${job}" message="must be sent as JSON"`;

it('gives the AUDIT lines of each case, without the marks', () => {
  const log = [
    '10.0.0.1 - - [23/Dec/2026:04:14:49 +0000] "POST /webui/supervision/api/hosts/c001/probe HTTP/1.1" 202 120',
    mark(markOf('healthy/probe')),
    'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c001" result="ok" job="x" message="a \\"quoted\\" one"',
    mark(END),
    'AUDIT user="jdoe" pack="supervision" action="acknowledge" hosts="c001" result="ok" job="" message="of no case"',
    mark(markOf('healthy/ack')),
    mark(END),
  ].join('\n');
  expect([...auditByCase(log, 'supervision')]).toEqual([
    [
      'healthy/probe',
      [
        {
          user: 'jdoe',
          pack: 'supervision',
          action: 'probe',
          hosts: 'c001',
          result: 'ok',
          job: 'x',
          message: 'a "quoted" one',
        },
      ],
    ],
    ['healthy/ack', []],
  ]);
});

it('reads the lines of one pack in a log that two packs write', () => {
  const line = (pack: string, job: string) =>
    `AUDIT user="jdoe" pack="${pack}" action="a" job="${job}"`;
  const log = [
    line('supervision', markOf('healthy/probe')),
    line('operation', markOf('power/on')),
    line('supervision', 's1'),
    line('operation', 'o1'),
    line('supervision', END),
    line('operation', 'o2'),
    line('operation', END),
  ].join('\n');
  const jobs = (pack: Pack) =>
    [...auditByCase(log, pack)].map(([name, lines]) => [name, lines.map((fields) => fields.job)]);
  expect(jobs('supervision')).toEqual([['healthy/probe', ['s1']]]);
  expect(jobs('operation')).toEqual([['power/on', ['o1', 'o2']]]);
});

it('does not take a message for a mark', () => {
  const log = [
    mark(markOf('a/b')),
    'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c001" result="ok" job="" message="\\" job=\\"case:x\\""',
  ].join('\n');
  const cases = auditByCase(log, 'supervision');
  expect([...cases.keys()]).toEqual(['a/b']);
  expect(cases.get('a/b')).toHaveLength(1);
});
